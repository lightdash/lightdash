import { subject } from '@casl/ability';
import {
    type ApiError,
    type ApiSavedChartPaginatedSchedulersResponse,
    type ItemsMap,
    type SchedulerAndTargets,
} from '@lightdash/common';
import { IconBell, IconSend } from '@tabler/icons-react';
import { type UseInfiniteQueryResult } from '@tanstack/react-query';
import React, { useCallback, useEffect, useState, type FC } from 'react';
import DocumentationHelpButton from '../../../components/DocumentationHelpButton';
import { useActiveProjectUuid } from '../../../hooks/useActiveProject';
import { useProjectUuid } from '../../../hooks/useProjectUuid';
import useApp from '../../../providers/App/useApp';
import { useScheduler } from '../hooks/useScheduler';
import { States } from '../utils';
import { SchedulerDialog } from './SchedulerForm/layout/SchedulerDialog';
import { SchedulerList } from './SchedulerForm/layout/SchedulerList';
import { SchedulerModalCreateOrEdit } from './SchedulerModalCreateOrEdit';
import SchedulerRunsHistoryModal from './SchedulerRunsHistoryModal';

type HistoryContext = {
    schedulerUuid: string;
    schedulerName: string;
    resourceType: 'dashboard' | 'chart';
    resourceUuid: string;
};

const SchedulersModal: FC<
    Pick<
        React.ComponentProps<typeof SchedulerModalCreateOrEdit>,
        | 'resourceUuid'
        | 'createMutation'
        | 'isChart'
        | 'isApp'
        | 'currentAppState'
        | 'capturedQueryCount'
        | 'currentParameterValues'
        | 'availableParameters'
        | 'filterableFieldsByTileUuid'
        | 'hiddenFilterableFieldIds'
    > & {
        name: string;
        onClose?: () => void;
        isOpen?: boolean;
        isThresholdAlert?: boolean;
        itemsMap?: ItemsMap;
        schedulersQuery: UseInfiniteQueryResult<
            ApiSavedChartPaginatedSchedulersResponse['results'],
            ApiError
        >;
        /** If provided, opens directly in edit mode for this scheduler */
        initialSchedulerUuid?: string;
        /** Opens directly in create mode, skipping the list. */
        defaultCreate?: boolean;
        /** Create-mode only: pre-fills the new delivery. */
        initialFormValues?: React.ComponentProps<
            typeof SchedulerModalCreateOrEdit
        >['initialFormValues'];
        searchQuery?: string;
        onSearchQueryChange?: (searchQuery: string | undefined) => void;
    }
