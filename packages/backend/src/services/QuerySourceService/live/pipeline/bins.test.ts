import {
    BinType,
    CustomDimensionType,
    GroupValueMatchType,
    type CustomBinDimension,
} from '@lightdash/common';
import { toLiveBinSql } from './bins';
import { getLiveStoredTypes, toLiveSqlColumnRef, withLiveSql } from './sql';

const base = {
    id: 'bin',
    name: 'Bin',
    table: 'events',
    type: CustomDimensionType.BIN as const,
    dimensionId: 'events_revenue',
};

/** The bin DuckDB puts one value in: its label and its order. */
const toLiveBin = async (bin: CustomBinDimension, value: unknown) => {
    const table = { rows: [{ value }], columns: {} };
    const { label, order } = toLiveBinSql(bin, {
        sql: toLiveSqlColumnRef('value'),
        type: getLiveStoredTypes(table).value,
    });
    const { rows } = await withLiveSql({ t: table }, (session) =>
        session.run(`SELECT ${label} AS label, ${order} AS "order" FROM t`),
    );
    return rows[0];
};

describe('toLiveBinSql', async () => {
    it('labels a bin by width as the warehouse does', async () => {
        const bin: CustomBinDimension = {
            ...base,
            binType: BinType.FIXED_WIDTH,
            binWidth: 10,
        };
        expect(await toLiveBin(bin, 0)).toEqual({ label: '0 - 9', order: 0 });
        expect(await toLiveBin(bin, 25)).toEqual({
            label: '20 - 29',
            order: 20,
        });
        expect(await toLiveBin(bin, '-3')).toEqual({
            label: '-10 - -1',
            order: -10,
        });
        expect(await toLiveBin(bin, null)).toEqual({
            label: null,
            order: null,
        });
    });

    it('labels custom ranges, with the open last range taking what is left', async () => {
        const bin: CustomBinDimension = {
            ...base,
            binType: BinType.CUSTOM_RANGE,
            customRange: [
                { from: undefined, to: 10 },
                { from: 10, to: 100 },
                { from: 100, to: undefined },
            ],
        };
        expect(await toLiveBin(bin, 3)).toEqual({ label: '<10', order: 0 });
        expect(await toLiveBin(bin, 10)).toEqual({ label: '10-100', order: 1 });
        expect(await toLiveBin(bin, 250)).toEqual({ label: '≥100', order: 2 });
        // After every range, as the warehouse's order column puts it
        expect(await toLiveBin(bin, null)).toEqual({ label: null, order: 3 });
    });

    it('groups values by the first matching group, the rest as Other', async () => {
        const bin: CustomBinDimension = {
            ...base,
            binType: BinType.CUSTOM_GROUP,
            customGroups: [
                { name: 'Empty', values: [] },
                {
                    name: 'Paid',
                    values: [
                        {
                            matchType: GroupValueMatchType.STARTS_WITH,
                            value: 'Paid',
                        },
                        { matchType: GroupValueMatchType.EXACT, value: 'Ads' },
                    ],
                },
                {
                    name: 'Social',
                    values: [
                        {
                            matchType: GroupValueMatchType.INCLUDES,
                            value: 'social',
                        },
                    ],
                },
            ],
        };
        expect(await toLiveBin(bin, 'Paid Search')).toEqual({
            label: 'Paid',
            order: 0,
        });
        expect(await toLiveBin(bin, 'Ads')).toEqual({
            label: 'Paid',
            order: 0,
        });
        expect(await toLiveBin(bin, 'Organic social')).toEqual({
            label: 'Social',
            order: 1,
        });
        // Matching is case-sensitive, like the warehouse's LIKE
        expect(await toLiveBin(bin, 'Organic Social')).toEqual({
            label: 'Other',
            order: 2,
        });
        expect(await toLiveBin(bin, null)).toEqual({
            label: null,
            order: null,
        });
    });
});
