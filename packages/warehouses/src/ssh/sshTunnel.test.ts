import {
    RedshiftAuthenticationType,
    SshTunnelError,
    WarehouseTypes,
    type CreatePostgresCredentials,
    type CreateRedshiftCredentials,
} from '@lightdash/common';
import { generateKeyPairSync } from 'crypto';
import * as net from 'net';
import * as ssh2 from 'ssh2';
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    test,
    vi,
} from 'vitest';
import { SshTransportPool, SshTunnel } from './sshTunnel';

const HOST = '127.0.0.1';
const SSH_USER = 'tunnel-test';
const BANNER = 'database-through-ssh\n';
const TEST_TIMEOUT = 15000;
const WAIT_OPTIONS = { timeout: 3000, interval: 10 };
const TUNNEL_OPTIONS = { staticIp: null, probeForward: false };

type Credentials = CreatePostgresCredentials | CreateRedshiftCredentials;

const generatePrivateKey = () =>
    generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
        publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
    }).privateKey;

const listen = async (server: net.Server): Promise<number> => {
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, HOST, () => {
            server.off('error', reject);
            resolve();
        });
    });
    const address = server.address();
    if (address === null || typeof address === 'string') {
        throw new Error('Expected a listening TCP server');
    }
    return address.port;
};

const closeServer = (server: net.Server): Promise<void> =>
    new Promise((resolve, reject) => {
        server.close((error) => {
            if (error) reject(error);
            else resolve();
        });
    });

const readBanner = (port: number): Promise<string> =>
    new Promise((resolve, reject) => {
        const socket = net.connect({ host: HOST, port });
        let received = '';
        socket.setEncoding('utf8');
        socket.setTimeout(WAIT_OPTIONS.timeout, () => {
            socket.destroy(
                new Error('Timed out waiting for the database banner'),
            );
        });
        socket.on('error', reject);
        socket.on('data', (data: string) => {
            received += data;
            if (received.endsWith('\n')) {
                socket.destroy();
                resolve(received);
            }
        });
        socket.on('close', () => {
            reject(new Error('Connection closed before the database banner'));
        });
    });

const readPrivateBanner = (tunnel: SshTunnel<Credentials>): Promise<string> =>
    new Promise((resolve, reject) => {
        const forward = tunnel.privateForward;
        if (!forward) throw new Error('Expected a private database forward');
        const stream = forward.createStream();
        let received = '';
        stream.setEncoding('utf8');
        stream.once('error', reject);
        stream.once('close', () => reject(new Error('Database stream closed')));
        stream.on('data', (data: string) => {
            received += data;
            if (received.endsWith('\n')) {
                stream.destroy();
                resolve(received);
            }
        });
        stream.connect();
    });

const expectPortRefused = async (port: number) => {
    await vi.waitFor(async () => {
        const error = await new Promise<Error | null>((resolve) => {
            const socket = net.connect({ host: HOST, port });
            socket.once('connect', () => {
                socket.destroy();
                resolve(null);
            });
            socket.once('error', resolve);
            socket.setTimeout(500, () => {
                socket.destroy(new Error('Timed out checking the local port'));
            });
        });
        expect(error).toMatchObject({ code: 'ECONNREFUSED' });
    }, WAIT_OPTIONS);
};