> = ({
    name,
    resourceUuid,
    schedulersQuery,
    createMutation,
    isOpen = false,
    isChart = false,
    isApp = false,
    isThresholdAlert,
    itemsMap,
    currentAppState,
    capturedQueryCount,
    currentParameterValues,
    availableParameters,
    filterableFieldsByTileUuid,
    hiddenFilterableFieldIds,
    onClose = () => {},
    initialSchedulerUuid,
    defaultCreate = false,
    initialFormValues,
    searchQuery,
    onSearchQueryChange,
}) => {
    const [modalState, setModalState] = useState<States>(
        // eslint-disable-next-line no-nested-ternary
        initialSchedulerUuid
            ? States.EDIT
            : defaultCreate
              ? States.CREATE
              : States.LIST,
    );
    const [schedulerUuidToEdit, setSchedulerUuidToEdit] = useState<
        string | undefined
    >(initialSchedulerUuid);
    const [historyContext, setHistoryContext] = useState<HistoryContext | null>(
        null,
    );
    const { activeProjectUuid } = useActiveProjectUuid();
    const pageProjectUuid = useProjectUuid();
    const { user } = useApp();
    const deepLinkedScheduler = useScheduler(initialSchedulerUuid ?? null);
    const deliveryProjectUuid =
        deepLinkedScheduler.data?.projectUuid ?? pageProjectUuid;
    // A deep link only opens the edit form for users who can manage the delivery.
    const isBlockedDeepLinkEdit =
        modalState === States.EDIT &&
        schedulerUuidToEdit === initialSchedulerUuid &&
        deepLinkedScheduler.data !== undefined &&
        user.data !== undefined &&
        !user.data.ability?.can(
            'manage',
            subject('ScheduledDeliveries', {
                organizationUuid: user.data?.organizationUuid,
                projectUuid: deliveryProjectUuid,
                userUuid: deepLinkedScheduler.data.createdBy,
            }),
        );
    // The list is for this page's resource and needs create access there.
    const shouldCloseBlockedDeepLink =
        isBlockedDeepLinkEdit &&
        pageProjectUuid !== undefined &&
        !user.data?.ability?.can(
            'create',
            subject('ScheduledDeliveries', {
                organizationUuid: user.data?.organizationUuid,
                projectUuid: pageProjectUuid,
            }),
        );
    useEffect(() => {
        if (shouldCloseBlockedDeepLink) onClose();
    }, [shouldCloseBlockedDeepLink, onClose]);
    const handleViewHistory = useCallback((scheduler: SchedulerAndTargets) => {
        const ctx: HistoryContext | null = scheduler.dashboardUuid
            ? {
                  schedulerUuid: scheduler.schedulerUuid,
                  schedulerName: scheduler.name,
                  resourceType: 'dashboard',
                  resourceUuid: scheduler.dashboardUuid,
              }
            : scheduler.savedChartUuid
              ? {
                    schedulerUuid: scheduler.schedulerUuid,
                    schedulerName: scheduler.name,
                    resourceType: 'chart',
                    resourceUuid: scheduler.savedChartUuid,
                }
              : null;
        if (!ctx) return;
        setHistoryContext(ctx);
        setModalState(States.VIEW_HISTORY);
    }, []);

    if (shouldCloseBlockedDeepLink) return null;

    if (modalState === States.LIST || isBlockedDeepLinkEdit) {
        return (
            <SchedulerDialog
                opened={isOpen}
                onClose={onClose}
                icon={isThresholdAlert ? IconBell : IconSend}
                title={isThresholdAlert ? 'Alerts' : 'Scheduled deliveries'}
                subtitle={name}
                headerAction={
                    <DocumentationHelpButton
                        href={
                            isThresholdAlert
                                ? 'https://docs.lightdash.com/guides/how-to-create-alerts'
                                : 'https://docs.lightdash.com/guides/how-to-create-scheduled-deliveries'
                        }
                    />
                }
            >
                <SchedulerList
                    schedulersQuery={schedulersQuery}
                    isThresholdAlert={!!isThresholdAlert}
                    searchQuery={searchQuery}
                    onSearchQueryChange={onSearchQueryChange}
                    onCreate={() => setModalState(States.CREATE)}
                    onEdit={(schedulerUuid) => {
                        setModalState(States.EDIT);
                        setSchedulerUuidToEdit(schedulerUuid);
                    }}
                    onViewHistory={handleViewHistory}
                />
            </SchedulerDialog>
        );
    }

    if (modalState === States.EDIT || modalState === States.CREATE) {
        return (
            <SchedulerModalCreateOrEdit
                resourceUuid={resourceUuid}
                resourceName={name}
                schedulerUuidToEdit={
                    modalState === States.EDIT ? schedulerUuidToEdit : undefined
                }
                initialFormValues={
                    modalState === States.CREATE ? initialFormValues : undefined
                }
                createMutation={createMutation}
                onClose={onClose}
                onBack={() => setModalState(States.LIST)}
                isChart={isChart}
                isApp={isApp}
                isThresholdAlert={isThresholdAlert}
                itemsMap={itemsMap}
                currentAppState={currentAppState}
                capturedQueryCount={capturedQueryCount}
                currentParameterValues={currentParameterValues}
                availableParameters={availableParameters}
                filterableFieldsByTileUuid={filterableFieldsByTileUuid}
                hiddenFilterableFieldIds={hiddenFilterableFieldIds}
            />
        );
    }

    if (
        modalState === States.VIEW_HISTORY &&
        historyContext &&
        activeProjectUuid
    ) {
        return (
            <SchedulerRunsHistoryModal
                onBack={() => setModalState(States.LIST)}
                onClose={onClose}
                resourceScope={historyContext}
                schedulerName={historyContext.schedulerName}
                projectUuid={activeProjectUuid}
            />
        );
    }

    return null;
};

export default SchedulersModal;
