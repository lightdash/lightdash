import { WarehouseTableType } from '@lightdash/common';
import { WarehouseAvailableTablesModel } from './WarehouseAvailableTablesModel';

const RESERVED_KEYS = ['__proto__', 'constructor', 'toString'] as const;

describe('WarehouseAvailableTablesModel.toWarehouseCatalog', () => {
    afterEach(() => {
        delete (Object.prototype as Record<string, unknown>).notes;
        delete (Object.prototype as Record<string, unknown>).public;
        delete (Object.prototype as Record<string, unknown>).orders;
        delete (Object as unknown as Record<string, unknown>).notes;
        delete (Object as unknown as Record<string, unknown>).public;
    });

    test.each(RESERVED_KEYS)(
        'handles %s as a database, schema, or table name without touching prototypes',
        (key) => {
            const catalog = WarehouseAvailableTablesModel.toWarehouseCatalog([
                {
                    database: key,
                    schema: 'public',
                    table: 'notes',
                    partition_column: null,
                    table_type: WarehouseTableType.TABLE,
                },
                {
                    database: 'warehouse_db',
                    schema: key,
                    table: 'notes',
                    partition_column: null,
                    table_type: WarehouseTableType.VIEW,
                },
                {
                    database: 'warehouse_db',
                    schema: 'public',
                    table: key,
                    partition_column: null,
                    table_type: WarehouseTableType.TABLE,
                },
            ]);

            expect(Object.hasOwn(Object.prototype, 'notes')).toBe(false);
            expect(Object.hasOwn(Object.prototype, 'public')).toBe(false);
            expect(Object.hasOwn(Object, 'notes')).toBe(false);
            expect(Object.hasOwn(Object, 'public')).toBe(false);

            expect(Object.hasOwn(catalog, key)).toBe(true);
            expect(catalog[key].public.notes).toEqual({
                partitionColumn: undefined,
                tableType: WarehouseTableType.TABLE,
            });
            expect(Object.hasOwn(catalog.warehouse_db, key)).toBe(true);
            expect(catalog.warehouse_db[key].notes).toEqual({
                partitionColumn: undefined,
                tableType: WarehouseTableType.VIEW,
            });
            expect(Object.hasOwn(catalog.warehouse_db.public, key)).toBe(true);
            expect(catalog.warehouse_db.public[key]).toEqual({
                partitionColumn: undefined,
                tableType: WarehouseTableType.TABLE,
            });
            expect(Object.getPrototypeOf(catalog.warehouse_db.public)).toBe(
                null,
            );
        },
    );

    test('preserves ordinary catalog structure and JSON serialization', () => {
        const catalog = WarehouseAvailableTablesModel.toWarehouseCatalog([
            {
                database: 'jaffle',
                schema: 'public',
                table: 'orders',
                partition_column: null,
                table_type: WarehouseTableType.TABLE,
            },
            {
                database: 'jaffle',
                schema: 'public',
                table: 'customers',
                partition_column: null,
                table_type: WarehouseTableType.VIEW,
            },
        ]);

        expect(JSON.parse(JSON.stringify(catalog))).toEqual({
            jaffle: {
                public: {
                    orders: { tableType: WarehouseTableType.TABLE },
                    customers: { tableType: WarehouseTableType.VIEW },
                },
            },
        });
    });
});
