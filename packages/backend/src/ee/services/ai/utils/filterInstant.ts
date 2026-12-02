import {
    DimensionType,
    FilterOperator,
    FilterType,
    isoDateTimeStringSchema,
    isoDateTimeWithOffsetStringSchema,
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

type FilterZone =
    | { kind: 'offset'; minutes: number }
    | { kind: 'named'; name: string };

const offsetZonePattern = /^([+-])(\d{2}):(\d{2})$/;

// Intl validates and canonicalizes (+09 → +09:00); moment computes named zones and falls back to UTC for ones it lacks.
const unsupportedZone = (timezone: string | null) =>
    new ParameterError(
        `Time zone "${timezone}" is not supported for date filters`,
    );

const resolveFilterZone = (timezone: string | null): FilterZone => {
    let zone: string;
    try {
        zone = new Intl.DateTimeFormat('en-US', {
            timeZone: timezone ?? 'UTC',
        }).resolvedOptions().timeZone;
    } catch {
        throw unsupportedZone(timezone);
    }
    const offset = offsetZonePattern.exec(zone);
    if (offset) {
        const [, sign, hours, minutes] = offset;
        const total = Number(hours) * 60 + Number(minutes);
        return { kind: 'offset', minutes: sign === '-' ? -total : total };
    }
    if (moment.tz.zone(zone) === null) throw unsupportedZone(timezone);
    return { kind: 'named', name: zone };
};

// `day` is the calendar day as UTC midnight; no string round trip, so 9999-12-31 has a next day.
const startOfDayIn = (zone: FilterZone) => (day: moment.Moment) =>
    zone.kind === 'offset'
        ? day.clone().subtract(zone.minutes, 'minutes')
        : moment
              .tz([day.year(), day.month(), day.date()], zone.name)
              .startOf('day');

// The calendar date of `instant` in `timezone` (UTC when null).
export const toZonedDate = (instant: Date, timezone: string | null): string => {
    const zone = resolveFilterZone(timezone);
    const zoned =
        zone.kind === 'offset'
            ? moment.utc(instant).add(zone.minutes, 'minutes')
            : moment.tz(instant, zone.name);
    return zoned.format('YYYY-MM-DD');
};

// A bare date is that calendar day in `timezone` (UTC when null): first or last millisecond.
export const toFilterInstant = (
    value: string,
    role: FilterInstantRole,
    timezone: string | null,
): string => {
    if (!isIsoDate(value)) return toUtcInstant(value);
    const startOfDay = startOfDayIn(resolveFilterZone(timezone));
    const day = moment.utc(value, 'YYYY-MM-DD', true);
    const instant =
        role === 'start'
            ? startOfDay(day)
            : // Next day's start minus 1 ms keeps an hour repeated at midnight.
              startOfDay(day.clone().add(1, 'day')).subtract(1, 'millisecond');
    const year = instant.clone().utc().year();
    if (year < 1 || year > 9999) {
        throw new ParameterError(
            `Date ${value} falls outside years 0001-9999 in time zone "${timezone ?? 'UTC'}"`,
        );
    }
    return instant.toISOString();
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
