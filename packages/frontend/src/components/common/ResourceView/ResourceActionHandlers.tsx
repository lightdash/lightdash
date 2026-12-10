import {
    ContentReviewContentType,
    assertUnreachable,
    ChartSourceType,
    ContentType,
    convertChartSourceTypeToDashboardTileType,
    DashboardTileTypes,
    ResourceViewItemType,
    type ResourceViewItem,
    type Space,
} from '@lightdash/common';
import { Center, Loader } from '@mantine/core';
import {
    IconFolderCog,
    IconFolderPlus,
    IconFolderX,
} from '@tabler/icons-react';
import { useCallback, useEffect, type FC } from 'react';
import { RequestReviewModal } from '../../../ee/features/contentReview';
import { MoveAppToSpaceModal } from '../../../features/apps/components/MoveAppToSpaceModal';
import { useAppPinningMutation } from '../../../features/apps/hooks/useAppPinningMutation';
import { ComposerChartDeleteModal } from '../../../features/composerCharts/components/ComposerChartDeleteModal';
import { ComposerChartUpdateModal } from '../../../features/composerCharts/components/ComposerChartUpdateModal';
import { DeleteSqlChartModal } from '../../../features/sqlRunner/components/DeleteSqlChartModal';
import { useChartPinningMutation } from '../../../hooks/pinning/useChartPinningMutation';
import { useDashboardPinningMutation } from '../../../hooks/pinning/useDashboardPinningMutation';
import { useDocumentPinningMutation } from '../../../hooks/pinning/useDocumentPinningMutation';
import { useSpacePinningMutation } from '../../../hooks/pinning/useSpaceMutation';
import { useContentAction } from '../../../hooks/useContent';
import { useProjectUuid } from '../../../hooks/useProjectUuid';
import { useSpace } from '../../../hooks/useSpaces';
import AddTilesToDashboardModal from '../../SavedDashboards/AddTilesToDashboardModal';
import AppDeleteModal from '../modal/AppDeleteModal';
import AppUpdateModal from '../modal/AppUpdateModal';
import ChartDeleteModal from '../modal/ChartDeleteModal';
import ChartDuplicateModal from '../modal/ChartDuplicateModal';
import ChartUpdateModal from '../modal/ChartUpdateModal';
import DashboardDeleteModal from '../modal/DashboardDeleteModal';
import DashboardDuplicateModal from '../modal/DashboardDuplicateModal';
import DashboardUpdateModal from '../modal/DashboardUpdateModal';
import DocumentDeleteModal from '../modal/DocumentDeleteModal';
import ShareSpaceModal from '../ShareSpaceModal';
import SpaceActionModal from '../SpaceActionModal';
import { ActionType } from '../SpaceActionModal/types';
import TransferItemsModal from '../TransferItemsModal/TransferItemsModal';
import {
    ResourceViewItemAction,
    type ResourceViewItemActionState,
} from './types';

const ShareSpaceAction: FC<{
    projectUuid: string;
    spaceUuid: string;
    onClose: () => void;
}> = ({ projectUuid, spaceUuid, onClose }) => {
    const { data: space, isLoading } = useSpace(projectUuid, spaceUuid);

    if (isLoading) {
        return (
            <Center p="xl">
                <Loader />
            </Center>
        );
    }

    if (!space) {
        return null;
    }

    return (
        <ShareSpaceModal
            space={space}
            projectUuid={projectUuid}
            opened
            onClose={onClose}
        />
    );
};

interface ResourceActionHandlersProps {
    action: ResourceViewItemActionState;
    onAction: (action: ResourceViewItemActionState) => void;
}

