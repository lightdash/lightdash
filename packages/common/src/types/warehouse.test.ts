import { DimensionType } from './field';
import {
    catalogHasTimestampDomains,
    ensureCatalogTable,
    ensureCatalogTimestampDomainsKey,
    getCatalogMissingEntries,
    getCatalogNestedColumnShape,
    getCatalogNestedColumnsUnavailableReason,
    getCatalogTable,
    getCatalogTableNativeTypes,
    getCatalogTimestampDomain,
    getUserAttributeQueryTags,
    getWarehouseTableType,
    isWarehouseTableType,
    replaceCatalogTable,
    sanitizeQueryTagKey,
    sanitizeQueryTagValue,
    setCatalogMissingEntries,
    setCatalogNativeType,
    setCatalogNestedColumnShape,
    setCatalogNestedColumnsUnavailable,
    setCatalogTimestampDomain,
    WarehouseTableType,
    type WarehouseCatalog,
} from './warehouse';

describe('getUserAttributeQueryTags', () => {
    it('prefixes and sanitizes user attribute names for query tags', () => {
        expect(
            getUserAttributeQueryTags({
                country: ['US'],
                'Plan Tier': ['Enterprise Customer/EMEA'],
            }),
        ).toEqual({
            user_attribute_country: 'us',
            user_attribute_plan_tier: 'enterprise_customer_emea',
        });
    });

    it('joins and sanitizes multi-value user attributes', () => {
        expect(
            getUserAttributeQueryTags({
                region: ['north', 'south'],
            }),
        ).toEqual({
            user_attribute_region: 'north_south',
        });
    });

    it('skips empty user attributes', () => {
        expect(
            getUserAttributeQueryTags({
                empty: [],
                blank: [''],
                whitespace: ['   '],
                present: ['yes'],
            }),
        ).toEqual({
            user_attribute_present: 'yes',
        });
    });

    it('limits user attribute query tags to safe metadata sizes', () => {
        const result = getUserAttributeQueryTags({
            ...Object.fromEntries(
                Array.from({ length: 5 }, (_, index) => [
                    `blank_${index}`,
                    [''],
                ]),
            ),
            ...Object.fromEntries(
                Array.from({ length: 25 }, (_, index) => [
                    `attribute_${index}`,
                    ['x'.repeat(250)],
                ]),
            ),
        });

        expect(Object.keys(result)).toHaveLength(20);
        expect(result.user_attribute_attribute_0).toHaveLength(60);
        expect(result.user_attribute_attribute_19).toHaveLength(60);
        expect(result.user_attribute_attribute_20).toBeUndefined();
        expect(result.user_attribute_attribute_24).toBeUndefined();
    });

    it('uses BigQuery-compatible metadata normalization', () => {
        expect(sanitizeQueryTagKey('Invalid query tag !')).toBe(
            'invalid_query_tag__',
        );
        expect(sanitizeQueryTagValue("O'Reilly Media")).toBe('o_reilly_media');
    });
});

describe('catalog timestamp domain sidecar', () => {
    const buildCatalog = (): WarehouseCatalog => ({
        db: { schema: { table: { created_at: DimensionType.TIMESTAMP } } },
    });

    it('reports a catalog without the sidecar as pre-domain', () => {
        expect(catalogHasTimestampDomains(buildCatalog())).toBe(false);
    });

    it('reports a catalog with a classified column as domain-aware', () => {
        const catalog = buildCatalog();
        setCatalogTimestampDomain(
            catalog,
            'db',
            'schema',
            'table',
            'created_at',
            'naive',
        );
        expect(catalogHasTimestampDomains(catalog)).toBe(true);
    });

    it('marks a domain-less catalog without clobbering classifications', () => {
        const empty = buildCatalog();
        ensureCatalogTimestampDomainsKey(empty);
        expect(catalogHasTimestampDomains(empty)).toBe(true);

        const classified = buildCatalog();
        setCatalogTimestampDomain(
            classified,
            'db',
            'schema',
            'table',
            'created_at',
            'aware',
        );
        ensureCatalogTimestampDomainsKey(classified);
        expect(
            getCatalogTimestampDomain(
                classified,
                'db',
                'schema',
                'table',
                'created_at',
            ),
        ).toEqual('aware');
    });
});

describe('getWarehouseTableType', () => {
    it.each([
        ['BASE TABLE', WarehouseTableType.TABLE],
        ['MANAGED', WarehouseTableType.TABLE],
        ['STREAMING_TABLE', WarehouseTableType.TABLE],
        ['MergeTree', WarehouseTableType.TABLE],
        ['VIEW', WarehouseTableType.VIEW],
        ['View', WarehouseTableType.VIEW],
        ['VIRTUAL_VIEW', WarehouseTableType.VIEW],
        ['MATERIALIZED VIEW', WarehouseTableType.MATERIALIZED_VIEW],
        ['MATERIALIZED_VIEW', WarehouseTableType.MATERIALIZED_VIEW],
        ['MaterializedView', WarehouseTableType.MATERIALIZED_VIEW],
        ['EXTERNAL', WarehouseTableType.EXTERNAL],
        ['EXTERNAL TABLE', WarehouseTableType.EXTERNAL],
        ['EXTERNAL_TABLE', WarehouseTableType.EXTERNAL],
        ['FOREIGN', WarehouseTableType.EXTERNAL],
        [null, WarehouseTableType.TABLE],
        [undefined, WarehouseTableType.TABLE],
        [42, WarehouseTableType.TABLE],
    ])('maps %s to %s', (raw, expected) => {
        expect(getWarehouseTableType(raw)).toBe(expected);
    });
});

