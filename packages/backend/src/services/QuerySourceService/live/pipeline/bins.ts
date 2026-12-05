import {
    assertUnreachable,
    BinType,
    GroupValueMatchType,
    UnexpectedServerError,
    type BinRange,
    type CustomBinDimension,
    type GroupValueRule,
} from '@lightdash/common';
import {
    toJsNumberTextSql,
    toJsTextSql,
    toSqlNumber,
    toSqlText,
    type LiveSqlValue,
} from './filter';

/** A row's bin as SQL: its label, and where it sorts among the bins. */
export type LiveBinSql = { label: string; order: string };

// The open-ended last range is the warehouse's ELSE: it takes what's left
const toInRangeSql = (number: string, { from, to }: BinRange) => {
    if (to === undefined) return 'TRUE';
    const below = `${number} < ${toSqlNumber(to)}`;
    return from === undefined
        ? below
        : `${number} >= ${toSqlNumber(from)} AND ${below}`;
};

const toRangeLabel = ({ from, to }: BinRange) => {
    if (from === undefined) return `<${to}`;
    if (to === undefined) return `≥${from}`;
    return `${from}-${to}`;
};

const toMatchSql = (
    text: string,
    { matchType, value: rule }: GroupValueRule,
) => {
    const expected = toSqlText(rule);
    switch (matchType) {
        case GroupValueMatchType.EXACT:
            return `${text} = ${expected}`;
        case GroupValueMatchType.STARTS_WITH:
            return `starts_with(${text}, ${expected})`;
        case GroupValueMatchType.ENDS_WITH:
            return `ends_with(${text}, ${expected})`;
        case GroupValueMatchType.INCLUDES:
            return `contains(${text}, ${expected})`;
        default:
            return assertUnreachable(matchType, 'Unknown group match type');
    }
};

const toCaseSql = (cases: [string, string][], otherwise: string) =>
    cases.length === 0
        ? otherwise
        : `CASE ${cases
              .map(([when, then]) => `WHEN ${when} THEN ${then}`)
              .join(' ')} ELSE ${otherwise} END`;

/**
 * The bin of the binned dimension's value, labelled as the warehouse query
 * labels it (`getFixedWidthBinSelectSql`, `getCustomRangeSelectSql`,
 * `getCustomGroupSelectSql`), so a chart reads the same on a live source.
 */
export const toLiveBinSql = (
    bin: CustomBinDimension,
    value: LiveSqlValue,
): LiveBinSql => {
    const number = `TRY_CAST(${value.sql} AS DOUBLE)`;
    switch (bin.binType) {
        case BinType.FIXED_WIDTH: {
            const width = toSqlNumber(bin.binWidth);
            const start = `(floor(${number} / ${width}) * ${width})`;
            const end = `((floor(${number} / ${width}) + 1) * ${width} - 1)`;
            return {
                label: `${toJsNumberTextSql(start)} || ' - ' || ${toJsNumberTextSql(end)}`,
                order: start,
            };
        }
        case BinType.CUSTOM_RANGE: {
            const ranges = bin.customRange.map((range): [string, BinRange] => [
                toInRangeSql(number, range),
                range,
            ]);
            // A missing value sorts after every range, in either direction
            const missing = `${number} IS NULL`;
            return {
                label: toCaseSql(
                    [
                        [missing, 'NULL'],
                        ...ranges.map(([when, range]): [string, string] => [
                            when,
                            toSqlText(toRangeLabel(range)),
                        ]),
                    ],
                    'NULL',
                ),
                order: toCaseSql(
                    [
                        [missing, String(ranges.length)],
                        ...ranges.map(([when], index): [string, string] => [
                            when,
                            String(index),
                        ]),
                    ],
                    String(ranges.length),
                ),
            };
        }
        case BinType.CUSTOM_GROUP: {
            const text = toJsTextSql(value);
            const groups = bin.customGroups
                .filter(({ values }) => values.length > 0)
                .map(({ name, values }): [string, string] => [
                    `(${values.map((rule) => toMatchSql(text, rule)).join(' OR ')})`,
                    name,
                ]);
            const missing = `${value.sql} IS NULL`;
            return {
                label: toCaseSql(
                    [
                        [missing, 'NULL'],
                        ...groups.map(([when, name]): [string, string] => [
                            when,
                            toSqlText(name),
                        ]),
                    ],
                    toSqlText('Other'),
                ),
                order: toCaseSql(
                    [
                        [missing, 'NULL'],
                        ...groups.map(([when], index): [string, string] => [
                            when,
                            String(index),
                        ]),
                    ],
                    String(groups.length),
                ),
            };
        }
        case BinType.FIXED_NUMBER:
            // Refused by the shared check: it needs the whole table's range
            throw new UnexpectedServerError(
                `${bin.name} bins by a number of buckets, which live sources can't run`,
            );
        default:
            return assertUnreachable(bin, 'Unknown bin type');
    }
};
