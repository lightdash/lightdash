import {
    getDefaultStartOfWeek,
    type SupportedDbtAdapter,
    type WarehouseTypes,
    type WeekDay,
} from '@lightdash/common';

/** What date range values resolve against, the same on every query path. */
export type DateRangeSettings = {
    /** The project timezone, else the instance default, else UTC. */
    timezone: string;
    startOfWeek: WeekDay;
};

/** The week start date ranges use: the project warehouse's, else that adapter's default, as date filters do. */
export const getDateRangeStartOfWeek = (warehouse: {
    type: SupportedDbtAdapter | WarehouseTypes;
    startOfWeek: WeekDay | null | undefined;
}): WeekDay => warehouse.startOfWeek ?? getDefaultStartOfWeek(warehouse.type);
