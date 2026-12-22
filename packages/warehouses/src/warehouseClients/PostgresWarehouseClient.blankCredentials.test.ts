import {
    WarehouseTypes,
    type CreatePostgresCredentials,
    type CreateRedshiftCredentials,
} from '@lightdash/common';
import * as pg from 'pg';
import { PostgresWarehouseClient } from './PostgresWarehouseClient';
import { RedshiftWarehouseClient } from './RedshiftWarehouseClient';

const APP_DATABASE_HOST = 'lightdash-app-database.internal';
const APP_DATABASE_USER = 'lightdash_app_database_user';
const APP_DATABASE_PASSWORD = 'lightdash-app-database-password';

const UNREACHABLE_HOST = '127.0.0.1';
const UNREACHABLE_PORT = 1;

const postgresCredentials = (
    login: Pick<CreatePostgresCredentials, 'host' | 'user' | 'password'>,
): CreatePostgresCredentials => ({
    type: WarehouseTypes.POSTGRES,
    port: UNREACHABLE_PORT,
    dbname: 'analytics',
    schema: 'public',
    sslmode: 'disable',
    ...login,
});

const redshiftCredentials = (
    login: Pick<CreateRedshiftCredentials, 'host' | 'user' | 'password'>,
): CreateRedshiftCredentials => ({
    type: WarehouseTypes.REDSHIFT,
    port: UNREACHABLE_PORT,
    dbname: 'analytics',
    schema: 'public',
    sslmode: 'disable',
    ...login,
});

const passwordSentOnLogin = async (client: { config: pg.PoolConfig }) => {
    const { password } = new pg.Client(client.config) as {
        password?: string | (() => string | Promise<string>);
    };
    return typeof password === 'function' ? password() : password;
};

describe('Postgres-protocol warehouse clients with blank credentials (SPK-2352)', () => {
    beforeEach(() => {
        vi.stubEnv('PGHOST', APP_DATABASE_HOST);
        vi.stubEnv('PGUSER', APP_DATABASE_USER);
        vi.stubEnv('PGPASSWORD', APP_DATABASE_PASSWORD);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it.each([
        {
            name: 'Postgres',
            create: () =>
                new PostgresWarehouseClient(
                    postgresCredentials({
                        host: UNREACHABLE_HOST,
                        user: '',
                        password: '',
                    }),
                ),
        },
        {
            name: 'Redshift',
            create: () =>
                new RedshiftWarehouseClient(
                    redshiftCredentials({
                        host: UNREACHABLE_HOST,
                        user: '',
                        password: '',
                    }),
                ),
        },
    ])(
        '$name refuses a blank user instead of signing in as the app database user',
        async ({ create }) => {
            await expect(create().test()).rejects.toThrow(
                'The warehouse connection has no user',
            );
        },
    );

    it.each([
        {
            name: 'Postgres',
            create: () =>
                new PostgresWarehouseClient(
                    postgresCredentials({
                        host: '',
                        user: 'analyst',
                        password: 'secret',
                    }),
                ),
        },
        {
            name: 'Redshift',
            create: () =>
                new RedshiftWarehouseClient(
                    redshiftCredentials({
                        host: '',
                        user: 'analyst',
                        password: 'secret',
                    }),
                ),
        },
    ])(
        '$name refuses a blank host instead of connecting to the app database host',
        async ({ create }) => {
            await expect(create().test()).rejects.toThrow(
                'The warehouse connection has no host',
            );
        },
    );

    it.each([
        {
            name: 'Postgres, blank password',
            create: () =>
                new PostgresWarehouseClient(
                    postgresCredentials({
                        host: UNREACHABLE_HOST,
                        user: 'analyst',
                        password: '',
                    }),
                ),
        },
        {
            name: 'Redshift, blank password',
            create: () =>
                new RedshiftWarehouseClient(
                    redshiftCredentials({
                        host: UNREACHABLE_HOST,
                        user: 'analyst',
                        password: '',
                    }),
                ),
        },
        {
            name: 'Redshift, missing password',
            create: () =>
                new RedshiftWarehouseClient(
                    redshiftCredentials({
                        host: UNREACHABLE_HOST,
                        user: 'analyst',
                    }),
                ),
        },
    ])(
        '$name sends the blank password, not the app database password',
        async ({ create }) => {
            await expect(passwordSentOnLogin(create())).resolves.toBe('');
        },
    );
});