describe('SshTunnel with a local SSH server', () => {
    let hostKey: string;
    let clientKey: string;
    let clientPublicKey: ssh2.ParsedKey;
    let databaseServer: net.Server;
    let sshServer: ssh2.Server;
    let databasePort: number;
    let sshPort: number;
    let databaseConnections: number;
    let sshConnections: number;
    let openedChannels: number;
    let refuseNextChannel: boolean;
    let endedClients: number;
    let sockets: Set<net.Socket>;
    let clients: Set<ssh2.Connection>;
    let tunnels: SshTunnel<Credentials>[];
    let fixtureErrors: Error[];

    beforeAll(() => {
        hostKey = generatePrivateKey();
        clientKey = generatePrivateKey();
        const parsedKey = ssh2.utils.parseKey(clientKey);
        if (parsedKey instanceof Error) throw parsedKey;
        clientPublicKey = parsedKey;
    }, TEST_TIMEOUT);

    const trackSocket = (socket: net.Socket) => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
        socket.on('error', (error) => fixtureErrors.push(error));
        return socket;
    };

    beforeEach(async () => {
        databaseConnections = 0;
        sshConnections = 0;
        openedChannels = 0;
        refuseNextChannel = false;
        endedClients = 0;
        sockets = new Set();
        clients = new Set();
        tunnels = [];
        fixtureErrors = [];
        databaseServer = net.createServer((socket) => {
            databaseConnections += 1;
            trackSocket(socket).write(BANNER);
        });
        databasePort = await listen(databaseServer);
        sshServer = new ssh2.Server({ hostKeys: [hostKey] }, (client) => {
            sshConnections += 1;
            clients.add(client);
            client.on('error', (error) => fixtureErrors.push(error));
            client.on('end', () => {
                endedClients += 1;
            });
            client.on('close', () => clients.delete(client));
            client.on('authentication', (context) => {
                if (
                    context.method !== 'publickey' ||
                    context.username !== SSH_USER ||
                    !context.key.data.equals(clientPublicKey.getPublicSSH())
                ) {
                    context.reject();
                    return;
                }
                const authentication: ssh2.PublicKeyAuthContext & {
                    hashAlgo?: string;
                } = context;
                if (
                    authentication.signature &&
                    (!authentication.blob ||
                        !clientPublicKey.verify(
                            authentication.blob,
                            authentication.signature,
                            authentication.hashAlgo,
                        ))
                ) {
                    context.reject();
                    return;
                }
                context.accept();
            });
            client.on('tcpip', (accept, reject, info) => {
                if (
                    refuseNextChannel ||
                    info.destIP !== HOST ||
                    info.destPort !== databasePort
                ) {
                    refuseNextChannel = false;
                    reject();
                    return;
                }
                const channel = accept();
                openedChannels += 1;
                const upstream = trackSocket(
                    net.connect({ host: HOST, port: databasePort }),
                );
                channel.on('error', (error: Error) =>
                    fixtureErrors.push(error),
                );
                channel.on('close', () => upstream.destroy());
                upstream.on('close', () => channel.destroy());
                upstream.pipe(channel).pipe(upstream);
            });
        });
        sshPort = await listen(sshServer);
    });

    afterEach(async () => {
        await Promise.all(tunnels.map((tunnel) => tunnel.disconnect()));
        sockets.forEach((socket) => socket.destroy());
        clients.forEach((client) => client.end());
        await Promise.all([
            closeServer(sshServer),
            closeServer(databaseServer),
        ]);
        expect(fixtureErrors).toEqual([]);
    });

    const postgresCredentials = (): CreatePostgresCredentials => ({
        type: WarehouseTypes.POSTGRES,
        host: HOST,
        port: databasePort,
        user: 'database-user',
        password: 'database-password',
        dbname: 'warehouse',
        schema: 'public',
        useSshTunnel: true,
        sshTunnelHost: HOST,
        sshTunnelPort: sshPort,
        sshTunnelUser: SSH_USER,
        sshTunnelPrivateKey: clientKey,
    });

    const credentialCases = [
        { name: 'Postgres', credentials: postgresCredentials },
        {
            name: 'Redshift',
            credentials: (): CreateRedshiftCredentials => ({
                ...postgresCredentials(),
                type: WarehouseTypes.REDSHIFT,
                authenticationType: RedshiftAuthenticationType.PASSWORD,
            }),
        },
    ];

    const createTunnel = (
        credentials: Credentials,
        options = TUNNEL_OPTIONS,
    ) => {
        const tunnel = new SshTunnel(credentials, options);
        tunnels.push(tunnel);
        return tunnel;
    };

    const sharing = (pool = new SshTransportPool()) => ({
        pool,
        organizationUuid: 'org-a',
        projectUuid: 'project-a',
        warehouseConnectionUuid: 'connection-a',
    });

    test.each(credentialCases)(
        '$name multiplexes cold and warm queries with private streams and separate database credentials',
        async ({ credentials }) => {
            const scope = sharing();
            const first = createTunnel(credentials());
            const second = createTunnel({
                ...credentials(),
                user: 'another-user',
                password: 'another-password',
            });
            const [one, two] = await Promise.all([
                first.connect(scope),
                second.connect(scope),
            ]);
            expect(first.localPort).toBeUndefined();
            expect(second.localPort).toBeUndefined();
            expect(one.port).toBe(0);
            expect(two).toMatchObject({
                port: 0,
                user: 'another-user',
                password: 'another-password',
            });
            expect(
                await Promise.all([
                    readPrivateBanner(first),
                    readPrivateBanner(second),
                ]),
            ).toEqual([BANNER, BANNER]);
            expect(sshConnections).toBe(1);
            await first.disconnect();
            await expect(readPrivateBanner(first)).rejects.toThrow();
            await expect(readPrivateBanner(second)).resolves.toBe(BANNER);
            await second.disconnect();
            const warm = createTunnel(credentials());
            await warm.connect(scope);
            await expect(readPrivateBanner(warm)).resolves.toBe(BANNER);
            expect(sshConnections).toBe(1);
            expect(openedChannels).toBe(4);
        },
    );

    test('a pooled query opens no listening socket', async () => {
        const listenSpy = vi.spyOn(net.Server.prototype, 'listen');
        try {
            const tunnel = createTunnel(postgresCredentials());
            await tunnel.connect(sharing());
            await expect(readPrivateBanner(tunnel)).resolves.toBe(BANNER);
            expect(listenSpy).not.toHaveBeenCalled();
        } finally {
            listenSpy.mockRestore();
        }
    });

    test('expires only idle transports and reauthenticates after eviction', async () => {
        const scope = sharing(new SshTransportPool(30));
        const first = createTunnel(postgresCredentials());
        const second = createTunnel(postgresCredentials());
        await first.connect(scope);
        await second.connect(scope);
        await first.disconnect();
        await first.disconnect();
        await expect(readPrivateBanner(second)).resolves.toBe(BANNER);
        await second.disconnect();
        await vi.waitFor(() => expect(clients.size).toBe(0), WAIT_OPTIONS);
        await createTunnel(postgresCredentials()).connect(scope);
        expect(sshConnections).toBe(2);
    });

    test('drains an aged transport without interrupting an active query scope', async () => {
        const scope = sharing(new SshTransportPool(60_000, 0));
        const first = createTunnel(postgresCredentials());
        await first.connect(scope);
        const second = createTunnel(postgresCredentials());
        await second.connect(scope);
        expect(sshConnections).toBe(2);
        await expect(readPrivateBanner(first)).resolves.toBe(BANNER);
        await first.disconnect();
        await expect(readPrivateBanner(second)).resolves.toBe(BANNER);
        await vi.waitFor(() => expect(clients.size).toBe(1), WAIT_OPTIONS);
    });

    test('isolates tenants, project connections, and forwarding destinations', async () => {
        const scope = sharing();
        const credentials = postgresCredentials();
        const refs = [
            [scope, credentials],
            [{ ...scope, organizationUuid: 'org-b' }, credentials],
            [{ ...scope, projectUuid: 'project-b' }, credentials],
            [
                { ...scope, warehouseConnectionUuid: 'connection-b' },
                credentials,
            ],
            [scope, { ...credentials, host: 'another-database' }],
            [scope, { ...credentials, port: credentials.port + 1 }],
        ] as const;
        await Promise.all(
            refs.map(([ref, creds]) => createTunnel(creds).connect(ref)),
        );
        expect(sshConnections).toBe(refs.length);
    });

    test('checks the effective SSH key and user, and coalesces failed handshakes', async () => {
        const scope = sharing();
        const credentials = postgresCredentials();
        const good = createTunnel(credentials);
        await good.connect(scope);
        const wrongKey = { ...credentials, sshTunnelPrivateKey: hostKey };
        const failed = await Promise.allSettled([
            createTunnel(wrongKey).connect(scope),
            createTunnel(wrongKey).connect(scope),
        ]);
        expect(failed.map((result) => result.status)).toEqual([
            'rejected',
            'rejected',
        ]);
        await expect(
            createTunnel(wrongKey).connect(scope),
        ).rejects.toBeInstanceOf(SshTunnelError);
        expect(sshConnections).toBe(2);
        await expect(
            createTunnel({
                ...credentials,
                sshTunnelUser: 'another-user',
            }).connect(scope),
        ).rejects.toBeInstanceOf(SshTunnelError);
        expect(sshConnections).toBe(3);
        await expect(readPrivateBanner(good)).resolves.toBe(BANNER);
    });

    test('recovers from a lost transport and keeps channel failures scoped', async () => {
        const scope = sharing();
        const first = createTunnel(postgresCredentials());
        await first.connect(scope);
        refuseNextChannel = true;
        await expect(readPrivateBanner(first)).rejects.toThrow();
        await expect(readPrivateBanner(first)).resolves.toBe(BANNER);
        expect(sshConnections).toBe(1);
        clients.forEach((client) => client.end());
        await vi.waitFor(() => expect(clients.size).toBe(0), WAIT_OPTIONS);
        await expect(readPrivateBanner(first)).rejects.toThrow();
        const next = createTunnel(postgresCredentials());
        await next.connect(scope);
        await expect(readPrivateBanner(next)).resolves.toBe(BANNER);
        expect(sshConnections).toBe(2);
    });

    test('a connection probe independently authenticates and tests the destination', async () => {
        const scope = sharing();
        await createTunnel(postgresCredentials()).connect(scope);
        const probe = createTunnel(postgresCredentials(), {
            ...TUNNEL_OPTIONS,
            probeForward: true,
        });
        refuseNextChannel = true;
        await expect(probe.connect(scope)).rejects.toBeInstanceOf(
            SshTunnelError,
        );
        expect(sshConnections).toBe(2);
        await vi.waitFor(() => expect(clients.size).toBe(1), WAIT_OPTIONS);
    });

    test.each(credentialCases)(
        '$name returns local credentials without changing the originals',
        async ({ credentials }) => {
            const original = credentials();
            const snapshot = { ...original };
            const tunnel = createTunnel(original);
            const forwarded = await tunnel.connect();
            expect(forwarded.host).toBe(HOST);
            expect(forwarded.port).not.toBe(databasePort);
            expect(tunnel.localPort).toBe(forwarded.port);
            expect(tunnel.overrideCredentials).toBe(forwarded);
            expect(forwarded).toEqual({ ...snapshot, port: tunnel.localPort });
            expect(tunnel.originalCredentials).toBe(original);
            expect(original).toEqual(snapshot);
            expect(openedChannels).toBe(0);
        },
        TEST_TIMEOUT,
    );

    test.each(credentialCases)(
        '$name forwards the database banner through one SSH channel',
        async ({ credentials }) => {
            const tunnel = createTunnel(credentials());
            const { port } = await tunnel.connect();
            await expect(readBanner(port)).resolves.toBe(BANNER);
            expect(databaseConnections).toBe(1);
            expect(openedChannels).toBe(1);
        },
        TEST_TIMEOUT,
    );

    test.each(credentialCases)(
        '$name closes the local listener and SSH connection on disconnect',
        async ({ credentials }) => {
            const tunnel = createTunnel(credentials());
            const { port } = await tunnel.connect();
            await expect(readBanner(port)).resolves.toBe(BANNER);
            await tunnel.disconnect();
            await expectPortRefused(port);
            await vi.waitFor(() => {
                expect(endedClients).toBe(1);
                expect(clients.size).toBe(0);
            }, WAIT_OPTIONS);
        },
        TEST_TIMEOUT,
    );

    test.each(credentialCases)(
        '$name allows disconnect to be called twice',
        async ({ credentials }) => {
            const tunnel = createTunnel(credentials());
            const { port } = await tunnel.connect();
            await expect(tunnel.disconnect()).resolves.toBeUndefined();
            await expect(tunnel.disconnect()).resolves.toBeUndefined();
            await expectPortRefused(port);
        },
        TEST_TIMEOUT,
    );

    test.each(credentialCases)(
        '$name leaves no listeners after ten sequential connection cycles',
        async ({ credentials }) => {
            const tunnel = createTunnel(credentials());
            const localPorts: number[] = [];
            await Array.from({ length: 10 }).reduce(
                async (previous, _, index) => {
                    await previous;
                    const { port } = await tunnel.connect();
                    localPorts.push(port);
                    await expect(readBanner(port)).resolves.toBe(BANNER);
                    await tunnel.disconnect();
                    await expectPortRefused(port);
                    await vi.waitFor(() => {
                        expect(endedClients).toBe(index + 1);
                        expect(clients.size).toBe(0);
                    }, WAIT_OPTIONS);
                },
                Promise.resolve(),
            );
            expect(databaseConnections).toBe(10);
            expect(openedChannels).toBe(10);
            expect(sshConnections).toBe(10);
            await Promise.all(localPorts.map(expectPortRefused));
        },
        TEST_TIMEOUT,
    );

    test(
        'returns the same credentials without contacting SSH when disabled',
        async () => {
            const credentials = {
                ...postgresCredentials(),
                useSshTunnel: false,
            };
            const tunnel = createTunnel(credentials);
            await expect(tunnel.connect()).resolves.toBe(credentials);
            await expect(tunnel.disconnect()).resolves.toBeUndefined();
            expect(sshConnections).toBe(0);
            expect(openedChannels).toBe(0);
            expect(databaseConnections).toBe(0);
            expect(tunnel.localPort).toBeUndefined();
        },
        TEST_TIMEOUT,
    );

    test(
        'rejects a closed SSH port without leaving a local listener',
        async () => {
            const portReservation = net.createServer();
            const closedPort = await listen(portReservation);
            await closeServer(portReservation);
            const credentials = {
                ...postgresCredentials(),
                sshTunnelPort: closedPort,
            };
            const tunnel = createTunnel(credentials);
            const listenSpy = vi.spyOn(net.Server.prototype, 'listen');
            try {
                await expect(tunnel.connect()).rejects.toBeInstanceOf(
                    SshTunnelError,
                );
                expect(listenSpy).not.toHaveBeenCalled();
            } finally {
                listenSpy.mockRestore();
            }
            expect(tunnel.localPort).toBeUndefined();
            expect(tunnel.overrideCredentials).toBe(credentials);
            expect(sshConnections).toBe(0);
            expect(databaseConnections).toBe(0);
        },
        TEST_TIMEOUT,
    );
});
