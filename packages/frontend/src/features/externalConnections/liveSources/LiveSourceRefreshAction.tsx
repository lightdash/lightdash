/**
 * A live source's main action, in its page header: fetch the fields the
 * integration offers now, with when that last happened beside it, and
 * open what the Refresh changed from its toast.
 */
import { type LiveSourceCatalogChangeImpact } from '@lightdash/common';
import { Button, Group, Text, Tooltip } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useState, type FC } from 'react';
import MantineIcon from '../../../components/common/MantineIcon';
import {
    useLiveSourceFields,
    useRefreshLiveSourceFields,
} from '../hooks/useLiveSourceFields';
import { LiveSourceRefreshResultsModal } from './LiveSourceRefreshResultsModal';

export const LiveSourceRefreshAction: FC<{
    projectUuid: string;
    connectionUuid: string;
}> = ({ projectUuid, connectionUuid }) => {
    const params = { projectUuid, connectionUuid };
    const { data: fields } = useLiveSourceFields(params);
    const [shownChanges, setShownChanges] = useState<
        LiveSourceCatalogChangeImpact[] | null
    >(null);
    const refresh = useRefreshLiveSourceFields(params, ({ changes }) =>
        setShownChanges(changes),
    );
    const scannedAt = fields?.scannedAt;
    return (
        <Group gap="sm" wrap="nowrap">
            <Tooltip
                label={
                    scannedAt
                        ? dayjs(scannedAt).format('D MMM YYYY, HH:mm')
                        : 'The catalog has not been fetched yet'
                }
                withinPortal
            >
                <Text fz="xs" c="dimmed" flex="none">
                    {scannedAt
                        ? `Catalog refreshed ${dayjs(scannedAt).fromNow()}`
                        : 'Catalog never refreshed'}
                </Text>
            </Tooltip>
            <Button
                size="xs"
                leftSection={<MantineIcon icon={IconRefresh} />}
                loading={refresh.isLoading}
                onClick={() => refresh.mutate()}
            >
                Refresh
            </Button>
            {shownChanges ? (
                <LiveSourceRefreshResultsModal
                    projectUuid={projectUuid}
                    changes={shownChanges}
                    onClose={() => setShownChanges(null)}
                />
            ) : null}
        </Group>
    );
};
