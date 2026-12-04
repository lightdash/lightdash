import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
} from '@lightdash/common';
import { z } from 'zod';
import { column, type LiveCatalogTable } from './catalog/catalog';
import {
    buildLiveModel,
    defineLiveCatalog,
    extendLiveModel,
    findAccessRule,
    readRule,
} from './integration';

describe('findAccessRule', () => {
    const report = readRule('POST', '/v1/report');
    const objects = readRule('GET', '/v1/objects', { exact: true });
    const record = readRule('GET', '/v1/objects/{object}/records/{id}', {
        exact: true,
    });
    const deals = readRule('POST', '/v1/objects/deals/report', {
        exact: true,
        entry: 'deals',
    });
    const rules = [report, objects, record, deals];
    const find = (method: 'GET' | 'POST', path: string) =>
        findAccessRule(rules, { method, path });

    it('matches a plain rule as a path prefix, as before', () => {
        expect(find('POST', '/v1/report')).toBe(report);
        expect(find('POST', '/v1/report/')).toBe(report);
        expect(find('POST', '/v1/report/extra')).toBe(report);
        expect(find('POST', '/v1/reports')).toBeUndefined();
    });

    it('matches an exact rule only on its own path', () => {
        expect(find('GET', '/v1/objects')).toBe(objects);
        expect(find('GET', '/v1/objects/')).toBe(objects);
        expect(find('GET', '/v1/objects/deals')).toBeUndefined();
    });

    it('matches a template segment against one non-empty segment', () => {
        expect(find('GET', '/v1/objects/deals/records/42')).toBe(record);
        expect(find('GET', '/v1/objects//records/42')).toBeUndefined();
        expect(find('GET', '/v1/objects/deals/records/42/x')).toBeUndefined();
    });

    it('pairs the method with the path', () => {
        expect(find('POST', '/v1/objects/deals/report')).toBe(deals);
        expect(find('GET', '/v1/objects/deals/report')).toBeUndefined();
        expect(find('POST', '/v1/objects/other/report')).toBeUndefined();
    });
});

describe('buildLiveModel', () => {
    const toTable = (name: string, vendorKeys: string[]): LiveCatalogTable => ({
        name,
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: vendorKeys.map((vendorKey) =>
            column({
                vendorKey,
                label: vendorKey,
                type: DimensionType.STRING,
                filterOperators: [FilterOperator.EQUALS],
            }),
        ),
    });
    const catalog = defineLiveCatalog<ApiConnectorType.AIRTABLE, string[]>({
        kind: 'records',
        tables: [toTable('deals', ['id'])],
        scan: async () => [],
        metadata: z.array(z.string()),
        extend: (objects) => ({
            tables: objects.map((object) => toTable(object, ['Name'])),
            columns: { deals: toTable('deals', ['Stage']).columns },
        }),
    });
    const declared = [
        {
            name: 'deals',
            table: 'deals',
            label: 'Deals',
            description: 'Deals.',
            dimensions: [{ column: 'id', label: 'ID' }],
            metrics: [],
        },
    ];
    const getFields = (fields: { name: string; label: string }[] | undefined) =>
        fields?.map(({ name, label }) => [name, label]);

    it('gives a scanned table and added columns their default model and fields', () => {
        const model = buildLiveModel(catalog, { declared });
        const extension = extendLiveModel(model, ['tickets']);
        expect(
            extension?.explores?.map(({ name, label, dimensions }) => [
                name,
                label,
                getFields(dimensions),
            ]),
        ).toStrictEqual([['tickets', 'Tickets', [['name', 'Name']]]]);
        expect(getFields(extension?.fields?.deals.dimensions)).toStrictEqual([
            ['stage', 'Stage'],
        ]);
    });

    it('adds what the integration says of a scanned table and column, never a name', () => {
        const model = buildLiveModel(catalog, {
            declared,
            describeTable: () => ({
                label: 'Support tickets',
                onByDefault: false,
            }),
            describeColumn: (col, table) => ({
                aiHint: `${col.label} of ${table.name}`,
            }),
        });
        const extension = extendLiveModel(model, ['tickets']);
        expect(
            extension?.explores?.map(
                ({ name, label, onByDefault, dimensions }) => [
                    name,
                    label,
                    onByDefault,
                    dimensions.map((field) => [field.name, field.aiHint]),
                ],
            ),
        ).toStrictEqual([
            [
                'tickets',
                'Support tickets',
                false,
                [['name', 'Name of tickets']],
            ],
        ]);
        expect(
            extension?.fields?.deals.dimensions.map((field) => [
                field.name,
                field.aiHint,
            ]),
        ).toStrictEqual([['stage', 'Stage of deals']]);
    });

    it('leaves out an added column keyed like a declared one', () => {
        const model = buildLiveModel(
            defineLiveCatalog<ApiConnectorType.AIRTABLE, string[]>({
                kind: 'records',
                tables: [toTable('deals', ['id'])],
                scan: async () => [],
                metadata: z.array(z.string()),
                extend: (keys) => ({
                    columns: { deals: toTable('deals', keys).columns },
                }),
            }),
            { declared },
        );
        expect(
            getFields(
                extendLiveModel(model, ['id', 'Stage'])?.fields?.deals
                    .dimensions,
            ),
        ).toStrictEqual([['stage', 'Stage']]);
    });

    it('names an added field with a suffix when a declared field has its name', () => {
        const model = buildLiveModel(catalog, {
            declared: [
                {
                    ...declared[0],
                    dimensions: [{ name: 'stage', column: 'id', label: 'ID' }],
                },
            ],
        });
        expect(
            getFields(extendLiveModel(model, [])?.fields?.deals.dimensions),
        ).toStrictEqual([['stage_2', 'Stage']]);
    });

    it('builds the declared explores of a catalog that does not scan', () => {
        const model = buildLiveModel(
            defineLiveCatalog({
                kind: 'records',
                tables: [toTable('deals', ['id'])],
            }),
            { declared },
        );
        expect(model.explores.map(({ name, table }) => [name, table])).toEqual([
            ['deals', 'deals'],
        ]);
        expect(model.extend).toBeUndefined();
    });
});
