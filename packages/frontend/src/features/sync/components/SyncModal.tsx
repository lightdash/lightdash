import { SchedulerFormat } from '@lightdash/common';
import { useMemo, useState, type FC } from 'react';
import { type MantineModalProps } from '../../../components/common/MantineModal';
import { useChartSchedulers } from '../../../features/scheduler/hooks/useChartSchedulers';
import { SyncModalProvider } from '../providers/SyncModalProvider';
import { SyncModalAction } from '../providers/types';
import { useSyncModal } from '../providers/useSyncModal';
import { type SyncResource } from '../types';
import { SyncModalCreateOrEdit } from './SyncModalCreateOrEdit';
import { SyncModalDelete } from './SyncModalDelete';
import { SyncModalView } from './SyncModalView';

type Props = {
    chart: Extract<SyncResource, { type: 'chart' }>['chart'];
} & Pick<MantineModalProps, 'opened' | 'onClose'>;

const SyncModalBaseAndManager: FC<Props> = ({ chart, opened, onClose }) => {
    const { action } = useSyncModal();
    const [searchQuery, setSearchQuery] = useState<string>();

    const {
        data,
        isInitialLoading,
        error,
        isFetching,
        hasNextPage,
        fetchNextPage,
        isFetchingNextPage,
    } = useChartSchedulers({
        chartUuid: chart.uuid,
        includeLatestRun: true,
        searchQuery,
        formats: [SchedulerFormat.GSHEETS],
    });

    const schedulers = useMemo(
        () => data?.pages.flatMap((page) => page.data) ?? [],
        [data],
    );

    if (action === SyncModalAction.VIEW || action === SyncModalAction.DELETE) {
        return (
            <>
                <SyncModalView
                    projectUuid={chart.projectUuid}
                    schedulers={schedulers}
                    opened={opened}
                    loading={isInitialLoading}
                    error={error}
                    searchQuery={searchQuery}
                    onSearchQueryChange={setSearchQuery}
                    resourceLabel="chart"
                    isFetchingNextPage={isFetchingNextPage}
                    hasMore={hasNextPage}
                    fetchNextPage={fetchNextPage}
                    isFetching={isFetching}
                    onClose={onClose}
                />
                {action === SyncModalAction.DELETE && <SyncModalDelete />}
            </>
        );
    }

    if (action === SyncModalAction.CREATE || action === SyncModalAction.EDIT) {
        return (
            <SyncModalCreateOrEdit
                resource={{ type: 'chart', chart }}
                opened={opened}
                onClose={onClose}
            />
        );
    }
};

export const SyncModal: FC<Props & { initialSchedulerUuid?: string }> = ({
    initialSchedulerUuid,
    ...props
}) => (
    <SyncModalProvider initialSchedulerUuid={initialSchedulerUuid}>
        <SyncModalBaseAndManager {...props} />
    </SyncModalProvider>
);
