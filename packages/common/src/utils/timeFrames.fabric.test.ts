import { SupportedDbtAdapter } from '../types/dbt';
import { DimensionType } from '../types/field';
import { TimeFrames } from '../types/timeFrames';
import {
    getSqlForDatePart,
    getSqlForDatePartName,
    getSqlForTruncatedDate,
    WeekDay,
} from './timeFrames';

const { FABRIC } = SupportedDbtAdapter;
const col = '"orders".created';

describe('Fabric time frames', () => {
    describe('getSqlForTruncatedDate', () => {
        test.each([
            [TimeFrames.DAY, `DATETRUNC(day, ${col})`],
            [TimeFrames.MONTH, `DATETRUNC(month, ${col})`],
            [TimeFrames.QUARTER, `DATETRUNC(quarter, ${col})`],
            [TimeFrames.YEAR, `DATETRUNC(year, ${col})`],
        ])('%s truncates with DATETRUNC', (timeFrame, expected) => {
            expect(
                getSqlForTruncatedDate(
                    FABRIC,
                    timeFrame,
                    col,
                    DimensionType.DATE,
                ),
            ).toBe(expected);
        });

        test('sub-day grains cast to datetime2 so DATE inputs are accepted', () => {
            expect(
                getSqlForTruncatedDate(
                    FABRIC,
                    TimeFrames.HOUR,
                    col,
                    DimensionType.TIMESTAMP,
                ),
            ).toBe(`DATETRUNC(hour, CAST(${col} AS datetime2(6)))`);
        });

        test('weeks start on Monday regardless of DATEFIRST', () => {
            expect(
                getSqlForTruncatedDate(
                    FABRIC,
                    TimeFrames.WEEK,
                    col,
                    DimensionType.DATE,
                ),
            ).toBe(`DATETRUNC(iso_week, ${col})`);
            expect(
                getSqlForTruncatedDate(
                    FABRIC,
                    TimeFrames.WEEK,
                    col,
                    DimensionType.DATE,
                    WeekDay.MONDAY,
                ),
            ).toBe(`DATETRUNC(iso_week, ${col})`);
        });

        test('a custom start of week shifts around the ISO week', () => {
            expect(
                getSqlForTruncatedDate(
                    FABRIC,
                    TimeFrames.WEEK,
                    col,
                    DimensionType.DATE,
                    WeekDay.SUNDAY,
                ),
            ).toBe(
                `DATEADD(day, 6, DATETRUNC(iso_week, DATEADD(day, -6, ${col})))`,
            );
        });

        test('a non-UTC timezone truncates in that zone and returns to UTC', () => {
            expect(
                getSqlForTruncatedDate(
                    FABRIC,
                    TimeFrames.DAY,
                    col,
                    DimensionType.TIMESTAMP,
                    null,
                    'America/New_York',
                ),
            ).toBe(
                `CAST((DATETRUNC(day, CAST((${col}) AT TIME ZONE 'UTC' AT TIME ZONE 'Eastern Standard Time' AS datetime2(6)))) AT TIME ZONE 'Eastern Standard Time' AT TIME ZONE 'UTC' AS datetime2(6))`,
            );
        });

        test('a data timezone is read explicitly', () => {
            expect(
                getSqlForTruncatedDate(
                    FABRIC,
                    TimeFrames.DAY,
                    col,
                    DimensionType.TIMESTAMP,
                    null,
                    'Europe/London',
                    'Asia/Kolkata',
                    undefined,
                    true,
                ),
            ).toBe(
                `CAST(DATETRUNC(day, CAST((${col}) AT TIME ZONE 'India Standard Time' AT TIME ZONE 'GMT Standard Time' AS datetime2(6))) AS DATE)`,
            );
        });

        test('a zone with no Windows equivalent is rejected', () => {
            expect(() =>
                getSqlForTruncatedDate(
                    FABRIC,
                    TimeFrames.DAY,
                    col,
                    DimensionType.TIMESTAMP,
                    null,
                    'Antarctica/Troll',
                ),
            ).toThrow('has no Windows time zone equivalent');
        });

        test('UTC needs no conversion', () => {
            expect(
                getSqlForTruncatedDate(
                    FABRIC,
                    TimeFrames.DAY,
                    col,
                    DimensionType.TIMESTAMP,
                    null,
                    'UTC',
                ),
            ).toBe(`DATETRUNC(day, ${col})`);
        });
    });

    describe('getSqlForDatePart', () => {
        test.each([
            [TimeFrames.DAY_OF_MONTH_NUM, `DATEPART(day, ${col})`],
            [TimeFrames.DAY_OF_YEAR_NUM, `DATEPART(dayofyear, ${col})`],
            [TimeFrames.WEEK_NUM, `DATEPART(iso_week, ${col})`],
            [TimeFrames.MONTH_NUM, `DATEPART(month, ${col})`],
            [TimeFrames.QUARTER_NUM, `DATEPART(quarter, ${col})`],
            [TimeFrames.YEAR_NUM, `DATEPART(year, ${col})`],
            [TimeFrames.HOUR_OF_DAY_NUM, `DATEPART(hour, ${col})`],
            [TimeFrames.MINUTE_OF_HOUR_NUM, `DATEPART(minute, ${col})`],
        ])('%s uses DATEPART', (timeFrame, expected) => {
            expect(
                getSqlForDatePart(FABRIC, timeFrame, col, DimensionType.DATE),
            ).toBe(expected);
        });

        test('day of week index matches Postgres DOW without a start of week', () => {
            expect(
                getSqlForDatePart(
                    FABRIC,
                    TimeFrames.DAY_OF_WEEK_INDEX,
                    col,
                    DimensionType.DATE,
                ),
            ).toBe(
                `(DATEDIFF(day, DATETRUNC(iso_week, ${col}), ${col}) + 1) % 7`,
            );
        });

        test('day of week index counts from the configured start of week', () => {
            expect(
                getSqlForDatePart(
                    FABRIC,
                    TimeFrames.DAY_OF_WEEK_INDEX,
                    col,
                    DimensionType.DATE,
                    WeekDay.SUNDAY,
                ),
            ).toBe(
                `((DATEDIFF(day, DATETRUNC(iso_week, ${col}), ${col}) - 6 + 7) % 7) + 1`,
            );
        });
    });

    describe('getSqlForDatePartName', () => {
        test.each([
            [TimeFrames.DAY_OF_WEEK_NAME, `DATENAME(weekday, ${col})`],
            [TimeFrames.MONTH_NAME, `DATENAME(month, ${col})`],
            [TimeFrames.QUARTER_NAME, `CONCAT('Q', DATEPART(quarter, ${col}))`],
        ])('%s', (timeFrame, expected) => {
            expect(
                getSqlForDatePartName(
                    FABRIC,
                    timeFrame,
                    col,
                    DimensionType.DATE,
                ),
            ).toBe(expected);
        });
    });
});
