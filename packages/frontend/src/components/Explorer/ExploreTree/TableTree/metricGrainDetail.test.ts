import { LevelOfDetailType, SemiAdditivePosition } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { getMetricGrainDetail } from './metricGrainDetail';

const dim = (fieldId: string) => ({ fieldId, sql: fieldId });

describe('getMetricGrainDetail', () => {
    it('returns null for a regular metric', () => {
        expect(getMetricGrainDetail({}, undefined)).toBeNull();
    });

    it('describes a semi-additive metric', () => {
        const detail = getMetricGrainDetail(
            {
                compiledSemiAdditive: {
                    timeDimension: dim('balances_balance_date'),
                    position: SemiAdditivePosition.LAST,
                    groupBy: [],
                },
            },
            undefined,
        );
        expect(detail?.badge).toBe('Point in time');
        expect(detail?.summary).toBe(
            "Uses only the latest Balances balance date within each row of your results. Earlier dates are left out, so it doesn't add up over time.",
        );
        expect(detail?.rows.map((row) => row.label)).toEqual([
            'Keeps',
            'Dated by',
            'For each',
        ]);
    });

    it('describes a semi-additive metric per entity', () => {
        const detail = getMetricGrainDetail(
            {
                compiledSemiAdditive: {
                    timeDimension: dim('balances_balance_date'),
                    position: SemiAdditivePosition.FIRST,
                    groupBy: [dim('balances_account'), dim('balances_user')],
                },
            },
            undefined,
        );
        expect(detail?.summary).toBe(
            "Uses only the earliest Balances balance date of each Balances account and Balances user, within each row of your results. Later dates are left out, so it doesn't add up over time.",
        );
    });

    it('describes each level of detail type', () => {
        const describeLod = (type: LevelOfDetailType, fieldIds: string[]) =>
            getMetricGrainDetail(
                {
                    compiledLevelOfDetail: {
                        type,
                        dimensions: fieldIds.map(dim),
                        aggregate: 'average',
                    },
                },
                undefined,
            );
        expect(describeLod(LevelOfDetailType.FIXED, [])?.summary).toBe(
            'Calculated across all rows. Every row of your results shows the same overall value, whatever you group by.',
        );
        expect(describeLod(LevelOfDetailType.FIXED, ['region'])?.summary).toBe(
            'Always calculated per Region, whatever else you group by. If your results are less detailed, the values are averaged.',
        );
        expect(
            describeLod(LevelOfDetailType.INCLUDE, ['customer'])?.summary,
        ).toBe(
            'Calculated per Customer first, then averaged for each row of your results.',
        );
        expect(
            describeLod(LevelOfDetailType.EXCLUDE, ['category'])?.summary,
        ).toBe(
            'Ignores Category when you group by it. Each row shows the value across every Category.',
        );
    });
});
