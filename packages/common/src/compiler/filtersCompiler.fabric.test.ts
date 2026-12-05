import { SupportedDbtAdapter } from '../types/dbt';
import { DimensionType } from '../types/field';
import { FilterOperator, UnitOfTime } from '../types/filter';
import {
    castDateLiteral,
    renderBooleanFilterSql,
    renderFilterRuleSql,
} from './filtersCompiler';

const { FABRIC, POSTGRES } = SupportedDbtAdapter;
const escapeString = (value: string) => value.replaceAll("'", "''");

const render = (
    type: DimensionType,
    operator: FilterOperator,
    values: unknown[],
    settings?: Record<string, unknown>,
    adapterType: SupportedDbtAdapter = FABRIC,
) =>
    renderFilterRuleSql(
        {
            id: 'rule',
            target: { fieldId: 'orders_field' },
            operator,
            values,
            ...(settings ? { settings } : {}),
        },
        type,
        '"orders".field',
        "'",
        escapeString,
        null,
        adapterType,
    );

describe('Fabric filters', () => {
    beforeAll(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2020-04-04T06:12:30.000Z'));
    });
    afterAll(() => {
        vi.useRealTimers();
    });

    test('date literals are cast to datetime2', () => {
        expect(castDateLiteral('2020-04-04', FABRIC)).toBe(
            "CAST('2020-04-04' AS datetime2(6))",
        );
    });

    test('boolean filters compare BIT columns against 1 and 0', () => {
        const rule = (value: boolean) => ({
            id: 'rule',
            target: { fieldId: 'orders_is_completed' },
            operator: FilterOperator.EQUALS,
            values: [value],
        });
        expect(renderBooleanFilterSql('"o".done', rule(true), FABRIC)).toBe(
            '("o".done) = 1',
        );
        expect(renderBooleanFilterSql('"o".done', rule(false), FABRIC)).toBe(
            '("o".done) = 0',
        );
        expect(renderBooleanFilterSql('"o".done', rule(true), POSTGRES)).toBe(
            '("o".done) = true',
        );
    });

    test('timestamp literals carry no offset and cast to datetime2', () => {
        const sql = render(
            DimensionType.TIMESTAMP,
            FilterOperator.IN_THE_PAST,
            [1],
            { unitOfTime: UnitOfTime.hours, completed: false },
        );
        expect(sql).toContain("CAST('2020-04-04 05:12:30' AS datetime2(6))");
        expect(sql).not.toMatch(/\+00:00|::/);
    });

    test('period-to-date filters use DATEPART and DATEDIFF', () => {
        const sql = (unitOfTime: UnitOfTime) =>
            render(DimensionType.DATE, FilterOperator.IN_PERIOD_TO_DATE, [], {
                unitOfTime,
            });
        expect(sql(UnitOfTime.years)).toBe(
            '(DATEPART(dayofyear, "orders".field) <= 95)',
        );
        expect(sql(UnitOfTime.months)).toBe(
            '(DATEPART(day, "orders".field) <= 4)',
        );
        expect(sql(UnitOfTime.quarters)).toBe(
            '(DATEDIFF(day, DATETRUNC(quarter, "orders".field), "orders".field) <= 3)',
        );
        expect(sql(UnitOfTime.weeks)).toContain(
            'DATEDIFF(day, DATETRUNC(iso_week, "orders".field), "orders".field)',
        );
    });
});
