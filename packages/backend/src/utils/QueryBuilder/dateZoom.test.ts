import {
    DateGranularity,
    DimensionType,
    FieldType,
    TimeFrames,
    type CompiledDimension,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { updateExploreWithDateZoom } from './dateZoom';
import { EXPLORE, warehouseClientMock } from './MetricQueryBuilder.mock';

const dim = (
    name: string,
    type: DimensionType,
    extra: Partial<CompiledDimension> = {},
): CompiledDimension => ({
    type,
    name,
    label: name,
    table: 'table1',
    tableLabel: 'table1',
    fieldType: FieldType.DIMENSION,
    sql: '${TABLE}.ts',
    compiledSql: '"table1".ts',
    tablesReferences: ['table1'],
    hidden: false,
    ...extra,
});

const datePart = (
    name: string,
    type: DimensionType,
    timeInterval: TimeFrames,
) =>
    dim(name, type, {
        timeInterval,
        timeIntervalBaseDimensionName: 'ts',
        timeIntervalBaseDimensionType: DimensionType.TIMESTAMP,
    });

const explore: Explore = {
    ...EXPLORE,
    tables: {
        ...EXPLORE.tables,
        table1: {
            ...EXPLORE.tables.table1,
            dimensions: {
                ...EXPLORE.tables.table1.dimensions,
                ts: dim('ts', DimensionType.TIMESTAMP, {
                    isIntervalBase: true,
                }),
                ts_day: dim('ts_day', DimensionType.DATE, {
                    timeInterval: TimeFrames.DAY,
                    timeIntervalBaseDimensionName: 'ts',
                }),
                ts_hour_of_day_num: datePart(
                    'ts_hour_of_day_num',
                    DimensionType.NUMBER,
                    TimeFrames.HOUR_OF_DAY_NUM,
                ),
                ts_day_of_week_name: datePart(
                    'ts_day_of_week_name',
                    DimensionType.STRING,
                    TimeFrames.DAY_OF_WEEK_NAME,
                ),
                ts_fiscal_quarter: dim(
                    'ts_fiscal_quarter',
                    DimensionType.STRING,
                    {
                        customTimeInterval: 'fiscal_quarter',
                        timeIntervalBaseDimensionName: 'ts',
                    },
                ),
            },
        },
    },
};

const metricQuery = (dimensions: string[]): MetricQuery => ({
    exploreName: 'table1',
    dimensions,
    metrics: ['table1_metric1'],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
});

const zoom = (
    dimensions: string[],
    xAxisFieldId?: string,
    granularity: string = DateGranularity.MONTH,
) =>
    updateExploreWithDateZoom(
        explore,
        metricQuery(dimensions),
        warehouseClientMock,
        [],
        { granularity, xAxisFieldId },
    );

describe('updateExploreWithDateZoom with date parts', () => {
    test('leaves a chart whose only time fields are date parts unchanged', () => {
        const result = zoom([
            'table1_ts_hour_of_day_num',
            'table1_ts_day_of_week_name',
        ]);
        expect(result.dateZoomApplied).toBe(false);
        expect(result.explore).toBe(explore);
    });

    test('zooms the real date field, not a date part listed before it', () => {
        const result = zoom(['table1_ts_hour_of_day_num', 'table1_ts_day']);
        expect(result.dateZoomApplied).toBe(true);
        expect(result.dateZoomTargetFieldId).toBe('table1_ts_day');
        expect(
            result.explore.tables.table1.dimensions.ts_hour_of_day_num,
        ).toEqual(explore.tables.table1.dimensions.ts_hour_of_day_num);
        expect(
            result.explore.tables.table1.dimensions.ts_day.timeInterval,
        ).toBe(TimeFrames.MONTH);
    });

    test('does not zoom a date part passed as the x-axis field', () => {
        const result = zoom(
            ['table1_ts_hour_of_day_num', 'table1_ts_day'],
            'table1_ts_hour_of_day_num',
        );
        expect(result.dateZoomTargetFieldId).toBe('table1_ts_day');
        expect(
            result.explore.tables.table1.dimensions.ts_hour_of_day_num,
        ).toEqual(explore.tables.table1.dimensions.ts_hour_of_day_num);
    });

    test('still zooms a custom granularity dimension', () => {
        const result = zoom(['table1_ts_fiscal_quarter']);
        expect(result.dateZoomApplied).toBe(true);
        expect(result.dateZoomTargetFieldId).toBe('table1_ts_fiscal_quarter');
    });

    test('zooms the real date, not a date part, to a custom granularity', () => {
        const result = zoom(
            ['table1_ts_hour_of_day_num', 'table1_ts_day'],
            undefined,
            'fiscal_quarter',
        );
        expect(result.dateZoomTargetFieldId).toBe('table1_ts_day');
        expect(
            result.explore.tables.table1.dimensions.ts_day.customTimeInterval,
        ).toBe('fiscal_quarter');
        expect(
            result.explore.tables.table1.dimensions.ts_hour_of_day_num,
        ).toEqual(explore.tables.table1.dimensions.ts_hour_of_day_num);
    });
});
