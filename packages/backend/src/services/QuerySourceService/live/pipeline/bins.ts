import {
    assertUnreachable,
    BinType,
    GroupValueMatchType,
    UnexpectedServerError,
    type BinRange,
    type CustomBinDimension,
    type GroupValueRule,
} from '@lightdash/common';

/** A row's bin: its label, and where it sorts among the bins. */
export type LiveBin = { label: string | null; order: number | null };

export const toNumber = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

// The open-ended last range is the warehouse's ELSE: it takes what's left
const isInRange = (value: number, { from, to }: BinRange) =>
    to === undefined || ((from === undefined || value >= from) && value < to);

const toRangeLabel = ({ from, to }: BinRange) => {
    if (from === undefined) return `<${to}`;
    if (to === undefined) return `≥${from}`;
    return `${from}-${to}`;
};

const matches = (value: string, { matchType, value: rule }: GroupValueRule) => {
    switch (matchType) {
        case GroupValueMatchType.EXACT:
            return value === rule;
        case GroupValueMatchType.STARTS_WITH:
            return value.startsWith(rule);
        case GroupValueMatchType.ENDS_WITH:
            return value.endsWith(rule);
        case GroupValueMatchType.INCLUDES:
            return value.includes(rule);
        default:
            return assertUnreachable(matchType, 'Unknown group match type');
    }
};

/**
 * The bin of one value of the binned dimension, labelled as the warehouse
 * query labels it (`getFixedWidthBinSelectSql`, `getCustomRangeSelectSql`,
 * `getCustomGroupSelectSql`), so a chart reads the same on a live source.
 */
export const toLiveBin = (bin: CustomBinDimension, value: unknown): LiveBin => {
    if (value === null || value === undefined) {
        // The warehouse sorts a null after every range, in either direction
        return {
            label: null,
            order:
                bin.binType === BinType.CUSTOM_RANGE
                    ? bin.customRange.length
                    : null,
        };
    }
    switch (bin.binType) {
        case BinType.FIXED_WIDTH: {
            const number = toNumber(value);
            if (number === null) return { label: null, order: null };
            const start = Math.floor(number / bin.binWidth) * bin.binWidth;
            const end =
                (Math.floor(number / bin.binWidth) + 1) * bin.binWidth - 1;
            return { label: `${start} - ${end}`, order: start };
        }
        case BinType.CUSTOM_RANGE: {
            const number = toNumber(value);
            const index =
                number === null
                    ? -1
                    : bin.customRange.findIndex((range) =>
                          isInRange(number, range),
                      );
            return index === -1
                ? { label: null, order: bin.customRange.length }
                : {
                      label: toRangeLabel(bin.customRange[index]),
                      order: index,
                  };
        }
        case BinType.CUSTOM_GROUP: {
            const groups = bin.customGroups.filter(
                ({ values }) => values.length > 0,
            );
            const index = groups.findIndex(({ values }) =>
                values.some((rule) => matches(String(value), rule)),
            );
            return index === -1
                ? { label: 'Other', order: groups.length }
                : { label: groups[index].name, order: index };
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
