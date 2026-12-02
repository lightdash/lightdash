import moment from 'moment-timezone';
import { z } from 'zod';
import { ParameterError } from '../types/errors';
import { DimensionType, MetricType } from '../types/field';
import { FilterOperator, FilterType } from '../types/filter';
import {
    isoDateTimeStringSchema,
    isoDateTimeWithOffsetStringSchema,
} from './isoDateTime';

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

const fixedOffsetPattern = /^[+-]\d{2}:\d{2}$/;

// A bare date is that calendar day in `timezone` (UTC when null): first or last millisecond.
export const toFilterInstant = (
    value: string,
    role: FilterInstantRole,
    timezone: string | null,
): string => {
    if (!isIsoDate(value)) return toUtcInstant(value);
    const zone = timezone ?? 'UTC';
    const isFixedOffset = fixedOffsetPattern.test(zone);
    // moment-timezone silently falls back to UTC for zones it lacks.
    if (!isFixedOffset && moment.tz.zone(zone) === null) {
        throw new ParameterError(
            `Time zone "${zone}" is not supported for date filters`,
        );
    }
    const startOfDay = (date: string) =>
        isFixedOffset
            ? moment.utc(date, 'YYYY-MM-DD', true).utcOffset(zone, true)
            : moment.tz(date, 'YYYY-MM-DD', true, zone).startOf('day');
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
