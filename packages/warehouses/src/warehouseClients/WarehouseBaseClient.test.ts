import {
    DimensionType,
    WarehouseDatabaseListingNotSupportedError,
} from '@lightdash/common';
import { BigqueryWarehouseClient } from './BigqueryWarehouseClient';
import { credentials } from './BigqueryWarehouseClient.mock';

describe('WarehouseBaseClient database listing defaults', () => {
    test('listDatabases refuses with the not-supported error', async () => {
        const client = new BigqueryWarehouseClient(credentials);
        await expect(client.listDatabases()).rejects.toBeInstanceOf(
            WarehouseDatabaseListingNotSupportedError,
        );
        await expect(client.listDatabases()).rejects.toThrow(
            'Additional databases are not supported for bigquery yet',
        );
    });

    test('getTablesForDatabase refuses with the not-supported error', async () => {
        const client = new BigqueryWarehouseClient(credentials);
        await expect(
            client.getTablesForDatabase({
                name: 'other',
                database: 'other',
                schema: null,
                isDefault: false,
            }),
        ).rejects.toBeInstanceOf(WarehouseDatabaseListingNotSupportedError);
    });
});

describe('WarehouseBaseClient.parseWarehouseCatalog', () => {
    afterEach(() => {
        delete (Object.prototype as Record<string, unknown>).public;
        delete (Object.prototype as Record<string, unknown>).orders;
        delete (Object.prototype as Record<string, unknown>).id;
        delete (Object as unknown as Record<string, unknown>).public;
        delete (Object as unknown as Record<string, unknown>).orders;
        delete (Object.prototype.toString as unknown as Record<string, unknown>)
            .public;
    });

    test.each(['__proto__', 'constructor', 'toString'] as const)(
        'handles %s across catalog levels without touching prototypes',
        (key) => {
            const client = new BigqueryWarehouseClient(credentials);
            const catalog = client.parseWarehouseCatalog(
                [
                    {
                        table_catalog: key,
                        table_schema: 'public',
                        table_name: 'orders',
                        column_name: 'id',
                        data_type: 'STRING',
                    },
                    {
                        table_catalog: 'db',
                        table_schema: key,
                        table_name: 'orders',
                        column_name: key,
                        data_type: 'STRING',
                    },
                ],
                () => DimensionType.STRING,
            );

            expect(Object.hasOwn(Object.prototype, 'public')).toBe(false);
            expect(Object.hasOwn(Object.prototype, 'orders')).toBe(false);
            expect(Object.hasOwn(Object.prototype, 'id')).toBe(false);
            expect(Object.hasOwn(Object, 'public')).toBe(false);
            expect(Object.hasOwn(Object, 'orders')).toBe(false);
            expect(Object.hasOwn(Object.prototype.toString, 'public')).toBe(
                false,
            );

            expect(Object.hasOwn(catalog, key)).toBe(true);
            expect(catalog[key].public.orders.id).toBe(DimensionType.STRING);
            expect(Object.hasOwn(catalog.db, key)).toBe(true);
            expect(Object.hasOwn(catalog.db[key].orders, key)).toBe(true);
            expect(catalog.db[key].orders[key]).toBe(DimensionType.STRING);
        },
    );
});
