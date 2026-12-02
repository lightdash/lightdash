import { SchedulerFormat } from '@lightdash/common';
import { useMemo, useState, type FC } from 'react';
import { type MantineModalProps } from '../../../components/common/MantineModal';
import { useSqlChartSchedulers } from '../hooks/useSqlChartSchedulers';
import { SyncModalProvider } from '../providers/SyncModalProvider';
import { SyncModalAction } from '../providers/types';
import { useSyncModal } from '../providers/useSyncModal';
import { SyncModalCreateOrEdit } from './SyncModalCreateOrEdit';
import { SyncModalDelete } from './SyncModalDelete';
import { SyncModalView } from './SyncModalView';

type Props = {
    projectUuid: string;
    savedSqlUuid: string;
} & Pick<MantineModalProps, 'opened' | 'onClose'>;

const SqlChartSyncModalContent: FC<Props> = ({
    projectUuid,
    savedSqlUuid,
    opened,
    onClose,
}) => {
    const { action } = useSyncModal();
    const [searchQuery, setSearchQuery] = useState<string>();
    const {
        data: schedulers,
        isInitialLoading,
        error,
    } = useSqlChartSchedulers(projectUuid, savedSqlUuid);

    const gsheetsSchedulers = useMemo(
        () =>
            schedulers?.filter(
                (s) =>
                    s.format === SchedulerFormat.GSHEETS &&
                    (!searchQuery ||
                        s.name
                            .toLowerCase()
                            .includes(searchQuery.toLowerCase())),
            ) ?? [],
        [schedulers, searchQuery],
    );

    if (action === SyncModalAction.VIEW || action === SyncModalAction.DELETE) {
        return (
            <>
                <SyncModalView
                    projectUuid={projectUuid}
                    schedulers={gsheetsSchedulers}
                    opened={opened}
                    loading={isInitialLoading}
                    error={error}
                    searchQuery={searchQuery}
                    onSearchQueryChange={setSearchQuery}
                    resourceLabel="chart"
                    onClose={onClose}
                />
                {action === SyncModalAction.DELETE && <SyncModalDelete />}
            </>
        );
    }

    if (action === SyncModalAction.CREATE || action === SyncModalAction.EDIT) {
        return (
            <SyncModalCreateOrEdit
                resource={{ type: 'sqlChart', projectUuid, savedSqlUuid }}
                opened={opened}
                onClose={onClose}
            />
        );
    }

    return null;
};

export const SqlChartSyncModal: FC<
    Props & { initialSchedulerUuid?: string }
> = ({ initialSchedulerUuid, ...props }) => (
    <SyncModalProvider initialSchedulerUuid={initialSchedulerUuid}>
        <SqlChartSyncModalContent {...props} />
    </SyncModalProvider>
);
