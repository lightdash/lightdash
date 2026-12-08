import { useCallback, useRef, useState } from 'react';
import type { QueryEvent } from './useAppSdkBridge';

/**
 * When the data a running app shows is from: the oldest time across its
 * queries, so the header never overstates freshness. A query served from the
 * results cache counts from its cache time; one that ran fresh counts from
 * when it started.
 *
 * @param resetKey - changes on a manual refresh or a new app version; the
 * time starts over so it only reflects the queries of the current load.
 */
export const useAppDataTime = (
    resetKey: string,
): {
    dataFrom: Date | undefined;
    onQueryEvent: (event: QueryEvent) => void;
} => {
    const [oldest, setOldest] = useState<{ key: string; time: number } | null>(
        null,
    );
    const resetKeyRef = useRef(resetKey);
    resetKeyRef.current = resetKey;

    const onQueryEvent = useCallback((event: QueryEvent) => {
        // Only the 'running' event knows how the query was served.
        if (event.status !== 'running') return;
        const time = event.cacheUpdatedTime
            ? Date.parse(event.cacheUpdatedTime)
            : event.timestamp;
        if (Number.isNaN(time)) return;
        const key = resetKeyRef.current;
        setOldest((prev) =>
            prev && prev.key === key && prev.time <= time
                ? prev
                : { key, time },
        );
    }, []);

    return {
        dataFrom:
            oldest && oldest.key === resetKey
                ? new Date(oldest.time)
                : undefined,
        onQueryEvent,
    };
};