const ResourceActionHandlers: FC<ResourceActionHandlersProps> = ({
    action,
    onAction,
}) => {
    const projectUuid = useProjectUuid();

    const { mutateAsync: contentAction, isLoading: isContentActionLoading } =
        useContentAction(projectUuid);

    const { mutate: pinChart } = useChartPinningMutation();
    const { mutate: pinDocument } = useDocumentPinningMutation();
    const { mutate: pinDashboard } = useDashboardPinningMutation();
    const { mutate: pinSpace } = useSpacePinningMutation(projectUuid);
    const { mutate: pinApp } = useAppPinningMutation();

    const handleReset = useCallback(() => {
        onAction({ type: ResourceViewItemAction.CLOSE });
    }, [onAction]);

    const moveToSpace = useCallback(
        (item: ResourceViewItem, spaceUuid: string | null) => {
            switch (item.type) {
                case ResourceViewItemType.CHART:
                    return contentAction({
                        action: {
                            type: 'move',
                            targetSpaceUuid: spaceUuid,
                        },
                        item: {
                            uuid: item.data.uuid,
                            contentType: ContentType.CHART,
                            source:
                                item.data.source ?? ChartSourceType.DBT_EXPLORE,
                        },
                    });
                case ResourceViewItemType.DASHBOARD:
                case ResourceViewItemType.DOCUMENT:
                    return contentAction({
                        action: {
                            type: 'move',
                            targetSpaceUuid: spaceUuid,
                        },
                        item: {
                            uuid: item.data.uuid,
                            contentType: item.type,
                        },
                    });
                case ResourceViewItemType.SPACE:
                    return contentAction({
                        action: {
                            type: 'move',
                            targetSpaceUuid: spaceUuid ?? null,
                        },
                        item: {
                            uuid: item.data.uuid,
                            contentType: ContentType.SPACE,
                        },
                    });
                case ResourceViewItemType.DATA_APP:
                    return contentAction({
                        action: {
                            type: 'move',
                            targetSpaceUuid: spaceUuid,
                        },
                        item: {
                            uuid: item.data.uuid,
                            contentType: ContentType.DATA_APP,
                        },
                    });
                case ResourceViewItemType.COMPOSER_CHART:
                    return contentAction({
                        action: {
                            type: 'move',
                            targetSpaceUuid: spaceUuid,
                        },
                        item: {
                            uuid: item.data.uuid,
                            contentType: ContentType.COMPOSER_CHART,
                        },
                    });
                default:
                    return assertUnreachable(
                        item,
                        'Resource type not supported',
                    );
            }
        },
        [contentAction],
    );

    const handleCreateSpace = useCallback(
        async (space: Space | null) => {
            if (!space) return;
            if (action.type !== ResourceViewItemAction.CREATE_SPACE) return;

            await moveToSpace(action.item, space.uuid);
        },
        [action, moveToSpace],
    );

    const handlePinToHomepage = useCallback(() => {
        if (action.type !== ResourceViewItemAction.PIN_TO_HOMEPAGE) return;

        switch (action.item.type) {
            case ResourceViewItemType.DOCUMENT:
                return pinDocument({
                    projectUuid: action.item.data.projectUuid,
                    documentUuid: action.item.data.uuid,
                });
            case ResourceViewItemType.CHART:
                return pinChart({ uuid: action.item.data.uuid });
            case ResourceViewItemType.DASHBOARD:
                return pinDashboard({ uuid: action.item.data.uuid });
            case ResourceViewItemType.SPACE:
                return pinSpace(action.item.data.uuid);
            case ResourceViewItemType.DATA_APP:
                if (!projectUuid) return undefined;
                return pinApp({
                    projectUuid,
                    appUuid: action.item.data.uuid,
                });
            case ResourceViewItemType.COMPOSER_CHART:
                return undefined;
            default:
                return assertUnreachable(
                    action.item,
                    'Resource type not supported',
                );
        }
    }, [
        action,
        pinChart,
        pinDashboard,
        pinDocument,
        pinSpace,
        pinApp,
        projectUuid,
    ]);

    useEffect(() => {
        if (action.type === ResourceViewItemAction.PIN_TO_HOMEPAGE) {
            handlePinToHomepage();
            handleReset();
        }
    }, [action, handlePinToHomepage, handleReset]);

    if (!projectUuid) {
        return null;
    }

    switch (action.type) {
        case ResourceViewItemAction.UPDATE:
            switch (action.item.type) {
                case ResourceViewItemType.DOCUMENT:
                    return null;
                case ResourceViewItemType.CHART:
                    return (
                        <ChartUpdateModal
                            opened
                            uuid={action.item.data.uuid}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                case ResourceViewItemType.DASHBOARD:
                    return (
                        <DashboardUpdateModal
                            opened
                            uuid={action.item.data.uuid}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                case ResourceViewItemType.SPACE:
                    return (
                        <SpaceActionModal
                            projectUuid={projectUuid}
                            spaceUuid={action.item.data.uuid}
                            actionType={ActionType.UPDATE}
                            title="Update space"
                            confirmButtonLabel="Update"
                            icon={IconFolderCog}
                            onClose={handleReset}
                            onSubmitForm={handleReset}
                            parentSpaceUuid={action.item.data.parentSpaceUuid}
                        />
                    );
                case ResourceViewItemType.DATA_APP:
                    if (!projectUuid) return null;
                    return (
                        <AppUpdateModal
                            opened
                            projectUuid={projectUuid}
                            uuid={action.item.data.uuid}
                            initialName={action.item.data.name}
                            initialDescription={
                                action.item.data.description ?? ''
                            }
                            iconPicker={null}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                case ResourceViewItemType.COMPOSER_CHART:
                    return (
                        <ComposerChartUpdateModal
                            opened
                            projectUuid={projectUuid}
                            composerChartUuid={action.item.data.uuid}
                            name={action.item.data.name}
                            description={action.item.data.description ?? null}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                default:
                    return assertUnreachable(
                        action.item,
                        'Action type not supported',
                    );
            }
        case ResourceViewItemAction.DELETE:
            switch (action.item.type) {
                case ResourceViewItemType.DOCUMENT:
                    return (
                        <DocumentDeleteModal
                            opened
                            projectUuid={action.item.data.projectUuid}
                            uuid={action.item.data.uuid}
                            name={action.item.data.name}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                case ResourceViewItemType.CHART:
                    if (action.item.data.source === ChartSourceType.SQL) {
                        return (
                            <DeleteSqlChartModal
                                opened
                                savedSqlUuid={action.item.data.uuid}
                                onClose={handleReset}
                                onSuccess={handleReset}
                                projectUuid={projectUuid}
                                name={action.item.data.name}
                            />
                        );
                    }
                    return (
                        <ChartDeleteModal
                            opened
                            uuid={action.item.data.uuid}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                case ResourceViewItemType.DASHBOARD:
                    return (
                        <DashboardDeleteModal
                            opened
                            uuid={action.item.data.uuid}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                case ResourceViewItemType.SPACE:
                    return (
                        <SpaceActionModal
                            projectUuid={projectUuid}
                            spaceUuid={action.item.data.uuid}
                            actionType={ActionType.DELETE}
                            title="Delete space"
                            confirmButtonLabel="Delete"
                            confirmButtonColor="red"
                            icon={IconFolderX}
                            onClose={handleReset}
                            onSubmitForm={handleReset}
                            parentSpaceUuid={null}
                        />
                    );
                case ResourceViewItemType.DATA_APP:
                    return (
                        <AppDeleteModal
                            opened
                            projectUuid={projectUuid}
                            uuid={action.item.data.uuid}
                            name={action.item.data.name}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                case ResourceViewItemType.COMPOSER_CHART:
                    return (
                        <ComposerChartDeleteModal
                            opened
                            projectUuid={projectUuid}
                            composerChartUuid={action.item.data.uuid}
                            name={action.item.data.name}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                default:
                    return assertUnreachable(
                        action.item,
                        'Resource type not supported',
                    );
            }
        case ResourceViewItemAction.ADD_TO_DASHBOARD:
            if (action.item.type === ResourceViewItemType.COMPOSER_CHART) {
                return (
                    <AddTilesToDashboardModal
                        isOpen
                        projectUuid={projectUuid}
                        uuid={action.item.data.uuid}
                        dashboardTileType={DashboardTileTypes.COMPOSER_CHART}
                        onClose={handleReset}
                    />
                );
            }
            return action.item.data.source ? (
                <AddTilesToDashboardModal
                    isOpen
                    projectUuid={projectUuid}
                    uuid={action.item.data.uuid}
                    dashboardTileType={convertChartSourceTypeToDashboardTileType(
                        action.item.data.source,
                    )}
                    onClose={handleReset}
                />
            ) : null;
        case ResourceViewItemAction.CREATE_SPACE:
            return (
                <SpaceActionModal
                    shouldRedirect={false}
                    projectUuid={projectUuid}
                    actionType={ActionType.CREATE}
                    title="Create new space"
                    confirmButtonLabel="Create"
                    icon={IconFolderPlus}
                    onClose={handleReset}
                    onSubmitForm={handleCreateSpace}
                    parentSpaceUuid={null}
                />
            );

        case ResourceViewItemAction.DUPLICATE:
            switch (action.item.type) {
                case ResourceViewItemType.CHART:
                    return (
                        <ChartDuplicateModal
                            opened
                            uuid={action.item.data.uuid}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                case ResourceViewItemType.DASHBOARD:
                    return (
                        <DashboardDuplicateModal
                            opened
                            uuid={action.item.data.uuid}
                            onClose={handleReset}
                            onConfirm={handleReset}
                        />
                    );
                default:
                    return assertUnreachable(
                        action.item,
                        'Resource type not supported',
                    );
            }

        case ResourceViewItemAction.TRANSFER_TO_SPACE:
            // Data apps get their own move modal, which adds the
            // "Include app thumbnail" option.
            if (action.item.type === ResourceViewItemType.DATA_APP) {
                return (
                    <MoveAppToSpaceModal
                        projectUuid={projectUuid}
                        opened
                        onClose={handleReset}
                        app={action.item.data}
                        previewVersion={null}
                    />
                );
            }
            return (
                <TransferItemsModal
                    projectUuid={projectUuid}
                    opened
                    onClose={handleReset}
                    items={[action.item]}
                    isLoading={isContentActionLoading}
                    onConfirm={async (spaceUuid) => {
                        await moveToSpace(action.item, spaceUuid);
                        handleReset();
                    }}
                />
            );

        case ResourceViewItemAction.REQUEST_REVIEW:
            return (
                <RequestReviewModal
                    projectUuid={projectUuid}
                    contentType={
                        action.item.type === ResourceViewItemType.DASHBOARD
                            ? ContentReviewContentType.DASHBOARD
                            : action.item.data.source === ChartSourceType.SQL
                              ? ContentReviewContentType.SQL_CHART
                              : ContentReviewContentType.CHART
                    }
                    contentUuid={action.item.data.uuid}
                    contentName={action.item.data.name}
                    spaceUuid={action.item.data.spaceUuid}
                    requestType={action.requestType}
                    opened
                    onClose={handleReset}
                />
            );

        case ResourceViewItemAction.SHARE:
            return (
                <ShareSpaceAction
                    projectUuid={projectUuid}
                    spaceUuid={action.item.data.uuid}
                    onClose={handleReset}
                />
            );

        case ResourceViewItemAction.CLOSE:
        case ResourceViewItemAction.PIN_TO_HOMEPAGE:
            return null;
        default:
            return assertUnreachable(action, 'action type not supported');
    }
};

export default ResourceActionHandlers;
