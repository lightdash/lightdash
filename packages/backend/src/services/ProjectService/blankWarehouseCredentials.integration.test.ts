import {
    WarehouseTypes,
    type CreatePostgresCredentials,
} from '@lightdash/common';
import { warehouseClientFromCredentials } from '@lightdash/warehouses';

const appDatabase = () => {
    const { PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE } = process.env;
    if (!PGHOST || !PGUSER || !PGPASSWORD) {
        throw new Error(
            'This test needs the app database login in PGHOST, PGUSER and PGPASSWORD, the way Lightdash deployments set it',
        );
    }
    return {
        host: PGHOST,
        port: Number(PGPORT ?? 5432),
        user: PGUSER,
        password: PGPASSWORD,
        dbname: PGDATABASE ?? 'postgres',
    };
};

const warehouseConnectionToAppDatabase = (
    login: Pick<CreatePostgresCredentials, 'user' | 'password'>,
): CreatePostgresCredentials => {
    const { host, port, dbname } = appDatabase();
    return {
        type: WarehouseTypes.POSTGRES,
        host,
        port,
        dbname,
        schema: 'public',
        sslmode: 'disable',
        ...login,
    };
};

const testConnection = async (
    login: Pick<CreatePostgresCredentials, 'user' | 'password'>,
) =>
    warehouseClientFromCredentials(
        warehouseConnectionToAppDatabase(login),
    ).test();

describe('a Postgres warehouse connection aimed at the Lightdash app database (SPK-2352)', () => {
    it('connects when it carries the app database login, so the refusals below are about the login', async () => {
        const { user, password } = appDatabase();
        await expect(testConnection({ user, password })).resolves.toBe(
            undefined,
        );
    });

    it('does not sign in with a blank user and a blank password', async () => {
        await expect(
            testConnection({ user: '', password: '' }),
        ).rejects.toThrow();
    });

    it('does not sign in with the app database user and a blank password', async () => {
        const { user } = appDatabase();
        await expect(testConnection({ user, password: '' })).rejects.toThrow();
    });
});
