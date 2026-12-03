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
    const catalog = defineLiveCatalog<ApiConnectorType.HYDRA, string[]>({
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
        ).toStrictEqual([['tickets', 'tickets', [['name', 'Name']]]]);
        expect(getFields(extension?.fields?.deals.dimensions)).toStrictEqual([
            ['id', 'ID'],
            ['stage', 'Stage'],
        ]);
    });

    it('uses the models the integration writes over the catalog', () => {
        const model = buildLiveModel(catalog, {
            declared,
            toModel: (table) => ({
                name: table.name,
                table: table.name,
                label: 'Support tickets',
                description: 'Tickets.',
                dimensions: [{ column: 'name', label: 'Subject' }],
                metrics: [],
            }),
            toFields: ({ columns }) => ({
                dimensions: columns.map((col) => ({
                    name: `property_${col.key}`,
                    column: col.key,
                    label: `Deal ${col.label}`,
                })),
            }),
        });
        const extension = extendLiveModel(model, ['tickets']);
        expect(
            extension?.explores?.map(({ label, dimensions }) => [
                label,
                getFields(dimensions),
            ]),
        ).toStrictEqual([['Support tickets', [['name', 'Subject']]]]);
        expect(getFields(extension?.fields?.deals.dimensions)).toStrictEqual([
            ['id', 'ID'],
            ['property_stage', 'Deal Stage'],
        ]);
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
