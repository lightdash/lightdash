import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
} from '@lightdash/common';
import { z } from 'zod';
import { column, type LiveCatalogTable } from './catalog/catalog';
import {
    defineLiveModel,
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

describe('defineLiveModel', () => {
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
    const declared = toTable('deals', ['id']);
    const model = defineLiveModel<ApiConnectorType.HYDRA, string[]>({
        catalog: { kind: 'records', tables: [declared] },
        models: [
            {
                name: 'deals',
                table: 'deals',
                label: 'Deals',
                description: 'Deals.',
                dimensions: [{ column: 'id', label: 'ID' }],
                metrics: [],
            },
        ],
        scan: async () => [],
        metadata: z.array(z.string()),
        extend: (objects) => ({
            catalog: {
                tables: objects.map((object) => toTable(object, ['name'])),
                columns: { deals: toTable('deals', ['Stage']).columns },
            },
            models: [
                {
                    name: 'tickets',
                    table: 'tickets',
                    label: 'Support tickets',
                    description: 'Tickets.',
                    dimensions: [{ column: 'name', label: 'Subject' }],
                    metrics: [],
                },
            ],
            fields: {
                deals: { dimensions: [{ column: 'stage', label: 'Stage' }] },
            },
        }),
    });

    it('builds the explores of scanned tables from their models, or their default models', () => {
        const extension = extendLiveModel(model, ['tickets', 'invoice']);
        expect(
            extension?.explores?.map(({ name, label, dimensions }) => [
                name,
                label,
                dimensions.map((field) => field.label),
            ]),
        ).toStrictEqual([
            ['tickets', 'Support tickets', ['Subject']],
            ['invoice', 'invoice', ['name']],
        ]);
    });

    it('joins the fields a scan adds to a declared model with its table', () => {
        const extension = extendLiveModel(model, ['tickets']);
        expect(
            extension?.fields?.deals.dimensions.map(({ name, apiName }) => [
                name,
                apiName,
            ]),
        ).toStrictEqual([
            ['id', 'id'],
            ['stage', 'Stage'],
        ]);
    });

    it('refuses a model over a table the scan did not find', () => {
        expect(() => extendLiveModel(model, ['invoice'])).toThrow(
            "Live models over tables the scan didn't find: tickets",
        );
    });
});
