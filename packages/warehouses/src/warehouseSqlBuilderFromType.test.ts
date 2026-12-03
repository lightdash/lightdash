import {
    getCustomGroupSelectSql,
    GroupValueMatchType,
    SupportedDbtAdapter,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from './warehouseSqlBuilderFromType';

describe('custom group values', () => {
    it.each([
        [SupportedDbtAdapter.POSTGRES, `'\\'' x'`],
        [SupportedDbtAdapter.DUCKDB, `'\\'' x'`],
        [SupportedDbtAdapter.REDSHIFT, `'\\\\\\' x'`],
        [SupportedDbtAdapter.CLICKHOUSE, `'\\\\\\' x'`],
    ])('stay inside their literal on %s', (adapterType, literal) => {
        const sql = getCustomGroupSelectSql({
            binGroups: [
                {
                    name: 'group',
                    values: [
                        {
                            value: `\\' x`,
                            matchType: GroupValueMatchType.EXACT,
                        },
                    ],
                },
            ],
            baseDimensionSql: 'd',
            warehouseSqlBuilder: warehouseSqlBuilderFromType(adapterType),
        });

        expect(sql).toContain(`WHEN d = ${literal} THEN 'group'`);
    });
});
