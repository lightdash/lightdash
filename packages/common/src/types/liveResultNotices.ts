/**
 * Something a live source result leaves out, which the rows alone don't
 * show. The results panel, dashboard tiles and the AI agent show `message`
 * as written, so they all say the same thing.
 */
/** The integration had rows past the ones returned. */
export type LiveTruncatedNotice = {
    type: 'truncated';
    /** Rows returned. */
    rowCount: number;
    /** Most rows one query of this source returns: the integration's cap or the instance's, whichever is lower. */
    maxRows: number;
    message: string;
};

/**
 * The query had no date filter, so the source read its default date
 * range, such as PostHog's last 30 days of events.
 */
export type LiveDefaultDateRangeNotice = {
    type: 'default_date_range';
    /** Days the source read, up to today. */
    days: number;
    message: string;
};

/** Every notice a live result keeps; results return each kind in its own field. */
export type LiveResultNotice = LiveTruncatedNotice | LiveDefaultDateRangeNotice;

export type LiveResultNoticeType = LiveResultNotice['type'];

/** The truncated notice among a result's notices, if any. */
export const getTruncatedLiveResultNotice = (
    notices: LiveResultNotice[] | null | undefined,
): LiveTruncatedNotice | undefined =>
    notices?.find(
        (notice): notice is LiveTruncatedNotice => notice.type === 'truncated',
    );

/** What a result's metadata says of its notices, each kind in its own field. */
export type LiveResultNoticesMetadata = {
    /** What a live source result leaves out, such as rows past the integration's cap. */
    liveResultNotices?: LiveTruncatedNotice[];
    /** The dates a live source read by default, when the query named none. */
    liveDefaultDateRange?: LiveDefaultDateRangeNotice;
};

/** A result's notices as its metadata returns them; absent fields when there are none. */
export const toLiveResultNoticesMetadata = (
    notices: LiveResultNotice[] | null | undefined,
): LiveResultNoticesMetadata => {
    if (!notices) return {};
    const truncated = notices.filter(
        (notice): notice is LiveTruncatedNotice => notice.type === 'truncated',
    );
    const dateRange = notices.find(
        (notice): notice is LiveDefaultDateRangeNotice =>
            notice.type === 'default_date_range',
    );
    return {
        ...(truncated.length > 0 ? { liveResultNotices: truncated } : {}),
        ...(dateRange ? { liveDefaultDateRange: dateRange } : {}),
    };
};

/** Every notice in a result's metadata, as one list to show. */
export const fromLiveResultNoticesMetadata = (
    metadata: LiveResultNoticesMetadata | null | undefined,
): LiveResultNotice[] => [
    ...(metadata?.liveResultNotices ?? []),
    ...(metadata?.liveDefaultDateRange ? [metadata.liveDefaultDateRange] : []),
];