describe('isWarehouseTableType', () => {
    it('accepts stored enum values and rejects raw warehouse strings', () => {
        expect(isWarehouseTableType('view')).toBe(true);
        expect(isWarehouseTableType('VIEW')).toBe(false);
        expect(isWarehouseTableType(null)).toBe(false);
    });
});

describe('catalog sidecars with prototype-reserved identifiers', () => {
    const reservedKeys = ['__proto__', 'constructor', 'toString'] as const;

    afterEach(() => {
        delete (Object.prototype as Record<string, unknown>).public;
        delete (Object.prototype as Record<string, unknown>).orders;
        delete (Object.prototype as Record<string, unknown>).created_at;
        delete (Object as unknown as Record<string, unknown>).public;
        delete (Object as unknown as Record<string, unknown>).orders;
    });

    test.each(reservedKeys)(
        'stores and reads sidecar entries for %s without touching Object.prototype',
        (key) => {
            const catalog: WarehouseCatalog = {};

            setCatalogTimestampDomain(
                catalog,
                key,
                'public',
                'orders',
                'created_at',
                'naive',
            );
            setCatalogTimestampDomain(
                catalog,
                'db',
                key,
                'orders',
                key,
                'aware',
            );
            setCatalogNestedColumnShape(catalog, key, 'public', 'orders', key, {
                repeated: true,
                record: false,
            });
            setCatalogNativeType(catalog, 'db', key, 'orders', key, 'DATETIME');
            setCatalogNestedColumnsUnavailable(
                catalog,
                key,
                'public',
                'orders',
                'unsupported',
            );
            setCatalogMissingEntries(catalog, [
                {
                    database: key,
                    schema: 'public',
                    table: 'orders',
                    columns: null,
                },
            ]);

            expect(Object.hasOwn(Object.prototype, 'public')).toBe(false);
            expect(Object.hasOwn(Object.prototype, 'orders')).toBe(false);
            expect(Object.hasOwn(Object.prototype, 'created_at')).toBe(false);
            expect(Object.hasOwn(Object, 'public')).toBe(false);
            expect(Object.hasOwn(Object, 'orders')).toBe(false);

            expect(
                getCatalogTimestampDomain(
                    catalog,
                    key,
                    'public',
                    'orders',
                    'created_at',
                ),
            ).toBe('naive');
            expect(
                getCatalogTimestampDomain(catalog, 'db', key, 'orders', key),
            ).toBe('aware');
            expect(
                getCatalogNestedColumnShape(
                    catalog,
                    key,
                    'public',
                    'orders',
                    key,
                ),
            ).toEqual({ repeated: true, record: false });
            expect(
                getCatalogTableNativeTypes(catalog, 'db', key, 'orders')[key],
            ).toBe('DATETIME');
            expect(
                getCatalogNestedColumnsUnavailableReason(
                    catalog,
                    key,
                    'public',
                    'orders',
                ),
            ).toBe('unsupported');
            expect(getCatalogMissingEntries(catalog)).toEqual([
                {
                    database: key,
                    schema: 'public',
                    table: 'orders',
                    columns: null,
                },
            ]);

            const roundTripped = JSON.parse(
                JSON.stringify(catalog),
            ) as WarehouseCatalog;
            expect(
                getCatalogTimestampDomain(
                    roundTripped,
                    key,
                    'public',
                    'orders',
                    'created_at',
                ),
            ).toBe('naive');
            expect(
                getCatalogTimestampDomain(
                    roundTripped,
                    'missing_db',
                    'public',
                    'orders',
                    'created_at',
                ),
            ).toBeUndefined();
            expect(
                getCatalogNestedColumnShape(
                    roundTripped,
                    key,
                    'public',
                    'orders',
                    key,
                ),
            ).toEqual({ repeated: true, record: false });
            expect(
                getCatalogTableNativeTypes(roundTripped, 'db', key, 'orders')[
                    key
                ],
            ).toBe('DATETIME');
            expect(
                getCatalogNestedColumnsUnavailableReason(
                    roundTripped,
                    key,
                    'public',
                    'orders',
                ),
            ).toBe('unsupported');
            expect(
                getCatalogTable(roundTripped, 'missing_db', 'public', 'orders'),
            ).toBeUndefined();

            const ensured = ensureCatalogTable(catalog, key, key, key);
            ensured[key] = DimensionType.STRING;
            expect(getCatalogTable(catalog, key, key, key)?.[key]).toBe(
                DimensionType.STRING,
            );

            const replaced = replaceCatalogTable(catalog, key, key, key);
            replaced.fresh = DimensionType.NUMBER;
            expect(getCatalogTable(catalog, key, key, key)).toEqual({
                fresh: DimensionType.NUMBER,
            });
        },
    );
});
