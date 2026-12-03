import {
    assertUnreachable,
    getTotalFilterRules,
    isChartScheduler,
    isSchedulerGsheetsOptions,
    SchedulerFormat,
} from '@lightdash/common';
import { useCallback, useEffect } from 'react';
import { useAppSchedulerCreateMutation } from '../../../features/scheduler/hooks/useAppSchedulers';
import { useChartSchedulerCreateMutation } from '../../../features/scheduler/hooks/useChartSchedulers';
import { useScheduler } from '../../../features/scheduler/hooks/useScheduler';
import { useSchedulersUpdateMutation } from '../../../features/scheduler/hooks/useSchedulersUpdateMutation';
import { isInvalidCronExpression } from '../../../utils/fieldValidators';
import { getChartSchedulerRequiredFiltersWithoutValues } from '../../scheduler/utils/filterRequirements';
import {
    DEFAULT_VALUES,
    useSyncModalForm as useSyncModalFormInstance,
    type SyncModalFormValues,
} from '../components/syncModalFormContext';
import { useSqlChartSchedulerCreateMutation } from '../hooks/useSqlChartSchedulers';
import { SyncModalAction } from '../providers/types';
import { useSyncModal } from '../providers/useSyncModal';
import { type SyncResource } from '../types';

export const useSyncModalForm = (resource: SyncResource) => {
    const {
        action,
        setAction,
        setSearchQuery,
        setCurrentSchedulerUuid,
        currentSchedulerUuid,
    } = useSyncModal();

    const isEditing = action === SyncModalAction.EDIT;
    const {
        data: schedulerData,
        isInitialLoading: isLoadingSchedulerData,
        isError: isSchedulerError,
        error: schedulerError,
    } = useScheduler(currentSchedulerUuid ?? '', {
        enabled: !!currentSchedulerUuid && isEditing,
    });

    const {
        mutate: updateChartSync,
        isLoading: isUpdateChartSyncLoading,
        isSuccess: isUpdateChartSyncSuccess,
    } = useSchedulersUpdateMutation(currentSchedulerUuid ?? '');
    // All three mutation hooks are called unconditionally (rules of hooks) —
    // only the one matching `resource.type` is ever invoked.
    const chartSchedulerMutation = useChartSchedulerCreateMutation();
    const sqlChartSchedulerMutation = useSqlChartSchedulerCreateMutation(
        resource.type === 'sqlChart' ? resource.projectUuid : undefined,
    );
    const appSchedulerMutation = useAppSchedulerCreateMutation(
        resource.type === 'app' ? resource.projectUuid : '',
    );
    const createMutation = (() => {
        switch (resource.type) {
            case 'chart':
                return chartSchedulerMutation;
            case 'sqlChart':
                return sqlChartSchedulerMutation;
            case 'app':
                return appSchedulerMutation;
            default:
                return assertUnreachable(
                    resource,
                    `Unknown sync resource type`,
                );
        }
    })();
    const {
        data: createdSync,
        mutate: createChartSync,
        isLoading: isCreateChartSyncLoading,
        isSuccess: isCreateChartSyncSuccess,
    } = createMutation;

    const isLoading = isCreateChartSyncLoading || isUpdateChartSyncLoading;
    const isSuccess = isCreateChartSyncSuccess || isUpdateChartSyncSuccess;

    const savedFilters =
        resource.type === 'chart' &&
        schedulerData &&
        isChartScheduler(schedulerData)
            ? schedulerData.filters
            : undefined;
    const chartFilters =
        resource.type === 'chart'
            ? resource.chart.metricQuery.filters
            : undefined;

    const form = useSyncModalFormInstance({
        initialValues: DEFAULT_VALUES,
        validate: {
            name: (value) => (value.length > 0 ? null : 'Name is required'),
            cron: (value) => isInvalidCronExpression('Cron expression')(value),
            chartFilters: (value, values) =>
                values.customizeFilters &&
                getChartSchedulerRequiredFiltersWithoutValues(
                    chartFilters,
                    value,
                ).length > 0
                    ? 'Required filters must have values'
                    : null,
            options: {
                tabName: (value, values) => {
                    if (values.saveInNewTab) {
                        if (!value) return 'Tab name is required';
                        if (value.toLowerCase() === 'metadata') {
                            return 'Tab name cannot be "metadata"';
                        }
                    }
                    return null;
                },
            },
        },
    });

    useEffect(() => {
        if (schedulerData && isEditing) {
            form.setValues({
                name: schedulerData.name,
                cron: schedulerData.cron,
                timezone: schedulerData.timezone || undefined,
                options: {
                    gdriveId: isSchedulerGsheetsOptions(schedulerData.options)
                        ? schedulerData.options.gdriveId
                        : '',
                    gdriveName: isSchedulerGsheetsOptions(schedulerData.options)
                        ? schedulerData.options.gdriveName
                        : '',
                    gdriveOrganizationName: isSchedulerGsheetsOptions(
                        schedulerData.options,
                    )
                        ? schedulerData.options.gdriveOrganizationName || ''
                        : '',
                    url: isSchedulerGsheetsOptions(schedulerData.options)
                        ? schedulerData.options.url
                        : '',
                    tabName: isSchedulerGsheetsOptions(schedulerData.options)
                        ? schedulerData.options.tabName || ''
                        : '',
                },
                saveInNewTab:
                    isSchedulerGsheetsOptions(schedulerData.options) &&
                    !!schedulerData.options.tabName,
                showFilters:
                    isSchedulerGsheetsOptions(schedulerData.options) &&
                    schedulerData.options.showFilters === true,
                useCachedResults: schedulerData.useCachedResults === true,
                chartFilters: savedFilters,
                customizeFilters:
                    !!savedFilters &&
                    getTotalFilterRules(savedFilters).length > 0,
            });
            form.resetDirty();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isEditing, schedulerData, savedFilters]);

    const handleSubmit = useCallback(
        (values: SyncModalFormValues) => {
            const defaultNewSchedulerValues = {
                format: SchedulerFormat.GSHEETS,
                enabled: isEditing ? (schedulerData?.enabled ?? true) : true,
                targets: [],
                // TODO: Related to scheduled deliveries, not syncs. Irrelevant.
                includeLinks: false,
                plainTextEmail: false,
                appUuid: null,
                appName: null,
            };

            const payload = {
                name: values.name,
                cron: values.cron,
                timezone: values.timezone || undefined,
                ...defaultNewSchedulerValues,
                useCachedResults: values.useCachedResults,
                ...(resource.type === 'chart' &&
                values.customizeFilters &&
                values.chartFilters &&
                getTotalFilterRules(values.chartFilters).length > 0
                    ? { filters: values.chartFilters }
                    : {}),
                options: {
                    ...values.options,
                    tabName: values.saveInNewTab
                        ? values.options.tabName
                        : undefined,
                    ...(values.showFilters ? { showFilters: true } : {}),
                },
            };

            if (isEditing) {
                updateChartSync(payload);
                return;
            }

            const resourceUuid = (() => {
                switch (resource.type) {
                    case 'chart':
                        return resource.chart.uuid;
                    case 'sqlChart':
                        return resource.savedSqlUuid;
                    case 'app':
                        return resource.appUuid;
                    default:
                        return assertUnreachable(
                            resource,
                            `Unknown sync resource type`,
                        );
                }
            })();

            createChartSync({ resourceUuid, data: payload });
        },
        [
            resource,
            createChartSync,
            isEditing,
            schedulerData?.enabled,
            updateChartSync,
        ],
    );

    useEffect(() => {
        if (isSuccess) {
            if (createdSync) setCurrentSchedulerUuid(createdSync.schedulerUuid);
            setSearchQuery(undefined);
            form.reset();
            setAction(SyncModalAction.VIEW);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        isSuccess,
        createdSync,
        setAction,
        setSearchQuery,
        setCurrentSchedulerUuid,
    ]);

    return {
        form,
        savedScheduler: isEditing ? schedulerData : undefined,
        handleSubmit,
        isLoading,
        isEditing,
        isLoadingSchedulerData,
        savedFilters,
        filtersWithUnmetRequirements: form.values.customizeFilters
            ? getChartSchedulerRequiredFiltersWithoutValues(
                  chartFilters,
                  form.values.chartFilters,
              )
            : [],
        isSchedulerError,
        schedulerError,
    };
};
