import { QueryHistoryStatus, type QueryHistory } from '@lightdash/common';
import {
    QueryPollingTimeoutError,
    type QueryHistoryModel,
} from '../../models/QueryHistoryModel/QueryHistoryModel';
import type { QueryCompletionNotifier } from './QueryCompletionNotifier';

export async function waitForComposerReferences({
    uuids,
    model,
    notifier,
    timeoutMs,
    referenceError,
}: {
    uuids: string[];
    model: Pick<QueryHistoryModel, 'findManyByQueryUuids'>;
    notifier: QueryCompletionNotifier;
    timeoutMs: number;
    referenceError: (uuid: string, error: Error) => Error;
}) {
    const pending = new Set(uuids);
    const ready = new Map<string, QueryHistory>();
    const deadline = Date.now() + timeoutMs;
    const refresh = async () => {
        const ids = [...pending];
        const rows = await model.findManyByQueryUuids(ids);
        ids.forEach((uuid) => {
            const row = rows[uuid];
            switch (row?.status) {
                case QueryHistoryStatus.READY:
                    pending.delete(uuid);
                    ready.set(uuid, row);
                    break;
                case QueryHistoryStatus.CANCELLED:
                    throw referenceError(
                        uuid,
                        new Error('Query was cancelled'),
                    );
                case QueryHistoryStatus.ERROR:
                case QueryHistoryStatus.EXPIRED:
                    throw referenceError(
                        uuid,
                        new Error(row.error ?? 'Warehouse query failed'),
                    );
                default:
                    break;
            }
        });
    };

    await refresh();
    if (pending.size === 0) return { ready, didWait: false };

    let wake = Promise.withResolvers<void>();
    const onWake = () => wake.resolve();
    const unsubscribe = [...pending].map((uuid) =>
        notifier.subscribe(uuid, onWake),
    );
    try {
        for (;;) {
            // Subscribe before the recheck to cover completion between reads.
            // eslint-disable-next-line no-await-in-loop
            await refresh();
            if (pending.size === 0) return { ready, didWait: true };
            const remaining = deadline - Date.now();
            if (remaining <= 0) {
                throw referenceError(
                    pending.values().next().value!,
                    new QueryPollingTimeoutError(timeoutMs),
                );
            }

            const timer = setTimeout(onWake, Math.min(2000, remaining));
            try {
                // eslint-disable-next-line no-await-in-loop
                await wake.promise;
            } finally {
                clearTimeout(timer);
            }
            wake = Promise.withResolvers<void>();
        }
    } finally {
        unsubscribe.forEach((stop) => stop());
    }
}
