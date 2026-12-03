import {
    DimensionType,
    FilterOperator,
    FilterType,
    MetricType,
    UnitOfTime,
    type Explore,
    type filterRuleSchema,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { validExplore } from '../../../../services/ProjectService/ProjectService.mock';
import { anchorStructuredFilterDates } from './anchorStructuredFilterDates';

const tableA = validExplore.tables.a;
const explore: Explore = {
    ...validExplore,
    tables: {
        ...validExplore.tables,
        a: {
            ...tableA,
            dimensions: {
                ...tableA.dimensions,
                created_at: {
                    ...tableA.dimensions.dim1,
                    type: DimensionType.TIMESTAMP,
                    name: 'created_at',
                },
                created_day: {
                    ...tableA.dimensions.dim1,
                    type: DimensionType.DATE,
                    name: 'created_day',
                },
            },
        },
    },
};

const rangeRule = (
    fieldId: string,
    fieldType: DimensionType.DATE | DimensionType.TIMESTAMP,
): z.infer<typeof filterRuleSchema> => ({
    fieldId,
    fieldType,
    fieldFilterType: FilterType.DATE,
    operator: FilterOperator.IN_BETWEEN,
    values: ['2025-01-01', '2025-01-31'],
});
const tokyoJanuary = ['2024-12-31T15:00:00.000Z', '2025-01-31T14:59:59.999Z'];

const anchorDimensions = (rules: z.infer<typeof filterRuleSchema>[]) =>
    anchorStructuredFilterDates(
        {
            filters: {
                type: 'and',
                dimensions: rules,
                metrics: null,
                tableCalculations: null,
            },
            customMetrics: null,
        },
        explore,
        'Asia/Tokyo',
    ).filters?.dimensions;

describe('anchorStructuredFilterDates', () => {
    it('anchors by the explore field type, not the declared one', () => {
        expect(
            anchorDimensions([
                rangeRule('a_created_at', DimensionType.DATE),
                rangeRule('a_created_day', DimensionType.TIMESTAMP),
            ]),
        ).toEqual([
            {
                ...rangeRule('a_created_at', DimensionType.DATE),
                values: tokyoJanuary,
            },
            rangeRule('a_created_day', DimensionType.TIMESTAMP),
        ]);
    });

    it('returns the same config when nothing is anchored', () => {
        const queryConfig = {
            filters: {
                type: 'and' as const,
                dimensions: [
                    {
                        fieldId: 'a_created_at',
                        fieldType: DimensionType.TIMESTAMP,
                        fieldFilterType: FilterType.DATE,
                        operator: FilterOperator.IN_THE_PAST,
                        values: [1],
                        settings: {
                            unitOfTime: UnitOfTime.months,
                            completed: true,
                        },
                    } satisfies z.infer<typeof filterRuleSchema>,
                ],
                metrics: null,
                tableCalculations: null,
            },
            customMetrics: null,
        };
        expect(
            anchorStructuredFilterDates(queryConfig, explore, 'Asia/Tokyo'),
        ).toBe(queryConfig);
    });

    it('anchors timestamp filters inside aggregation custom metrics', () => {
        const { customMetrics } = anchorStructuredFilterDates(
            {
                filters: null,
                customMetrics: [
                    {
                        kind: 'aggregation',
                        name: 'jan_count',
                        label: 'January count',
                        description: '',
                        type: MetricType.COUNT,
                        baseDimensionName: 'dim1',
                        table: 'a',
                        filters: [
                            {
                                table: 'a',
                                filter: rangeRule(
                                    'a_created_at',
                                    DimensionType.TIMESTAMP,
                                ),
                            },
                        ],
                    },
                ],
            },
            explore,
            'Asia/Tokyo',
        );
        const [customMetric] = customMetrics ?? [];
        expect(
            customMetric?.kind === 'aggregation' &&
                customMetric.filters?.[0]?.filter,
        ).toMatchObject({ values: tokyoJanuary });
    });
});
