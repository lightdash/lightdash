import {
    assertUnreachable,
    CreateWarehouseCredentials,
    getErrorMessage,
    SshTunnelError,
    SshTunnelStage,
    WarehouseTypes,
} from '@lightdash/common';
import { once } from 'events';
import * as net from 'net';
import type { Client, ClientChannel } from 'ssh2';
import {
    openDedicatedSshTransport,
    SshTunnelStageFailure,
    type SshTransportConfig,
    type SshTransportLease,
    type SshTunnelSharing,
} from './sshTransport';
import { describeSshTunnelFailure } from './sshTunnelFailure';

export { SshTransportPool } from './sshTransport';

class SSH2Tunnel {
    private readonly localTcpServer = net.createServer((socket) => {
        void this.forward(socket);
    });

    private readonly sockets = new Set<net.Socket>();

    private readonly closed = new AbortController();

    private lease: SshTransportLease | null = null;

    constructor(
        private readonly config: SshTransportConfig,
        private readonly probeForwardOnConnect: boolean,
    ) {}

    private openChannel(
        client: Client,
        sourceHost: string,
        sourcePort: number,
    ): Promise<ClientChannel> {
        return new Promise((resolve, reject) => {
            client.forwardOut(
                sourceHost,
                sourcePort,
                this.config.databaseHost,
                this.config.databasePort,
                (error, stream) => {
                    if (error) reject(error);
                    else resolve(stream);
                },
            );
        });
    }

    private async forward(socket: net.Socket) {
        if (!this.lease || !socket.remoteAddress || !socket.remotePort) {
            socket.destroy();
            return;
        }
        const { transport } = this.lease;
        this.sockets.add(socket);
        socket.once('close', () => this.sockets.delete(socket));
        socket.on('error', (error) => {
            console.error(
                `SSH tunnel ${transport.id} - local tcp server connection error: ${error.message}`,
            );
            socket.destroy();
        });
        const openedAt = Date.now();
        socket.setTimeout(5 * 60_000, () => {
            console.warn(
                `[ssh-tunnel] ${transport.id} local socket idle timeout after 5 minutes (elapsedSinceOpen=${Date.now() - openedAt}ms ` +
                    `bytesFromClient=${socket.bytesRead} bytesToClient=${socket.bytesWritten}) - destroying pg<->tunnel socket`,
            );
            socket.destroy();
        });
        try {
            const stream = await this.openChannel(
                transport.client,
                socket.remoteAddress,
                socket.remotePort,
            );
            if (socket.destroyed) {
                stream.close();
                return;
            }
            console.log(
                `SSH tunnel ${transport.id} - ssh client forwardOut success`,
            );
            socket.once('close', () => stream.close());
            stream.on('error', (error: Error) => {
                console.error(
                    `SSH tunnel ${transport.id} - ssh client stream error: ${error.message}`,
                );
                socket.destroy();
            });
            stream.once('close', () => socket.end());
            socket.pipe(stream).pipe(socket);
        } catch (error) {
            console.error(
                `SSH tunnel ${transport.id} - ssh client forwardOut error: ${getErrorMessage(error)}`,
            );
            socket.destroy();
        }
    }

    close = () => {
        this.closed.abort();
        for (const socket of this.sockets) socket.destroy();
        if (this.lease) {
            this.lease.transport.closed.removeEventListener(
                'abort',
                this.close,
            );
            this.lease.release();
            this.lease = null;
        }
    };

    async connect(sharing?: SshTunnelSharing): Promise<number> {
        this.lease =
            sharing && !this.probeForwardOnConnect
                ? await sharing.pool.acquire(sharing, this.config)
                : await openDedicatedSshTransport(this.config);
        const { transport } = this.lease;
        try {
            if (transport.closed.aborted || this.closed.signal.aborted)
                throw new Error('SSH connection closed before forwarding');
            transport.closed.addEventListener('abort', this.close, {
                once: true,
            });
            if (this.probeForwardOnConnect) {
                const probe = await this.openChannel(
                    transport.client,
                    '127.0.0.1',
                    0,
                );
                probe.close();
            }
            this.closed.signal.throwIfAborted();
            const listening = once(this.localTcpServer, 'listening', {
                signal: this.closed.signal,
            });
            this.localTcpServer.on('error', (error) => {
                console.error(
                    `SSH tunnel ${transport.id} error from local tcp server: ${error.message}`,
                );
                this.close();
            });
            this.localTcpServer.listen({
                host: '127.0.0.1',
                port: 0,
                signal: this.closed.signal,
            });
            await listening;
            const address = this.localTcpServer.address();
            if (!address || typeof address === 'string')
                throw new Error('Local TCP server has no port');
            console.log(
                `SSH tunnel ${transport.id} - local tcp server listening on ${address.port}`,
            );
            return address.port;
        } catch (error) {
            this.close();
            throw new SshTunnelStageFailure('forward', getErrorMessage(error));
        }
    }
}

