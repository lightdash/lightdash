import {
    CartesianSeriesType,
    getFormattedValue,
    getItemLabelWithoutTableName,
    hashFieldReference,
    type ItemsMap,
    type PivotReference,
    type Series,
    type TrendLine,
} from '@lightdash/common';

export type TrendLineOption = {
    value: string;
    label: string;
    fieldRef: PivotReference;
    /** The series the line follows; the first one gives it its color */
    series: Series[];
};

const getStack = (series: Series) =>
    series.type === CartesianSeriesType.BAR || series.areaStyle
        ? series.stack
        : undefined;

/** What a trend line can follow: each series on its own, or the total of each stack. */
export const getTrendLineOptions = (
    allSeries: Series[],
    itemsMap: ItemsMap,
): TrendLineOption[] => {
    const series = allSeries.filter((s) => !s.hidden && !s.isFilteredOut);
    const getFieldLabel = (fieldId: string) => {
        const item = itemsMap[fieldId];
        return item ? getItemLabelWithoutTableName(item) : fieldId;
    };
    const hasManyFields =
        new Set(series.map((s) => s.encode.yRef.field)).size > 1;

    const stacks = new Map<string, Series[]>();
    const byField = new Map<string, Series[]>();
    series.forEach((s) => {
        const stack = getStack(s);
        const group = stack === undefined ? byField : stacks;
        const key = stack ?? s.encode.yRef.field;
        group.set(key, [...(group.get(key) ?? []), s]);
    });

    const stackOptions = [...stacks.values()].map<TrendLineOption>(
        (members) => {
            const { field } = members[0].encode.yRef;
            return {
                value: field,
                label:
                    stacks.size > 1
                        ? `${getFieldLabel(field)} (stack total)`
                        : 'Stack total',
                fieldRef: { field },
                series: members,
            };
        },
    );

    const seriesOptions = [...byField.entries()].flatMap<TrendLineOption>(
        ([field, members]) => {
            const options = members.map<TrendLineOption>((s) => {
                const { yRef } = s.encode;
                const pivotLabel = yRef.pivotValues
                    ?.map((pivot) =>
                        getFormattedValue(pivot.value, pivot.field, itemsMap),
                    )
                    .join(' - ');
                const defaultLabel = !pivotLabel
                    ? getFieldLabel(field)
                    : hasManyFields
                      ? `[${pivotLabel}] ${getFieldLabel(field)}`
                      : pivotLabel;
                return {
                    value: hashFieldReference(yRef),
                    label: s.name || defaultLabel,
                    fieldRef: yRef,
                    series: [s],
                };
            });
            return members.length > 1
                ? [
                      ...options,
                      {
                          value: field,
                          label: hasManyFields
                              ? `Every series of ${getFieldLabel(field)}`
                              : 'Every series',
                          fieldRef: { field },
                          series: members,
                      },
                  ]
                : options;
        },
    );

    return [...stackOptions, ...seriesOptions];
};

/** The option a saved line matches, also after its series was stacked or unstacked. */
export const findTrendLineOption = (
    options: TrendLineOption[],
    { fieldRef }: TrendLine,
): TrendLineOption | undefined => {
    const value = hashFieldReference(fieldRef);
    return (
        options.find((option) => option.value === value) ??
        options.find(
            ({ series }) =>
                series.length > 1 &&
                series.some((s) => hashFieldReference(s.encode.yRef) === value),
        )
    );
};

/** Options free for one line, as a series another line follows would be drawn twice. */
export const getFreeTrendLineOptions = (
    options: TrendLineOption[],
    otherLines: TrendLine[],
): TrendLineOption[] => {
    const taken = new Set(
        otherLines.flatMap(
            (line) => findTrendLineOption(options, line)?.series ?? [],
        ),
    );
    return options.filter(({ series }) => !series.some((s) => taken.has(s)));
};
