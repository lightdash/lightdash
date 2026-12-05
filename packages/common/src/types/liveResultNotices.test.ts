import {
    fromLiveResultNoticesMetadata,
    toLiveResultNoticesMetadata,
    type LiveResultNotice,
} from './liveResultNotices';

describe('live result notices metadata', () => {
    const truncated: LiveResultNotice = {
        type: 'truncated',
        rowCount: 500,
        maxRows: 49999,
        message: 'Showing the first 500 rows.',
    };
    const dateRange: LiveResultNotice = {
        type: 'default_date_range',
        days: 30,
        message: 'PostHog read the last 30 days.',
    };

    it('returns each kind of notice in its own field', () => {
        expect(toLiveResultNoticesMetadata([truncated, dateRange])).toEqual({
            liveResultNotices: [truncated],
            liveDefaultDateRange: dateRange,
        });
    });

    it('leaves the fields out when there are no notices', () => {
        expect(toLiveResultNoticesMetadata(null)).toEqual({});
        expect(toLiveResultNoticesMetadata([])).toEqual({});
    });

    it('reads every notice back as one list', () => {
        expect(
            fromLiveResultNoticesMetadata(
                toLiveResultNoticesMetadata([dateRange, truncated]),
            ),
        ).toEqual([truncated, dateRange]);
        expect(fromLiveResultNoticesMetadata(undefined)).toEqual([]);
    });
});
