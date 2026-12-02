import {
    WAREHOUSE_CONNECTION_HOP_LABELS,
    type WarehouseConnectionTestResults,
} from '@lightdash/common';
import { Button } from '@mantine/core';
import { IconPlugConnected } from '@tabler/icons-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { type FC, type ReactNode } from 'react';
import MantineIcon from '../common/MantineIcon';
import { Elapsed, StatusBand, type BandTone } from './StatusBand';
import { formatElapsed, useRunClock } from './useRunClock';

dayjs.extend(relativeTime);

export const ConnectionTestBand: FC<{
    warehouseLabel: string;
    testing: boolean;
    results: WarehouseConnectionTestResults | undefined;
    errorMessage: string | null;
    startedAt: number | null;
    disabled: boolean;
    onTest: () => void;
}> = ({
    warehouseLabel,
    testing,
    results,
    errorMessage,
    startedAt,
    disabled,
    onTest,
}) => {
    const { elapsed, justFinished } = useRunClock({
        running: testing,
        startedAt,
        succeeded: !!results?.ok,
    });

    let tone: BandTone = 'idle';
    let title: ReactNode = `Test that Lightdash can reach ${warehouseLabel}`;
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
    } else if (results?.ok) {
        if (justFinished) {
            tone = 'done';
            title = `Connected to ${warehouseLabel}${
                elapsed !== null ? ` in ${formatElapsed(elapsed)}` : ''
            }`;
        } else {
            title = `Connected to ${warehouseLabel} ${
                startedAt ? dayjs(startedAt).fromNow() : 'just now'
            }`;
        }
    }

    return (
        <StatusBand
            tone={tone}
            title={title}
            detail={detail}
            action={
                <Button
                    flex="none"
                    variant="default"
                    size="xs"
                    leftSection={<MantineIcon icon={IconPlugConnected} />}
                    disabled={disabled || testing}
                    onClick={onTest}
                >
                    {tone === 'failed' ? 'Test again' : 'Test connection'}
                </Button>
            }
        />
    );
};
