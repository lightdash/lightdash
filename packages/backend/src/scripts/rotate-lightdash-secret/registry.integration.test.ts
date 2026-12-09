import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../testing/migratedDatabase';
import { EncryptionUtil } from '../../utils/EncryptionUtil/EncryptionUtil';
import { CIPHERTEXT_REGISTRY, NON_SECRET_BINARY_COLUMNS } from './registry';
import { runSecretRotation } from './rotation';

let migrated: MigratedDatabase;
beforeAll(async () => {
    migrated = await createMigratedDatabase();
});
afterAll(async () => {
    await migrated?.destroy();
});

const binaryColumnsInSchema = async (): Promise<string[]> => {
    const rows: { table_name: string; column_name: string }[] = await migrated
        .database('information_schema.columns')
        .select('table_name', 'column_name')
        .where({ table_schema: 'public', data_type: 'bytea' });
    return rows.map((row) => `${row.table_name}.${row.column_name}`).sort();
};

test('every bytea column is registered for rotation or declared non-secret', async () => {
    const registered = CIPHERTEXT_REGISTRY.map(
        (entry) => `${entry.table}.${entry.column}`,
    );
    const declaredNonSecret = NON_SECRET_BINARY_COLUMNS.map(
        (entry) => `${entry.table}.${entry.column}`,
    );
    const unclassified = (await binaryColumnsInSchema()).filter(
        (column) =>
            !registered.includes(column) && !declaredNonSecret.includes(column),
    );
    expect(unclassified).toEqual([]);
});

test('every registered or declared column exists as bytea in the schema', async () => {
    const inSchema = await binaryColumnsInSchema();
    const declared = [...CIPHERTEXT_REGISTRY, ...NON_SECRET_BINARY_COLUMNS].map(
        (entry) => `${entry.table}.${entry.column}`,
    );
    expect(declared.filter((column) => !inSchema.includes(column))).toEqual([]);
});

test('every registered primary key column exists on its table', async () => {
    const missing = (
        await Promise.all(
            CIPHERTEXT_REGISTRY.map(async (entry) =>
                (await migrated.database.schema.hasColumn(
                    entry.table,
                    entry.primaryKeyColumn,
                ))
                    ? null
                    : `${entry.table}.${entry.primaryKeyColumn}`,
            ),
        )
    ).filter((column) => column !== null);
    expect(missing).toEqual([]);
});

test('a dry run over every registered table succeeds against the real schema', async () => {
    const lightdashSecrets = {
        active: 'new secret',
        fallbacks: ['old secret'],
        all: ['new secret', 'old secret'],
    };
    const report = await runSecretRotation(
        {
            database: migrated.database,
            encryptionUtil: new EncryptionUtil({
                lightdashConfig: {
                    lightdashSecret: lightdashSecrets.active,
                    lightdashSecrets,
                },
            }),
            lightdashSecrets,
        },
        { execute: false, batchSize: 100, tables: null },
    );
    expect(report.ciphertext.every((result) => result.tablePresent)).toBe(true);
    expect(report.tokenHashes.every((result) => result.tablePresent)).toBe(
        true,
    );
});
