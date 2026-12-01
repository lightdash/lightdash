import {
    defaultNullSafeEqualSql,
    formatSql,
    SortByDirection,
    SupportedDbtAdapter,
    VizAggregationOptions,
    VizIndexType,
    WarehouseTypes,
    type WarehouseSqlBuilder,
} from '@lightdash/common';
import { PivotQueryBuilder } from '../PivotQueryBuilder';

const bigquerySqlBuilder = {
    getFieldQuoteChar: () => '`',
    getAdapterType: () => SupportedDbtAdapter.BIGQUERY,
    supportsCteMaterialization: () => true,
    getNullSafeEqualSql: defaultNullSafeEqualSql,
    getNullSafeEqualJoinSql: defaultNullSafeEqualSql,
} as unknown as WarehouseSqlBuilder;

describe('PivotQueryBuilder snapshot: float group-by queries', () => {
    // BigQuery refuses FLOAT64 as a PARTITION BY key, so no window may
    // partition by the group-by column.
    test.each([
        ['without a sort', undefined, false],
        [
            'sorted by a metric',
            [{ reference: 'event_id', direction: SortByDirection.DESC }],
            false,
        ],
        ['folding overflow groups', undefined, true],
    ])(
        'matches snapshot for a BigQuery pivot grouped by a float column %s',
        (_, sortBy, foldOverflowGroups) => {
            const sql = new PivotQueryBuilder(
                'SELECT * FROM events',
                {
                    indexColumn: [
                        { reference: 'date', type: VizIndexType.TIME },
                    ],
                    valuesColumns: [
                        {
                            reference: 'event_id',
                            aggregation: VizAggregationOptions.SUM,
                        },
                    ],
                    groupByColumns: [{ reference: 'score' }],
                    sortBy,
                    foldOverflowGroups,
                },
                bigquerySqlBuilder,
            ).toSql({ columnLimit: 10 });

            expect(formatSql(sql, WarehouseTypes.BIGQUERY)).toMatchSnapshot();
        },
    );
});
