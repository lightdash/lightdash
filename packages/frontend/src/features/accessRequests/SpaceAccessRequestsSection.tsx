import { Paper, Stack, Switch, Text } from '@mantine/core';
import { type FC } from 'react';
import { AccessRequestList } from './AccessRequestList';
import {
    useAccessRequestAction,
    useAccessRequestsToReview,
    useSpaceAccessRequestStatus,
} from './hooks';

/** Lives in the space share modal: the opt-in switch plus this space's pending requests */
export const SpaceAccessRequestsSection: FC<{ spaceUuid: string }> = ({
    spaceUuid,
}) => {
    const { data: status } = useSpaceAccessRequestStatus(spaceUuid);
    const { data: requests } = useAccessRequestsToReview();
    const { mutate, isLoading } = useAccessRequestAction();

    const spaceRequests = (requests ?? []).filter(
        (request) =>
            request.resourceType === 'space' &&
            request.resourceUuid === spaceUuid,
    );

    return (
        <Paper withBorder p="md">
            <Stack gap="sm">
                <Switch
                    label="Allow access requests"
                    description="People without access who open a link to this space see its name and can ask to be let in. People who manage the space approve or decline."
                    checked={status?.allowAccessRequests ?? false}
                    disabled={!status || isLoading}
                    onChange={(event) =>
                        mutate({
                            type: 'setSpaceRequestable',
                            spaceUuid,
                            allow: event.currentTarget.checked,
                        })
                    }
                />
                {spaceRequests.length > 0 && (
                    <>
                        <Text fz="sm" fw={600}>
                            Waiting for approval ({spaceRequests.length})
                        </Text>
                        <AccessRequestList
                            requests={spaceRequests}
                            showResource={false}
                        />
                    </>
                )}
            </Stack>
        </Paper>
    );
};
