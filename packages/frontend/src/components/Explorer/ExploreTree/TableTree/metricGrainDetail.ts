import {
    assertUnreachable,
    friendlyName,
    getDimensions,
    getItemId,
    LevelOfDetailType,
    SemiAdditivePosition,
    type CompiledDimension,
    type CompiledMetric,
    type Explore,
    type LevelOfDetailAggregate,
} from '@lightdash/common';

export type MetricGrainField = {
    label: string;
    dimension: CompiledDimension | null;
};

export type MetricGrainRow = {
    label: string;
    value: string | null;
    fields: MetricGrainField[];
};

export type MetricGrainDetail = {
    badge: string;
    summary: string;
    rows: MetricGrainRow[];
};

const AGGREGATE_LABELS: Record<LevelOfDetailAggregate, string> = {
    sum: 'Total',
    average: 'Average',
    min: 'Lowest value',
    max: 'Highest value',
    count: 'Count',
    median: 'Median',
};

const AGGREGATE_PHRASES: Record<LevelOfDetailAggregate, string> = {
    sum: 'added up',
    average: 'averaged',
    min: 'reduced to the lowest value',
    max: 'reduced to the highest value',
    count: 'counted',
    median: 'reduced to the median',
};

const joinLabels = (fields: MetricGrainField[]): string => {
    const labels = fields.map((field) => field.label);
    if (labels.length <= 1) return labels.join('');
    return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
};

type FieldResolver = (fieldId: string) => MetricGrainField;

const getSemiAdditiveDetail = (
    semiAdditive: NonNullable<CompiledMetric['compiledSemiAdditive']>,
    resolve: FieldResolver,
): MetricGrainDetail => {
    const isLast = semiAdditive.position === SemiAdditivePosition.LAST;
    const timeField = resolve(semiAdditive.timeDimension.fieldId);
    const groupFields = semiAdditive.groupBy.map((dim) => resolve(dim.fieldId));
    const edge = isLast ? 'latest' : 'earliest';
    const dropped = isLast ? 'Earlier' : 'Later';
    const summary =
        groupFields.length > 0
            ? `Uses only the ${edge} ${timeField.label} of each ${joinLabels(groupFields)}, within each row of your results. ${dropped} dates are left out, so it doesn't add up over time.`
            : `Uses only the ${edge} ${timeField.label} within each row of your results. ${dropped} dates are left out, so it doesn't add up over time.`;
    return {
        badge: 'Point in time',
        summary,
        rows: [
            {
                label: 'Keeps',
                value: isLast ? 'Latest value' : 'Earliest value',
                fields: [],
            },
            { label: 'Dated by', value: null, fields: [timeField] },
            groupFields.length > 0
                ? { label: 'For each', value: null, fields: groupFields }
                : {
                      label: 'For each',
                      value: 'Row of your results',
                      fields: [],
                  },
        ],
    };
};

const getLevelOfDetailDetail = (
    levelOfDetail: NonNullable<CompiledMetric['compiledLevelOfDetail']>,
    resolve: FieldResolver,
): MetricGrainDetail => {
    const fields = levelOfDetail.dimensions.map((dim) => resolve(dim.fieldId));
    const names = joinLabels(fields);
    const rollUpRow: MetricGrainRow = {
        label: 'Combined as',
        value: AGGREGATE_LABELS[levelOfDetail.aggregate],
        fields: [],
    };
    switch (levelOfDetail.type) {
        case LevelOfDetailType.FIXED:
            if (fields.length === 0) {
                return {
                    badge: 'Fixed level',
                    summary:
                        'Calculated across all rows. Every row of your results shows the same overall value, whatever you group by.',
                    rows: [
                        {
                            label: 'Calculated per',
                            value: 'All rows',
                            fields: [],
                        },
                    ],
                };
            }
            return {
                badge: 'Fixed level',
                summary: `Always calculated per ${names}, whatever else you group by. If your results are less detailed, the values are ${AGGREGATE_PHRASES[levelOfDetail.aggregate]}.`,
                rows: [
                    { label: 'Calculated per', value: null, fields },
                    rollUpRow,
                ],
            };
        case LevelOfDetailType.INCLUDE:
            return {
                badge: 'Finer level',
                summary: `Calculated per ${names} first, then ${AGGREGATE_PHRASES[levelOfDetail.aggregate]} for each row of your results.`,
                rows: [
                    { label: 'Calculated per', value: null, fields },
                    rollUpRow,
                ],
            };
        case LevelOfDetailType.EXCLUDE:
            return {
                badge: 'Ignores grouping',
                summary: `Ignores ${names} when you group by it. Each row shows the value across every ${names}.`,
                rows: [{ label: 'Ignores', value: null, fields }],
            };
        default:
            return assertUnreachable(
                levelOfDetail.type,
                'Unknown level of detail type',
            );
    }
};

// Describes a semi-additive or level of detail metric in plain language.
export const getMetricGrainDetail = (
    metric: Pick<
        CompiledMetric,
        'compiledSemiAdditive' | 'compiledLevelOfDetail'
    >,
    explore: Explore | undefined,
): MetricGrainDetail | null => {
    const { compiledSemiAdditive, compiledLevelOfDetail } = metric;
    if (!compiledSemiAdditive && !compiledLevelOfDetail) return null;

    const dimensions = explore ? getDimensions(explore) : [];
    const resolve: FieldResolver = (fieldId) => {
        const dimension =
            dimensions.find((dim) => getItemId(dim) === fieldId) ?? null;
        return {
            label: dimension ? dimension.label : friendlyName(fieldId),
            dimension,
        };
    };

    if (compiledSemiAdditive) {
        return getSemiAdditiveDetail(compiledSemiAdditive, resolve);
    }
    if (compiledLevelOfDetail) {
        return getLevelOfDetailDetail(compiledLevelOfDetail, resolve);
    }
    return null;
};