export type SshTunnelOptions = {
    // Egress IP Lightdash connects from, shown in failure messages so the
    // bastion admin knows what to allow-list.
    staticIp: string | null;
    // Open and close one forward to the database at connect time so a bastion
    // that cannot reach the database fails as a "forward" stage. Used by
    // connection tests only; the query path keeps the lazy forward.
    probeForward: boolean;
};

const DEFAULT_SSH_TUNNEL_OPTIONS: SshTunnelOptions = {
    staticIp: null,
    probeForward: false,
};

export class SshTunnel<T extends CreateWarehouseCredentials> {
    readonly originalCredentials: T;

    overrideCredentials: T;

    localPort: number | undefined;

    private sshConnection: SSH2Tunnel | undefined;

    private readonly options: SshTunnelOptions;

    constructor(
        credentials: T,
        options: SshTunnelOptions = DEFAULT_SSH_TUNNEL_OPTIONS,
    ) {
        this.originalCredentials = credentials;
        this.overrideCredentials = credentials;
        this.localPort = undefined;
        this.sshConnection = undefined;
        this.options = options;
    }

    connect = async (sharing?: SshTunnelSharing): Promise<T> => {
        const { type } = this.originalCredentials;
        switch (type) {
            case WarehouseTypes.POSTGRES:
            case WarehouseTypes.REDSHIFT:
                if (this.originalCredentials.useSshTunnel) {
                    const remoteHostConfig = {
                        host: this.originalCredentials.sshTunnelHost || '',
                        port: this.originalCredentials.sshTunnelPort || 22,
                        username: this.originalCredentials.sshTunnelUser || '',
                        privateKey:
                            this.originalCredentials.sshTunnelPrivateKey || '',
                        databaseHost: this.originalCredentials.host,
                        databasePort: this.originalCredentials.port,
                    };
                    try {
                        this.sshConnection = new SSH2Tunnel(
                            remoteHostConfig,
                            this.options.probeForward,
                        );
                        this.localPort =
                            await this.sshConnection.connect(sharing);
                        this.overrideCredentials = {
                            ...this.originalCredentials,
                            host: '127.0.0.1',
                            port: this.localPort,
                        };
                    } catch (e: unknown) {
                        console.error(
                            `Failed to connect to remote host: ${this.originalCredentials.host}:${this.originalCredentials.port}`,
                        );
                        const stage: SshTunnelStage =
                            e instanceof SshTunnelStageFailure
                                ? e.stage
                                : 'tcp';
                        const cause = getErrorMessage(e);
                        throw new SshTunnelError(
                            describeSshTunnelFailure({
                                stage,
                                sshHost: remoteHostConfig.host,
                                sshPort: remoteHostConfig.port,
                                sshUser: remoteHostConfig.username,
                                databaseHost: this.originalCredentials.host,
                                databasePort: this.originalCredentials.port,
                                staticIp: this.options.staticIp,
                                cause,
                            }),
                            {
                                stage,
                                sshHost: remoteHostConfig.host,
                                sshPort: remoteHostConfig.port,
                                sshUser: remoteHostConfig.username,
                                cause,
                            },
                        );
                    }
                }
                break;
            case WarehouseTypes.DATABRICKS:
            case WarehouseTypes.TRINO:
            case WarehouseTypes.SNOWFLAKE:
            case WarehouseTypes.BIGQUERY:
            case WarehouseTypes.CLICKHOUSE:
            case WarehouseTypes.ATHENA:
            case WarehouseTypes.DUCKDB:
                break;
            default:
                assertUnreachable(type, new Error('Unknown warehouse type'));
        }
        return this.overrideCredentials;
    };

    disconnect = async (): Promise<void> => {
        if (this.sshConnection) {
            this.sshConnection.close();
        }
    };
}
