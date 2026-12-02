import { z } from 'zod';
import { DimensionType, MetricType } from '../../../../types/field';
import {
    FilterOperator,
    FilterType,
    UnitOfTime,
    unitOfTimeSupportsToDate,
} from '../../../../types/filter';
import { isoDateTimeStringSchema } from '../../../../utils/isoDateTime';
import { getFieldIdSchema } from '../fieldId';
import {
    datePresenceOperatorDescription,
    filterOperatorList,
} from './filterDescriptionUtils';
import { filterJsonExamplesForOperators } from './filterExamples';

export const TIMESTAMP_DATE_ONLY_FILTER_GUIDANCE =
    'On timestamp fields a date-only value means midnight in the project time zone (UTC when unset); as an inclusive upper bound (lessThanOrEqual, or the second inBetween value) it means 23:59:59 that day. When you report such a result, name the project time zone.';

const dateOrDateTimeSchema = z
    .union([z.string().date(), isoDateTimeStringSchema])
    .describe(
        'ISO date (YYYY-MM-DD) or ISO datetime. Do not use relative phrases like "last 2 weeks" here.',
    )
    .meta({ id: 'DateFilterValue' });

const commonDateFilterRuleSchema = z.object({
    fieldId: getFieldIdSchema({ additionalDescription: null }),
    fieldType: z.union([
        z.literal(DimensionType.DATE),
        z.literal(DimensionType.TIMESTAMP),
        z.literal(MetricType.DATE),
        z.literal(MetricType.TIMESTAMP),
    ]),
    fieldFilterType: z.literal(FilterType.DATE),
});

