import {
    DimensionType,
    FilterOperator,
    FilterType,
    isoDateTimeStringSchema,
    isoDateTimeWithOffsetStringSchema,
    isValidTimezone,
    MetricType,
    ParameterError,
} from '@lightdash/common';
import moment from 'moment-timezone';
import { z } from 'zod';

export type FilterInstantRole = 'start' | 'inclusiveEnd';

const isoDateSchema = z.string().date();

export const isIsoDate = (value: string): boolean =>
    isoDateSchema.safeParse(value).success;

// UTC datetimes pass through unchanged; offsets become the same instant in UTC.
export const toUtcInstant = (value: string): string => {
    if (isoDateTimeStringSchema.safeParse(value).success) return value;
    if (!isoDateTimeWithOffsetStringSchema.safeParse(value).success) {
        throw new Error(`Expected an ISO datetime with a zone: ${value}`);
    }
    return new Date(value).toISOString();
};

// Offset forms Intl accepts: +09, +0900, +09:00.
const fixedOffsetPattern = /^[+-]\d{2}(:?\d{2})?$/;

// Checks the zone with moment, which does the math and falls back to UTC for zones it lacks.
const isFixedOffsetZone = (zone: string): boolean => {
    if (fixedOffsetPattern.test(zone) && isValidTimezone(zone)) return true;
    if (moment.tz.zone(zone) === null) {
        throw new ParameterError(
            `Time zone "${zone}" is not supported for date filters`,
        );
    }
    return false;
};

const startOfDayIn = (zone: string) =>
    isFixedOffsetZone(zone)
        ? (date: string) =>
              moment.utc(date, 'YYYY-MM-DD', true).utcOffset(zone, true)
        : (date: string) =>
              moment.tz(date, 'YYYY-MM-DD', true, zone).startOf('day');

// The calendar date of `instant` in `timezone` (UTC when null), as YYYY-MM-DD.
export const toZonedDate = (instant: Date, timezone: string | null): string => {
    const zone = timezone ?? 'UTC';
    const zoned = isFixedOffsetZone(zone)
        ? moment.utc(instant).utcOffset(zone)
        : moment.tz(instant, zone);
    return zoned.format('YYYY-MM-DD');
};

// A bare date is that calendar day in `timezone` (UTC when null): first or last millisecond.
export const toFilterInstant = (
    value: string,
    role: FilterInstantRole,
    timezone: string | null,
): string => {
    if (!isIsoDate(value)) return toUtcInstant(value);
    const startOfDay = startOfDayIn(timezone ?? 'UTC');
    if (role === 'start') return startOfDay(value).toISOString();
    // Next day's start minus 1 ms keeps an hour repeated at midnight.
    const nextDate = moment.utc(value).add(1, 'day').format('YYYY-MM-DD');
    return startOfDay(nextDate).subtract(1, 'millisecond').toISOString();
};

const getFilterInstantRole = (
    operator: FilterOperator,
    valueIndex: number,
): FilterInstantRole =>
    (operator === FilterOperator.LESS_THAN_OR_EQUAL && valueIndex === 0) ||
    (operator === FilterOperator.IN_BETWEEN && valueIndex === 1)
        ? 'inclusiveEnd'
        : 'start';

// Anchors bare dates on timestamp fields to instants; returns `values` itself when unchanged.
export const anchorTimestampFilterValues = <V>(
    rule: {
        fieldType: string;
        fieldFilterType: FilterType;
        operator: FilterOperator;
    },
    values: V[],
    timezone: string | null,
): Array<V | string> => {
    if (
        rule.fieldFilterType !== FilterType.DATE ||
        (rule.fieldType !== DimensionType.TIMESTAMP &&
            rule.fieldType !== MetricType.TIMESTAMP) ||
        !values.some((value) => typeof value === 'string' && isIsoDate(value))
    ) {
        return values;
    }
    return values.map((value, index) =>
        typeof value === 'string' && isIsoDate(value)
            ? toFilterInstant(
                  value,
                  getFilterInstantRole(rule.operator, index),
                  timezone,
              )
            : value,
    );
};
