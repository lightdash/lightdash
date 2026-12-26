import { CartesianSeriesType, type Series } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    getFreeTrendLineOptions,
    getTrendLineOptions,
} from './trendLineOptions';

const getSeries = (field: string, pivot?: string): Series => ({
    type: CartesianSeriesType.LINE,
    encode: {
        xRef: { field: 'month' },
        yRef: {
            field,
            ...(pivot && { pivotValues: [{ field: 'plan', value: pivot }] }),
        },
    },
});
const getFree = (series: Series[], taken: string[]) => {
    const options = getTrendLineOptions(series, {});
    const lines = taken.map((label) => ({
        uuid: label,
        fieldRef: options.find((option) => option.label === label)!.fieldRef,
    }));
    return getFreeTrendLineOptions(options, lines).map(({ label }) => label);
};

describe('getFreeTrendLineOptions', () => {
    it('leaves out series that have a trend line', () => {
        const series = [getSeries('a'), getSeries('b')];
        expect(getFree(series, [])).toEqual(['a', 'b']);
        expect(getFree(series, ['a'])).toEqual(['b']);
        expect(getFree(series, ['a', 'b'])).toEqual([]);
    });

    it('counts "Every series" as each of them', () => {
        const series = [getSeries('a', 'Free'), getSeries('a', 'Gold')];
        expect(getFree(series, [])).toEqual(['Free', 'Gold', 'Every series']);
        expect(getFree(series, ['Every series'])).toEqual([]);
        expect(getFree(series, ['Free'])).toEqual(['Gold']);
    });
});
