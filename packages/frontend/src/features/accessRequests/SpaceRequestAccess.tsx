import { type ApiErrorDetail } from '@lightdash/common';
import { Box, Button, Text } from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import { type FC } from 'react';
import ErrorState from '../../components/common/ErrorState';
import SuboptimalState from '../../components/common/SuboptimalState/SuboptimalState';
import { useAccessRequestAction, useSpaceAccessRequestStatus } from './hooks';

/**
 * Shown in place of the generic "You need access" screen when a space returns 403.
 * Falls back to that screen when the space does not accept access requests.
 */
export const SpaceRequestAccess: FC<{
    spaceUuid: string;
    error: ApiErrorDetail;
}> = ({ spaceUuid, error }) => {
    const { data: status, isInitialLoading } =
        useSpaceAccessRequestStatus(spaceUuid);
    const { mutate, isLoading } = useAccessRequestAction();

    if (isInitialLoading) {
        return (
            <Box mt="30vh">
                <SuboptimalState loading />
            </Box>
        );
    }

    if (!status || !status.allowAccessRequests || status.hasAccess) {
        return <ErrorState error={error} />;
    }

    return (
        <Box mt="30vh">
            <SuboptimalState
                icon={IconLock}
                title={`You need access to "${status.spaceName}"`}
                description={
                    <Text maw={400}>
                        {status.hasPendingRequest
                            ? 'Your request is waiting for someone who manages this space. You will get a notification when they respond.'
                            : 'Ask the people who manage this space to let you in. You will get a notification when they respond.'}
                    </Text>
                }
                action={
                    <Button
                        disabled={status.hasPendingRequest}
                        loading={isLoading}
                        onClick={() =>
                            mutate({ type: 'requestSpace', spaceUuid })
                        }
                    >
                        {status.hasPendingRequest
                            ? 'Access requested'
                            : 'Request access'}
                    </Button>
                }
            />
        </Box>
    );
};
