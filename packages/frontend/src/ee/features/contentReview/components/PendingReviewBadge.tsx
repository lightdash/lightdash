import {
    assertUnreachable,
    ContentReviewRequestType,
    getContentReviewRequestPath,
    type ContentReviewRequest,
} from '@lightdash/common';
import { Badge, Button, Group, Popover, Stack, Text } from '@mantine/core';
import { IconClockHour4 } from '@tabler/icons-react';
import { type FC } from 'react';
import { Link } from 'react-router';
import { LightdashUserAvatar } from '../../../../components/Avatar';
import MantineIcon from '../../../../components/common/MantineIcon';
import { useTimeAgo } from '../../../../hooks/useTimeAgo';
import useApp from '../../../../providers/App/useApp';
import { useCancelContentReviewRequest } from '../hooks/useContentReviewRequests';
import { getUserFullName, getUserInitials } from '../utils';
import classes from './PendingReviewBadge.module.css';

type Props = {
    request: ContentReviewRequest;
};

const getOutcome = (requestType: ContentReviewRequestType): string => {
    switch (requestType) {
        case ContentReviewRequestType.PROMOTE:
            return 'It moves to the shared space once a reviewer approves.';
        case ContentReviewRequestType.VERIFY_IN_PLACE:
            return 'It is verified where it is once a reviewer approves.';
        case ContentReviewRequestType.VERIFY_AND_MOVE:
            return 'It is verified and moved to the space you picked once a reviewer approves.';
        default:
            return assertUnreachable(
                requestType,
                'Unknown review request type',
            );
    }
};

const PendingReviewBadge: FC<Props> = ({ request }) => {
    const { user } = useApp();
    const requestedAgo = useTimeAgo(new Date(request.createdAt));
    const { mutate: cancelRequest, isLoading: isCancelling } =
        useCancelContentReviewRequest(request.projectUuid);
    const isRequester = user.data?.userUuid === request.requestedBy.userUuid;

    return (
        <Popover position="bottom-start" shadow="md" withinPortal>
            <Popover.Target>
                <Badge
                    component="button"
                    color="yellow"
                    variant="light"
                    size="sm"
                    radius="sm"
                    tt="none"
                    fw={500}
                    leftSection={
                        <MantineIcon icon={IconClockHour4} size={12} />
                    }
                    className={classes.badge}
                >
                    Review pending
                </Badge>
            </Popover.Target>
            <Popover.Dropdown w={320} p="sm">
                <Stack gap="sm">
                    <Group gap="sm" wrap="nowrap" align="flex-start">
                        <LightdashUserAvatar
                            size="sm"
                            userUuid={request.requestedBy.userUuid}
                        >
                            {getUserInitials(request.requestedBy)}
                        </LightdashUserAvatar>
                        <Stack gap={2}>
                            <Text fz="sm" fw={500}>
                                Waiting for review
                            </Text>
                            <Text fz="xs" c="dimmed">
                                {isRequester
                                    ? 'You'
                                    : getUserFullName(request.requestedBy)}{' '}
                                asked {requestedAgo}.{' '}
                                {getOutcome(request.requestType)}
                            </Text>
                        </Stack>
                    </Group>
                    <Group gap="xs" justify="flex-end">
                        {isRequester && (
                            <Button
                                variant="subtle"
                                color="red"
                                size="xs"
                                loading={isCancelling}
                                onClick={() => cancelRequest(request.uuid)}
                            >
                                Cancel request
                            </Button>
                        )}
                        <Button
                            component={Link}
                            to={getContentReviewRequestPath(
                                request.projectUuid,
                                request.uuid,
                            )}
                            variant="default"
                            size="xs"
                        >
                            Open request
                        </Button>
                    </Group>
                </Stack>
            </Popover.Dropdown>
        </Popover>
    );
};

export default PendingReviewBadge;
