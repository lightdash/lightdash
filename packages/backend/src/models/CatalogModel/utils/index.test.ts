import {
    ApiConnectorType,
    ExploreType,
    FieldType,
    type Explore,
} from '@lightdash/common';
import { validExplore } from '../../../services/ProjectService/ProjectService.mock';
import { convertExploresToCatalog, getChartFieldUsageChanges } from './index';

describe('convertExploresToCatalog explore keys', () => {
    const convert = (explore: Explore) =>
        convertExploresToCatalog(
            'project-uuid',
            [{ ...explore, cachedExploreUuid: 'cached-explore-uuid' }],
            [],
        ).catalogInserts.map(
            ({ explore_type, explore_live_integration, explore_tags }) => ({
                explore_type,
                explore_live_integration,
                explore_tags,
            }),
        );

    it('copies the type and tags of an explore onto its table and field rows', () => {
        const rows = convert({ ...validExplore, tags: ['finance', 'core'] });

        // The table row, then one row per visible base-table field.
        expect(rows).toHaveLength(3);
        rows.forEach((row) =>
            expect(row).toEqual({
                explore_type: ExploreType.DEFAULT,
                explore_live_integration: null,
                explore_tags: ['finance', 'core'],
            }),
        );
    });

    it('stores an explore with no type as default, so the type is never null', () => {
        const { type, ...untypedExplore } = validExplore;

        expect(type).toBe(ExploreType.DEFAULT);
        convert(untypedExplore).forEach((row) =>
            expect(row).toEqual({
                explore_type: ExploreType.DEFAULT,
                explore_live_integration: null,
                explore_tags: [],
            }),
        );
    });

    it('copies the integration of a live source explore', () => {
        const rows = convert({
            ...validExplore,
            type: ExploreType.API_SOURCE,
            apiSource: {
                connectionUuid: 'connection-uuid',
                integration: ApiConnectorType.HUBSPOT,
                baseVersion: 1,
                filterGroups: { or: false, nested: false },
                maxDimensions: null,
                maxMetrics: null,
                dateRange: null,
                fields: {},
                incompatible: [],
            },
        });

        expect(rows).toHaveLength(3);
        rows.forEach((row) =>
            expect(row).toEqual({
                explore_type: ExploreType.API_SOURCE,
                explore_live_integration: ApiConnectorType.HUBSPOT,
                explore_tags: [],
            }),
        );
    });
});

describe('getChartFieldUsageChanges', () => {
    it('attributes qualified base and aliased join fields to their canonical explores', async () => {
        const explore = {
            name: 'analytics__orders',
            baseTable: 'analytics__orders',
            tables: {
                analytics__orders: {
                    name: 'analytics__orders',
                    originalName: 'orders',
                    dimensions: {
                        order_id: {
                            name: 'order_id',
                            table: 'analytics__orders',
                        },
                    },
                    metrics: {},
                },
                payments_alias: {
                    name: 'payments_alias',
                    originalName: 'payments',
                    canonicalName: 'finance__payments',
                    dimensions: {},
                    metrics: {
                        payment_total: {
                            name: 'payment_total',
                            table: 'payments_alias',
                        },
                    },
                },
            },
        } as unknown as Explore;
        const getCachedExploresTableNameMap = vi.fn(
            async (_projectUuid: string, tableNames: string[]) =>
                Object.fromEntries(
                    tableNames.map((tableName) => [
                        tableName,
                        `${tableName}-uuid`,
                    ]),
                ),
        );

        const result = await getChartFieldUsageChanges(
            'project-uuid',
            explore,
            {
                oldChartFields: { dimensions: [], metrics: [] },
                newChartFields: {
                    dimensions: ['analytics__orders_order_id'],
                    metrics: ['payments_alias_payment_total'],
                },
            },
            getCachedExploresTableNameMap,
        );

        expect(getCachedExploresTableNameMap).toHaveBeenCalledWith(
            'project-uuid',
            expect.arrayContaining(['analytics__orders', 'finance__payments']),
        );
        expect(getCachedExploresTableNameMap.mock.calls[0][1]).toHaveLength(2);
        expect(result.fieldsToIncrement).toHaveLength(2);
        expect(result.fieldsToIncrement).toEqual(
            expect.arrayContaining([
                {
                    cachedExploreUuid: 'analytics__orders-uuid',
                    fieldName: 'order_id',
                    fieldType: FieldType.DIMENSION,
                },
                {
                    cachedExploreUuid: 'finance__payments-uuid',
                    fieldName: 'payment_total',
                    fieldType: FieldType.METRIC,
                },
            ]),
        );
        expect(result.fieldsToDecrement).toEqual([]);
    });
});
