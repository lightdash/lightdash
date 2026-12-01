/**
 * Something a live data source result leaves out, which the rows alone don't
 * show. The results panel, dashboard tiles and the AI agent show `message`
 * as written, so they all say the same thing.
 */
export type LiveResultNotice = {
    /** The integration had rows past the ones returned. */
    type: 'truncated';
    /** Rows returned. */
    rowCount: number;
    /** Most rows one query of this source returns: the integration's cap or the instance's, whichever is lower. */
    maxRows: number;
    message: string;
};

export type LiveResultNoticeType = LiveResultNotice['type'];

/** The truncated notice among a result's notices, if any. */
export const getTruncatedLiveResultNotice = (
    notices: LiveResultNotice[] | null | undefined,
): LiveResultNotice | undefined =>
    notices?.find((notice) => notice.type === 'truncated');
