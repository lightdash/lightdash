import { getErrorMessage, type SshTunnelStage } from '@lightdash/common';
import { createHash, randomBytes } from 'crypto';
import { connect } from 'net';
import { Client } from 'ssh2';
import {
    classifySshClientError,
    sshClientErrorMessage,
    type SshClientError,
} from './sshTunnelFailure';

const TCP_CONNECT_TIMEOUT_MS = 10_000;
const SSH_READY_TIMEOUT_MS = 15_000;
const POOLED_KEEPALIVE_INTERVAL_MS = 15_000;

export class SshTunnelStageFailure extends Error {
    constructor(
        readonly stage: SshTunnelStage,
        cause: string,
    ) {
        super(cause);
    }
}

export type SshTransportConfig = {
    host: string;
    port: number;
    username: string;
    privateKey: string;
    databaseHost: string;
    databasePort: number;
};

type SshTransport = {
    id: string;
    client: Client;
    closed: AbortSignal;
    close: () => void;
};

export type SshTransportLease = {
    transport: SshTransport;
    release: () => void;
};

const openTransport = (
    config: SshTransportConfig,
    keepaliveInterval = 0,
): Promise<SshTransport> =>
    new Promise((resolve, reject) => {
        const id = randomBytes(8).toString('hex');
        const client = new Client();
        const controller = new AbortController();
        const socket = connect({ host: config.host, port: config.port });
        const progress = { tcpConnected: false, handshakeCompleted: false };

        const close = () => {
            if (controller.signal.aborted) return;
            controller.abort();
            client.end();
            if (!socket.destroyed) {
                // Give ssh2 time to flush DISCONNECT even if the peer never acknowledges it.
                const timeout = setTimeout(
                    () => socket.destroy(),
                    5000,
                ).unref();
                socket.once('close', () => clearTimeout(timeout));
            }
        };
        const fail = (error: SshClientError) => {
            if (controller.signal.aborted) return;
            reject(
                new SshTunnelStageFailure(
                    classifySshClientError(error, progress),
                    sshClientErrorMessage(error),
                ),
            );
            close();
            socket.destroy();
        };

        console.info(
            `Opening SSH tunnel to remote host: ${config.databaseHost}:${config.databasePort}`,
        );
        socket.setTimeout(TCP_CONNECT_TIMEOUT_MS);
        socket.once('timeout', () =>
            fail(
                new Error(
                    `connect ETIMEDOUT ${config.host}:${config.port} after ${TCP_CONNECT_TIMEOUT_MS}ms`,
                ),
            ),
        );
        socket.on('error', fail);
        client.on('error', (error: SshClientError) => {
            console.error(
                `SSH tunnel ${id} error from ssh client: ${sshClientErrorMessage(error)}`,
            );
            fail(error);
        });
        client.once('close', () => {
            console.log(`SSH tunnel ${id} closed by ssh client socket`);
            fail(new Error('SSH connection closed'));
        });
        client.once('end', () => fail(new Error('SSH connection ended')));
        client.on('handshake', () => {
            progress.handshakeCompleted = true;
            console.log(`SSH tunnel ${id} - ssh client handshake success`);
        });
        client.once('ready', () => {
            console.log(`SSH tunnel ${id} - ssh client ready`);
            resolve({ id, client, closed: controller.signal, close });
        });
        socket.once('connect', () => {
            progress.tcpConnected = true;
            socket.setTimeout(0);
            try {
                client.connect({
                    sock: socket,
                    host: config.host,
                    port: config.port,
                    username: config.username,
                    privateKey: config.privateKey,
                    readyTimeout: SSH_READY_TIMEOUT_MS,
                    keepaliveInterval,
                });
            } catch (error) {
                fail(new Error(getErrorMessage(error)));
            }
        });
    });

export const openDedicatedSshTransport = async (
    config: SshTransportConfig,
): Promise<SshTransportLease> => {
    const transport = await openTransport(config);
    return { transport, release: transport.close };
};

type PoolEntry = {
    ready: Promise<SshTransport>;
    borrowers: number;
    expiresAt: number;
    idleTimer: NodeJS.Timeout | null;
};

type SshTransportScope = {
    organizationUuid: string;
    projectUuid: string;
    warehouseConnectionUuid: string | null;
};

export type SshTunnelSharing = SshTransportScope & { pool: SshTransportPool };

export class SshTransportPool {
    private readonly entries = new Map<string, PoolEntry>();

    constructor(
        private readonly idleTimeoutMs = 60_000,
        private readonly maxAgeMs = 15 * 60_000,
    ) {}

    private forget(key: string, entry: PoolEntry) {
        if (this.entries.get(key) === entry) this.entries.delete(key);
        if (entry.idleTimer) clearTimeout(entry.idleTimer);
    }

    private open(key: string, config: SshTransportConfig): PoolEntry {
        const entry: PoolEntry = {
            ready: openTransport(config, POOLED_KEEPALIVE_INTERVAL_MS),
            borrowers: 0,
            expiresAt: performance.now() + this.maxAgeMs,
            idleTimer: null,
        };
        this.entries.set(key, entry);
        void entry.ready.then(
            (transport) => {
                if (transport.closed.aborted) {
                    this.forget(key, entry);
                    return;
                }
                transport.closed.addEventListener(
                    'abort',
                    () => this.forget(key, entry),
                    { once: true },
                );
            },
            () => {
                // All waiters see the handshake error. Hold it briefly to coalesce retries.
                setTimeout(() => this.forget(key, entry), 1000).unref();
            },
        );
        return entry;
    }

    async acquire(
        scope: SshTransportScope,
        config: SshTransportConfig,
    ): Promise<SshTransportLease> {
        const key = JSON.stringify([
            scope.organizationUuid,
            scope.projectUuid,
            scope.warehouseConnectionUuid,
            config.host,
            config.port,
            config.username,
            createHash('sha256').update(config.privateKey).digest('hex'),
            config.databaseHost,
            config.databasePort,
        ]);
        let existing = this.entries.get(key);
        if (existing && performance.now() >= existing.expiresAt) {
            // Active leases drain on release; an idle transport already has a close timer.
            this.entries.delete(key);
            existing = undefined;
        }
        const entry = existing ?? this.open(key, config);
        const transport = await entry.ready;
        if (entry.idleTimer) {
            clearTimeout(entry.idleTimer);
            entry.idleTimer = null;
        }
        entry.borrowers += 1;
        let released = false;
        return {
            transport,
            release: () => {
                if (released) return;
                released = true;
                entry.borrowers -= 1;
                if (entry.borrowers !== 0) return;
                if (
                    this.entries.get(key) !== entry ||
                    performance.now() >= entry.expiresAt
                ) {
                    transport.close();
                } else {
                    entry.idleTimer = setTimeout(
                        transport.close,
                        this.idleTimeoutMs,
                    ).unref();
                }
            },
        };
    }
}
