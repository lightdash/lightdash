import {
    WAREHOUSE_CONNECTION_HOP_LABELS,
    type WarehouseConnectionTestResults,
} from '@lightdash/common';
import { type FC, type ReactNode } from 'react';
import { Elapsed, StatusBand, type BandTone } from './StatusBand';
import { formatElapsed, useRunClock } from './useRunClock';

export const ConnectionTestBand: FC<{
    warehouseLabel: string;
    testing: boolean;
    results: WarehouseConnectionTestResults | undefined;
    errorMessage: string | null;
    startedAt: number | null;
}> = ({ warehouseLabel, testing, results, errorMessage, startedAt }) => {
    const { elapsed, justFinished } = useRunClock({
        running: testing,
        startedAt,
        succeeded: !!results?.ok,
    });

    let tone: BandTone = 'idle';
    let title: ReactNode = null;
    let detail: ReactNode = null;

    if (testing) {
        tone = 'running';
        title = (
            <>
                Testing {warehouseLabel}
                <Elapsed seconds={elapsed} />
            </>
        );
    } else if (errorMessage !== null) {
        tone = 'failed';
        title = "Couldn't run the connection test";
        detail = errorMessage;
    } else if (results && !results.ok) {
        const failedHop = results.hops.find((hop) => hop.status === 'failed');
        tone = 'failed';
        title = `Couldn't connect to ${warehouseLabel}`;
        detail = failedHop
            ? [
                  WAREHOUSE_CONNECTION_HOP_LABELS[failedHop.stage],
                  failedHop.message,
              ]
                  .filter(Boolean)
                  .join(': ')
            : null;
    } else if (results?.ok && justFinished) {
        tone = 'done';
        title = `Connected to ${warehouseLabel}${
            elapsed ? ` in ${formatElapsed(elapsed)}` : ''
        }`;
    }

    if (tone === 'idle') return null;

    return <StatusBand tone={tone} title={title} detail={detail} />;
};