// Strict variants prevent Zod from silently stripping invalid AI keys like values/settings.
const dateFilterSchema = z.union([
    commonDateFilterRuleSchema
        .extend({
            operator: z
                .union([
                    z.literal(FilterOperator.NULL),
                    z.literal(FilterOperator.NOT_NULL),
                ])
                .describe(datePresenceOperatorDescription),
        })
        .strict()
        .describe(
            `Use for date/timestamp fields when checking if a value is missing or present. Do not include values. ${filterJsonExamplesForOperators(
                {
                    fieldId: 'orders_order_date',
                    fieldType: DimensionType.DATE,
                    fieldFilterType: FilterType.DATE,
                    operators: [FilterOperator.NULL, FilterOperator.NOT_NULL],
                },
            )}`,
        ),
    commonDateFilterRuleSchema
        .extend({
            operator: z
                .union([
                    z.literal(FilterOperator.EQUALS),
                    z.literal(FilterOperator.NOT_EQUALS),
                ])
                .describe(
                    `Use ${filterOperatorList(FilterOperator.EQUALS, FilterOperator.NOT_EQUALS)} for explicit dates or datetimes.`,
                ),
            values: z
                .array(dateOrDateTimeSchema)
                .describe('One or more explicit ISO dates/datetimes.'),
        })
        .strict()
        .describe(
            `Use for specific dates like 2024-01-01. For relative periods like "last 2 weeks", use ${FilterOperator.IN_THE_PAST}. ${filterJsonExamplesForOperators(
                {
                    fieldId: 'orders_order_date',
                    fieldType: DimensionType.DATE,
                    fieldFilterType: FilterType.DATE,
                    operators: [
                        FilterOperator.EQUALS,
                        FilterOperator.NOT_EQUALS,
                    ],
                },
            )}`,
        ),
    commonDateFilterRuleSchema
        .extend({
            operator: z
                .union([
                    z.literal(FilterOperator.IN_THE_PAST),
                    z.literal(FilterOperator.NOT_IN_THE_PAST),
                    z.literal(FilterOperator.IN_THE_NEXT),
                    // NOTE: NOT_IN_THE_NEXT is not supported...
                ])
                .describe(
                    `Use ${FilterOperator.IN_THE_PAST} for last/past N periods, ${FilterOperator.IN_THE_NEXT} for next N periods, ${FilterOperator.NOT_IN_THE_PAST} to exclude recent periods.`,
                ),
            values: z
                .array(z.coerce.number().int().positive())
                .length(1)
                .describe('Exactly one positive number of periods, e.g. [2].'),
            settings: z
                .object({
                    completed: z
                        .boolean()
                        .describe(
                            'false for rolling periods including the current partial period; true for completed periods only.',
                        ),
                    unitOfTime: z
                        .union([
                            z.literal(UnitOfTime.days),
                            z.literal(UnitOfTime.weeks),
                            z.literal(UnitOfTime.months),
                            z.literal(UnitOfTime.quarters),
                            z.literal(UnitOfTime.years),
                        ])
                        .describe('Period unit for the relative date filter.'),
                })
                .strict()
                .describe('Relative period settings.'),
        })
        .strict()
        .describe(
            `Use for relative date requests such as "last 2 weeks" or "next 3 months". ${filterJsonExamplesForOperators(
                {
                    fieldId: 'orders_order_date',
                    fieldType: DimensionType.DATE,
                    fieldFilterType: FilterType.DATE,
                    operators: [
                        FilterOperator.IN_THE_PAST,
                        FilterOperator.NOT_IN_THE_PAST,
                        FilterOperator.IN_THE_NEXT,
                    ],
                },
            )}`,
        ),
    commonDateFilterRuleSchema
        .extend({
            operator: z
                .union([
                    z.literal(FilterOperator.IN_THE_CURRENT),
                    z.literal(FilterOperator.NOT_IN_THE_CURRENT),
                ])
                .describe(
                    'Use for this/current period or to exclude this/current period.',
                ),
            values: z
                .array(z.literal(1))
                .length(1)
                .describe('Always [1] for current-period filters.'),
            settings: z
                .object({
                    completed: z
                        .literal(false)
                        .describe('Always false for current-period filters.'),
                    unitOfTime: z
                        .union([
                            z.literal(UnitOfTime.days),
                            z.literal(UnitOfTime.weeks),
                            z.literal(UnitOfTime.months),
                            z.literal(UnitOfTime.quarters),
                            z.literal(UnitOfTime.years),
                        ])
                        .describe(
                            'Current period unit, e.g. weeks for this week.',
                        ),
                    toDate: z
                        .literal(true)
                        .optional()
                        .describe(
                            'Set true to end the period at the end of today instead of the end of the period, for requests like "month to date", "quarter to date", or "this year so far". Only valid with weeks, months, quarters, or years; omit otherwise.',
                        ),
                    excludeToday: z
                        .literal(true)
                        .optional()
                        .describe(
                            'With toDate, end the period at the end of yesterday so today\'s partial data is excluded, for requests like "month to date excluding today" or "compare completed days only". Requires toDate; omit otherwise.',
                        ),
                })
                .strict()
                .refine(
                    (settings) =>
                        settings.excludeToday === undefined ||
                        settings.toDate === true,
                    'excludeToday requires toDate',
                )
                .refine(
                    (settings) =>
                        settings.toDate === undefined ||
                        unitOfTimeSupportsToDate(settings.unitOfTime),
                    'toDate is only valid with weeks, months, quarters, or years',
                )
                .describe('Current-period settings.'),
        })
        .strict()
        .describe(
            `Use for current date requests such as "today", "this week", "this month", or "this year". Add settings.toDate for "month to date" style requests. ${filterJsonExamplesForOperators(
                {
                    fieldId: 'orders_order_date',
                    fieldType: DimensionType.DATE,
                    fieldFilterType: FilterType.DATE,
                    operators: [
                        FilterOperator.IN_THE_CURRENT,
                        FilterOperator.NOT_IN_THE_CURRENT,
                    ],
                },
            )}`,
        ),
    commonDateFilterRuleSchema
        .extend({
            operator: z
                .union([
                    z.literal(FilterOperator.LESS_THAN),
                    z.literal(FilterOperator.LESS_THAN_OR_EQUAL),
                    z.literal(FilterOperator.GREATER_THAN),
                    z.literal(FilterOperator.GREATER_THAN_OR_EQUAL),
                ])
                .describe(
                    'Use for before/after comparisons against one explicit date or datetime.',
                ),
            values: z
                .array(dateOrDateTimeSchema)
                .length(1)
                .describe('Exactly one explicit ISO date/datetime threshold.'),
        })
        .strict()
        .describe(
            `Use for date/timestamp fields before, on-or-before, after, or on-or-after a specific date. ${filterJsonExamplesForOperators(
                {
                    fieldId: 'orders_order_date',
                    fieldType: DimensionType.DATE,
                    fieldFilterType: FilterType.DATE,
                    operators: [
                        FilterOperator.LESS_THAN,
                        FilterOperator.LESS_THAN_OR_EQUAL,
                        FilterOperator.GREATER_THAN,
                        FilterOperator.GREATER_THAN_OR_EQUAL,
                    ],
                },
            )}`,
        ),
    commonDateFilterRuleSchema
        .extend({
            operator: z
                .literal(FilterOperator.IN_BETWEEN)
                .describe(
                    'Use for explicit date ranges between two dates/datetimes.',
                ),
            values: z
                .array(dateOrDateTimeSchema)
                .length(2)
                .describe(
                    'Exactly two explicit ISO dates/datetimes: [start, end].',
                ),
        })
        .strict()
        .describe(
            `Use for explicit date ranges such as from 2024-01-01 to 2024-01-31. ${filterJsonExamplesForOperators(
                {
                    fieldId: 'orders_order_date',
                    fieldType: DimensionType.DATE,
                    fieldFilterType: FilterType.DATE,
                    operators: [FilterOperator.IN_BETWEEN],
                },
            )}`,
        ),
]);

export default dateFilterSchema.meta({ id: 'DateFilterRule' });
