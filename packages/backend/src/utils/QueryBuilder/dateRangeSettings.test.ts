import {
    SupportedDbtAdapter,
    WarehouseTypes,
    WeekDay,
} from '@lightdash/common';
import { getDateRangeStartOfWeek } from './dateRangeSettings';

describe('getDateRangeStartOfWeek', () => {
    it('takes the configured week start, else the adapter default', () => {
        expect(
            getDateRangeStartOfWeek({
                type: WarehouseTypes.POSTGRES,
                startOfWeek: WeekDay.WEDNESDAY,
            }),
        ).toBe(WeekDay.WEDNESDAY);
        expect(
            getDateRangeStartOfWeek({
                type: SupportedDbtAdapter.BIGQUERY,
                startOfWeek: null,
            }),
        ).toBe(WeekDay.SUNDAY);
        expect(
            getDateRangeStartOfWeek({
                type: WarehouseTypes.POSTGRES,
                startOfWeek: undefined,
            }),
        ).toBe(WeekDay.MONDAY);
    });
});
