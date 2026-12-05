/**
 * Something a live source result leaves out, which the rows alone don't
 * show. The results panel, dashboard tiles and the AI agent show `message`
 * as written, so they all say the same thing.
 */
export type LiveResultNotice =
    | {
          /** The integration had rows past the ones returned. */
          type: 'truncated';
          /** Rows returned. */
          rowCount: number;
          /** Most rows one query of this source returns: the integration's cap or the instance's, whichever is lower. */
          maxRows: number;
          message: string;
      }
    | {
          /**
           * The query had no date filter, so the source read its default
           * date range, such as PostHog's last 30 days of events.
           */
          type: 'default_date_range';
          /** Days the source read, up to today. */
          days: number;
          message: string;
      };

export type LiveResultNoticeType = LiveResultNotice['type'];

/** The truncated notice among a result's notices, if any. */
export const getTruncatedLiveResultNotice = (
    notices: LiveResultNotice[] | null | undefined,
): Extract<LiveResultNotice, { type: 'truncated' }> | undefined =>
    notices?.find(
        (notice): notice is Extract<LiveResultNotice, { type: 'truncated' }> =>
            notice.type === 'truncated',
    );
