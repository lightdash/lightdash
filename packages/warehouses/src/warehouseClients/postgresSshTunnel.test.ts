import { RedshiftAuthenticationType, WarehouseTypes } from '@lightdash/common';
import { PassThrough } from 'stream';
import type { PeerCertificate } from 'tls';
import { warehouseClientFromCredentials } from '../warehouseClientFromCredentials';
import { ListedDatabasesPostgresWarehouseClient } from './ListedDatabasesPostgresWarehouseClient';
import { PostgresWarehouseClient } from './PostgresWarehouseClient';
import { mintRedshiftIamCredentials } from './redshiftIamCredentials';
import { RedshiftWarehouseClient } from './RedshiftWarehouseClient';

vi.mock('./redshiftIamCredentials', () => ({
    mintRedshiftIamCredentials: vi.fn(),
}));

const connection = {
    host: '127.0.0.1',
    port: 0,
    user: 'reader',
    password: 'password',
    dbname: 'warehouse',
    schema: 'public',
};

const postgres = { ...connection, type: WarehouseTypes.POSTGRES } as const;
const redshift = { ...connection, type: WarehouseTypes.REDSHIFT } as const;

const makeTunnel = (databaseHost: string) => ({
    databaseHost,
    databasePort: 6432,
    createStream: vi.fn(() => {
        const stream = new PassThrough();
        return Object.assign(stream, {
            setNoDelay: () => stream,
            connect: () =>
                queueMicrotask(() =>
                    stream.destroy(new Error('forward closed')),
                ),
        });
    }),
});

it('opens a private stream per pg session, including other databases, and propagates a failed forward', async () => {
    const sshTunnel = makeTunnel('warehouse.example');
    const pg = warehouseClientFromCredentials(postgres, { sshTunnel });
    const rs = warehouseClientFromCredentials(redshift, { sshTunnel });
    const listed = new ListedDatabasesPostgresWarehouseClient(
        postgres,
        { listAllDatabases: false, additionalDatabases: ['analytics'] },
        vi.fn(),
        sshTunnel,
    );
    await Promise.all(
        [
            pg.runQuery('SELECT 1', {}),
            pg.runQuery('SELECT 2', {}),
            rs.runQuery('SELECT 3', {}),
            listed.getCatalog([
                { database: 'analytics', schema: 'public', table: 'orders' },
            ]),
            pg.getTablesForDatabase({
                database: 'analytics',
                name: 'analytics',
                schema: null,
                isDefault: false,
            }),
        ].map((query) => expect(query).rejects.toThrow('forward closed')),
    );
    expect(sshTunnel.createStream).toHaveBeenCalledTimes(5);
});

it.each([
    ['warehouse.example', 'DNS:warehouse.example', 'warehouse.example'],
    ['localhost', 'DNS:localhost', 'localhost'],
    ['192.0.2.3', 'IP Address:192.0.2.3', undefined],
    ['2001:db8::3', 'IP Address:2001:db8::3', undefined],
])(
    'authenticates %s with verify-full over a private stream',
    (databaseHost, subjectaltname, servername) => {
        const sshTunnel = makeTunnel(databaseHost);
        const sslCredentials = {
            sslmode: 'verify-full',
            sslrootcert: 'ca',
            sslcert: 'cert',
            sslkey: 'key',
        };
        const pg = new PostgresWarehouseClient(
            { ...postgres, ...sslCredentials },
            { sshTunnel },
        );
        const rs = new RedshiftWarehouseClient(
            { ...redshift, sslmode: 'verify-full' },
            { sshTunnel },
        );
        expect(pg.config.ssl).toMatchObject({
            ca: 'ca',
            cert: 'cert',
            key: 'key',
        });
        for (const { config } of [pg, rs]) {
            const { ssl } = config;
            if (typeof ssl !== 'object')
                throw new Error('Expected TLS options');
            expect(ssl.servername).toBe(servername);
            expect(ssl.rejectUnauthorized).toBe(true);
            expect(
                ssl.checkServerIdentity?.('localhost', {
                    subjectaltname,
                } as PeerCertificate),
            ).toBeUndefined();
            expect(
                ssl.checkServerIdentity?.('localhost', {
                    subjectaltname: 'DNS:other.example',
                } as PeerCertificate),
            ).toMatchObject({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
        }
    },
);

it('keeps the Redshift CA-only check and the configured SSL opt-outs', () => {
    const sshTunnel = makeTunnel('warehouse.example');
    const { ssl } = new RedshiftWarehouseClient(
        { ...redshift, sslmode: 'verify-ca' },
        { sshTunnel },
    ).config;
    if (typeof ssl !== 'object') throw new Error('Expected TLS options');
    expect(ssl.ca).toBeDefined();
    expect(
        ssl.checkServerIdentity?.('localhost', {
            subjectaltname: 'DNS:other.example',
        } as PeerCertificate),
    ).toBeUndefined();
    expect(
        new PostgresWarehouseClient(
            { ...postgres, sslmode: 'no-verify' },
            { sshTunnel },
        ).config.ssl,
    ).toMatchObject({ rejectUnauthorized: false });
    expect(
        new RedshiftWarehouseClient(
            { ...redshift, sslmode: 'disable' },
            { sshTunnel },
        ).config.ssl,
    ).toBe(false);
});

it.each([
    RedshiftAuthenticationType.IAM,
    RedshiftAuthenticationType.IAM_BROWSER,
])(
    'retains the private stream and endpoint when %s credentials expire',
    async (authenticationType) => {
        const sshTunnel = makeTunnel(
            'workgroup.account.region.redshift-serverless.amazonaws.com',
        );
        const mint = vi.mocked(mintRedshiftIamCredentials).mockReset();
        mint.mockResolvedValueOnce({
            dbUser: 'first',
            dbPassword: 'a',
            expiration: new Date(0),
        });
        mint.mockResolvedValueOnce({
            dbUser: 'second',
            dbPassword: 'b',
            expiration: undefined,
        });
        const warehouse = new RedshiftWarehouseClient(
            { ...redshift, authenticationType, sslmode: 'verify-full' },
            { sshTunnel, agentSession: true },
        );
        const checkSession = async (username: string, password: string) => {
            await expect(warehouse.runQuery('SELECT 1')).rejects.toThrow(
                'forward closed',
            );
            expect(
                new URL(warehouse.config.connectionString ?? ''),
            ).toMatchObject({
                username,
                password,
                hostname: '127.0.0.1',
                port: '0',
            });
            expect(mint).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    host: sshTunnel.databaseHost,
                    port: sshTunnel.databasePort,
                }),
            );
            expect(warehouse.config.application_name).toBe('lightdash-ai');
            expect(warehouse.config.ssl).toMatchObject({
                servername: sshTunnel.databaseHost,
            });
        };
        await checkSession('first', 'a');
        await checkSession('second', 'b');
        expect(sshTunnel.createStream).toHaveBeenCalledTimes(2);
    },
);
