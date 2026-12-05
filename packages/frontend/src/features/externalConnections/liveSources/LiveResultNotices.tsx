import {
    getTruncatedLiveResultNotice,
    type LiveResultNotice,
} from '@lightdash/common';
import { Alert, Group, Paper, Text, Tooltip } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../../components/common/MantineIcon';

type Props = {
    notices: LiveResultNotice[] | null | undefined;
};

/**
 * Says what a live source result left out: rows cut off at the row limit or
 * the integration's cap, or the default dates it read. The server writes the
 * messages, so the panel and the AI agent say the same thing.
 */
export const LiveResultNotices: FC<Props> = ({ notices }) => {
    if (!notices?.length) return null;
    return (
        <Alert
            color="yellow"
            py={6}
            radius={0}
            icon={<MantineIcon icon={IconAlertTriangle} />}
            data-testid="live-result-notices"
        >
            {notices.map((notice) => (
                <Text key={notice.type} fz="xs">
                    {notice.message}
                </Text>
            ))}
        </Alert>
    );
};

/** The same notice, as a chip on a dashboard tile's title. */
export const LiveResultNoticesOnTile: FC<Props> = ({ notices }) => {
    const truncated = getTruncatedLiveResultNotice(notices);
    if (!truncated) return null;
    return (
        <Tooltip label={truncated.message} multiline maw={280}>
            <Paper
                radius="sm"
                py="xxs"
                px="xs"
                shadow="0"
                data-testid="live-result-notices-tile"
            >
                <Group wrap="nowrap" gap="xxs">
                    <MantineIcon
                        icon={IconAlertTriangle}
                        size="sm"
                        color="yellow"
                    />
                    <Text fz="xs" c="dimmed">
                        Partial result
                    </Text>
                </Group>
            </Paper>
        </Tooltip>
    );
};
