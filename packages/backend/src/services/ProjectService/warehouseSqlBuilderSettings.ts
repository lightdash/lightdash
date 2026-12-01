import {
    getColumnTimezone,
    isTimestampConversionEnabled,
    type CreateWarehouseCredentials,
    type WarehouseTypes,
    type WeekDay,
} from '@lightdash/common';

export type WarehouseSqlBuilderSettings = {
    type: WarehouseTypes;
    startOfWeek: WeekDay | null;
    columnTimezone: string;
    convertTimestampsToUtc: boolean;
    dataTimezone: string | null;
};

export const toWarehouseSqlBuilderSettings = (
    credentials: CreateWarehouseCredentials,
): WarehouseSqlBuilderSettings => ({
    type: credentials.type,
    startOfWeek: credentials.startOfWeek ?? null,
    columnTimezone: getColumnTimezone(credentials),
    convertTimestampsToUtc: isTimestampConversionEnabled(credentials),
    dataTimezone: credentials.dataTimezone ?? null,
});
