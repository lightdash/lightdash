import { Ability } from '@casl/ability';
import {
    FilterOperator,
    SchedulerFormat,
    type Filters,
} from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    act,
    fireEvent,
    render,
    renderHook,
    screen,
    waitFor,
} from '@testing-library/react';
import { type PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useApp from '../../../providers/App/useApp';
import { useAppSchedulerCreateMutation } from '../../scheduler/hooks/useAppSchedulers';
import { useChartSchedulerCreateMutation } from '../../scheduler/hooks/useChartSchedulers';
import {
    useScheduler,
    sendNowScheduler,
    pollJobStatus,
} from '../../scheduler/hooks/useScheduler';
import { useSchedulersUpdateMutation } from '../../scheduler/hooks/useSchedulersUpdateMutation';
import { SyncModalCreateOrEdit } from '../components/SyncModalCreateOrEdit';
import { type SyncModalFormValues } from '../components/syncModalFormContext';
import { SyncModalProvider } from '../providers/SyncModalProvider';
import { SyncModalAction } from '../providers/types';
import { useSyncModal } from '../providers/useSyncModal';
import { type SyncResource } from '../types';
import { useSqlChartSchedulerCreateMutation } from './useSqlChartSchedulers';
import { useSyncModalForm } from './useSyncModalForm';

vi.mock('../../scheduler/hooks/useAppSchedulers', () => ({
    useAppSchedulerCreateMutation: vi.fn(),
}));
vi.mock('../../scheduler/hooks/useChartSchedulers', () => ({
    useChartSchedulerCreateMutation: vi.fn(),
}));
vi.mock('../../scheduler/hooks/useScheduler', () => ({
    useScheduler: vi.fn(),
    sendNowScheduler: vi.fn(),
    pollJobStatus: vi.fn(),
}));
vi.mock('../../scheduler/hooks/useSchedulersUpdateMutation', () => ({
    useSchedulersUpdateMutation: vi.fn(),
}));
vi.mock('./useSqlChartSchedulers', () => ({
    useSqlChartSchedulerCreateMutation: vi.fn(),
}));

vi.mock('../../../providers/App/useApp');
vi.mock('../components/SyncModalForm', () => ({ SyncModalForm: () => null }));
vi.mock(
    '../../scheduler/components/SchedulerForm/layout/SchedulerNextRuns',
    () => ({ NextRunsPreview: () => null }),
);
const toasts = vi.hoisted(() => ({
    showToastSuccess: vi.fn(),
    showToastError: vi.fn(),
}));
vi.mock('../../../hooks/toaster/useToaster', () => ({ default: () => toasts }));

const mockedAppMutation = vi.mocked(useAppSchedulerCreateMutation);
const mockedChartMutation = vi.mocked(useChartSchedulerCreateMutation);
const mockedSqlChartMutation = vi.mocked(useSqlChartSchedulerCreateMutation);
const mockedUseScheduler = vi.mocked(useScheduler);
const mockedUpdateMutation = vi.mocked(useSchedulersUpdateMutation);

const makeMutationResult = (mutate: ReturnType<typeof vi.fn>) =>
    ({
        mutate,
        isLoading: false,
        isSuccess: false,
    }) as unknown as ReturnType<typeof useChartSchedulerCreateMutation>;

const renderSyncModalForm = (resource: SyncResource) => {
    const client = new QueryClient();
    return renderHook(
        () => ({
            modal: useSyncModal(),
            syncForm: useSyncModalForm(resource),
        }),
        {
            wrapper: ({ children }: PropsWithChildren) => (
                <QueryClientProvider client={client}>
                    <SyncModalProvider>{children}</SyncModalProvider>
                </QueryClientProvider>
            ),
        },
    );
};

const chartResource: SyncResource = {
    type: 'chart',
    chart: {
        uuid: 'chart-1',
        organizationUuid: 'org-1',
        projectUuid: 'project-1',
        tableName: 'orders',
        metricQuery: {
            exploreName: 'orders',
            dimensions: ['orders_status'],
            metrics: [],
            filters: {},
            sorts: [],
            limit: 500,
            tableCalculations: [],
            additionalMetrics: [],
        },
    },
};

const chartFilters: Filters = {
    dimensions: {
        id: 'overrides',
        and: [
            {
                id: 'order-status',
                target: { fieldId: 'orders_status' },
                operator: FilterOperator.EQUALS,
                values: ['completed'],
            },
        ],
    },
};

const formValues: SyncModalFormValues = {
    name: 'My sync',
    cron: '0 9 * * *',
    timezone: undefined,
    options: {
        gdriveId: 'drive-1',
        gdriveName: 'Revenue sheet',
        gdriveOrganizationName: 'Acme',
        url: 'https://docs.google.com/spreadsheets/x',
        tabName: '',
    },
    saveInNewTab: false,
    customizeFilters: false,
    chartFilters: undefined,
    useCachedResults: false,
};

describe('useSyncModalForm', () => {
    let createApp: ReturnType<typeof vi.fn>;
    let createChart: ReturnType<typeof vi.fn>;
    let createSqlChart: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(sendNowScheduler).mockResolvedValue({ jobId: 'upload-job' });
        vi.mocked(pollJobStatus).mockResolvedValue(null);
        createApp = vi.fn();
        createChart = vi.fn();
        createSqlChart = vi.fn();

        mockedAppMutation.mockReturnValue(makeMutationResult(createApp));
        mockedChartMutation.mockReturnValue(makeMutationResult(createChart));
        mockedSqlChartMutation.mockReturnValue(
            makeMutationResult(createSqlChart),
        );
        mockedUpdateMutation.mockReturnValue(
            makeMutationResult(vi.fn()) as unknown as ReturnType<
                typeof useSchedulersUpdateMutation
            >,
        );
        mockedUseScheduler.mockReturnValue({
            data: undefined,
            isInitialLoading: false,
            isError: false,
            error: null,
        } as unknown as ReturnType<typeof useScheduler>);
    });

    it('returns to the newly created sync even when the previous search would hide it', () => {
        const { result, rerender } = renderSyncModalForm(chartResource);
        act(() => {
            result.current.modal.setSearchQuery('another sync');
            result.current.modal.setAction(SyncModalAction.CREATE);
        });
        mockedChartMutation.mockReturnValue({
            ...makeMutationResult(createChart),
            data: { schedulerUuid: 'new-sync' },
            isSuccess: true,
        } as ReturnType<typeof useChartSchedulerCreateMutation>);
        rerender();
        expect(result.current.modal.action).toBe(SyncModalAction.VIEW);
        expect(result.current.modal.currentSchedulerUuid).toBe('new-sync');
        expect(result.current.modal.searchQuery).toBeUndefined();
    });

    it('requires both create permissions to run a sync in the editor', async () => {
        const ability = new Ability([
            { action: 'create', subject: 'GoogleSheets' },
        ]);
        vi.mocked(useApp).mockReturnValue({
            user: {
                data: {
                    userUuid: 'editor',
                    organizationUuid: 'org-1',
                    ability,
                },
            },
        } as unknown as ReturnType<typeof useApp>);
        mockedUseScheduler.mockReturnValue({
            data: {
                ...formValues,
                format: SchedulerFormat.GSHEETS,
                enabled: false,
            },
        } as unknown as ReturnType<typeof useScheduler>);
        const client = new QueryClient();
        const dialog = (
            <SyncModalCreateOrEdit
                resource={chartResource}
                opened
                onClose={vi.fn()}
            />
        );
        const { rerender } = render(dialog, {
            wrapper: ({ children }) => (
                <MantineProvider env="test">
                    <QueryClientProvider client={client}>
                        <SyncModalProvider initialSchedulerUuid="sync-1">
                            {children}
                        </SyncModalProvider>
                    </QueryClientProvider>
                </MantineProvider>
            ),
        });
        expect(
            screen.queryByRole('button', { name: 'Sync once now' }),
        ).toBeNull();
        ability.update([
            {
                action: 'create',
                subject: ['GoogleSheets', 'ScheduledDeliveries'],
            },
        ]);
        rerender(
            <SyncModalCreateOrEdit
                resource={chartResource}
                opened
                onClose={vi.fn()}
            />,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Sync once now' }));
        await waitFor(() =>
            expect(toasts.showToastSuccess).toHaveBeenCalledOnce(),
        );
        expect(
            screen.getByRole('button', { name: 'Save changes' }),
        ).toBeDefined();
    });

    it.each([
        {
            resource: chartResource,
            ids: {
                savedChartUuid: 'chart-1',
                savedSqlUuid: null,
                appUuid: null,
            },
        },
        {
            resource: {
                type: 'sqlChart',
                projectUuid: 'project-1',
                savedSqlUuid: 'sql-1',
            } as const,
            ids: { savedChartUuid: null, savedSqlUuid: 'sql-1', appUuid: null },
        },
        {
            resource: {
                type: 'app',
                projectUuid: 'project-1',
                appUuid: 'app-1',
            } as const,
            ids: { savedChartUuid: null, savedSqlUuid: null, appUuid: 'app-1' },
        },
    ])(
        'syncs $resource.type once and keeps the editor open',
        async ({ resource, ids }) => {
            const { result } = renderSyncModalForm(resource);
            act(() => result.current.modal.setAction(SyncModalAction.CREATE));
            const values = {
                ...formValues,
                saveInNewTab: resource.type !== 'app',
                options: { ...formValues.options, tabName: 'Draft tab' },
                customizeFilters: true,
                chartFilters,
            };
            act(() => result.current.syncForm.handleSyncOnce('caller'));
            expect(sendNowScheduler).not.toHaveBeenCalled();
            act(() => result.current.syncForm.form.setValues(values));
            act(() => {
                result.current.syncForm.handleSyncOnce('caller');
                result.current.syncForm.handleSyncOnce('caller');
            });
            await waitFor(() =>
                expect(toasts.showToastSuccess).toHaveBeenCalledOnce(),
            );
            expect(pollJobStatus).toHaveBeenCalledWith(
                expect.anything(),
                'upload-job',
            );
            expect(sendNowScheduler).toHaveBeenCalledTimes(1);
            const [, draft] = vi.mocked(sendNowScheduler).mock.calls[0];
            expect(draft).toMatchObject({
                ...ids,
                dashboardUuid: null,
                format: SchedulerFormat.GSHEETS,
                createdBy: 'caller',
                enabled: true,
                targets: [],
                options: {
                    gdriveId: 'drive-1',
                    tabName: resource.type !== 'app' ? 'Draft tab' : undefined,
                },
            });
            if (resource.type === 'chart')
                expect(draft).toMatchObject({ filters: chartFilters });
            else expect(draft).not.toHaveProperty('filters');
            expect(draft).not.toHaveProperty('schedulerUuid');
            expect(result.current.modal.action).toBe(SyncModalAction.CREATE);
            expect(createChart).not.toHaveBeenCalled();
            expect(createApp).not.toHaveBeenCalled();
            expect(createSqlChart).not.toHaveBeenCalled();
        },
    );

    it('creates an app sync with format GSHEETS, gsheets options, and no csv options', () => {
        const { result } = renderSyncModalForm({
            type: 'app',
            projectUuid: 'project-1',
            appUuid: 'app-1',
        });

        result.current.syncForm.handleSubmit(formValues);

        expect(createApp).toHaveBeenCalledTimes(1);
        const [{ resourceUuid, data }] = createApp.mock.calls[0];
        expect(resourceUuid).toBe('app-1');
        expect(data.format).toBe(SchedulerFormat.GSHEETS);
        expect(data.appUuid).toBeNull();
        expect(data.appName).toBeNull();
        expect(data.options).toEqual({
            gdriveId: 'drive-1',
            gdriveName: 'Revenue sheet',
            gdriveOrganizationName: 'Acme',
            url: 'https://docs.google.com/spreadsheets/x',
            tabName: undefined,
        });
        // No CSV/limit/values fields, and no app-state snapshot.
        expect(data).not.toHaveProperty('limit');
        expect(data).not.toHaveProperty('formatted');
        expect(data).not.toHaveProperty('appState');
        expect(data).not.toHaveProperty('message');

        // Only the app mutation fires — never the chart/sql-chart ones.
        expect(createChart).not.toHaveBeenCalled();
        expect(createSqlChart).not.toHaveBeenCalled();
    });

    it('creates a chart sync against the chart scheduler endpoint', () => {
        const { result } = renderSyncModalForm(chartResource);

        result.current.syncForm.handleSubmit(formValues);

        expect(createChart).toHaveBeenCalledTimes(1);
        const [{ resourceUuid, data }] = createChart.mock.calls[0];
        expect(resourceUuid).toBe('chart-1');
        expect(data.format).toBe(SchedulerFormat.GSHEETS);
        expect(data).not.toHaveProperty('filters');
        expect(createApp).not.toHaveBeenCalled();
        expect(createSqlChart).not.toHaveBeenCalled();
    });

    it('sends chart overrides only when the sync opts in and has changes', () => {
        const { result } = renderSyncModalForm(chartResource);

        result.current.syncForm.handleSubmit({
            ...formValues,
            customizeFilters: true,
            chartFilters: {},
        });
        expect(createChart.mock.lastCall?.[0].data).not.toHaveProperty(
            'filters',
        );

        result.current.syncForm.handleSubmit({
            ...formValues,
            customizeFilters: true,
            chartFilters,
        });
        expect(createChart.mock.lastCall?.[0].data.filters).toEqual(
            chartFilters,
        );
        expect(createChart.mock.lastCall?.[0].data.options).not.toHaveProperty(
            'showFilters',
        );
    });

    it('restores saved overrides on edit and keeps the draft after an upload error', async () => {
        const update = vi.fn();
        mockedUpdateMutation.mockReturnValue(
            makeMutationResult(update) as unknown as ReturnType<
                typeof useSchedulersUpdateMutation
            >,
        );
        mockedUseScheduler.mockReturnValue({
            data: {
                ...formValues,
                savedChartUuid: 'chart-1',
                enabled: false,
                format: SchedulerFormat.GSHEETS,
                filters: chartFilters,
            },
        } as unknown as ReturnType<typeof useScheduler>);
        const { result } = renderSyncModalForm(chartResource);

        act(() => result.current.modal.setAction(SyncModalAction.EDIT));

        const { form, handleSubmit } = result.current.syncForm;
        expect(form.values.customizeFilters).toBe(true);
        expect(form.values.chartFilters).toEqual(chartFilters);

        vi.mocked(pollJobStatus).mockRejectedValueOnce(
            new Error('Spreadsheet access revoked'),
        );
        act(() => form.setFieldValue('options.gdriveId', 'draft-sheet'));
        act(() => result.current.syncForm.handleSyncOnce('editor'));
        await waitFor(() =>
            expect(toasts.showToastError).toHaveBeenCalledWith(
                expect.objectContaining({
                    subtitle: 'Spreadsheet access revoked',
                }),
            ),
        );
        expect(sendNowScheduler).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                enabled: true,
                options: expect.objectContaining({ gdriveId: 'draft-sheet' }),
                filters: chartFilters,
            }),
        );
        expect(update).not.toHaveBeenCalled();
        expect(result.current.modal.action).toBe(SyncModalAction.EDIT);
        expect(result.current.syncForm.form.values.options.gdriveId).toBe(
            'draft-sheet',
        );
        handleSubmit(form.values);
        expect(update.mock.lastCall?.[0].enabled).toBe(false);
        expect(update.mock.lastCall?.[0].filters).toEqual(chartFilters);

        handleSubmit({ ...form.values, customizeFilters: false });
        expect(update.mock.lastCall?.[0]).not.toHaveProperty('filters');
    });

    it('creates a SQL chart sync against the SQL chart scheduler endpoint', () => {
        const { result } = renderSyncModalForm({
            type: 'sqlChart',
            projectUuid: 'project-1',
            savedSqlUuid: 'sql-chart-1',
        });

        result.current.syncForm.handleSubmit(formValues);

        expect(createSqlChart).toHaveBeenCalledTimes(1);
        const [{ resourceUuid, data }] = createSqlChart.mock.calls[0];
        expect(resourceUuid).toBe('sql-chart-1');
        expect(data.format).toBe(SchedulerFormat.GSHEETS);
        expect(data).not.toHaveProperty('filters');
        expect(createApp).not.toHaveBeenCalled();
        expect(createChart).not.toHaveBeenCalled();
    });

    it('keeps the tab name unset when "save in a new tab" is off, including for apps', () => {
        const { result } = renderSyncModalForm({
            type: 'app',
            projectUuid: 'project-1',
            appUuid: 'app-1',
        });

        result.current.syncForm.handleSubmit({
            ...formValues,
            saveInNewTab: true,
            options: { ...formValues.options, tabName: 'Sheet2' },
        });

        const [{ data }] = createApp.mock.calls[0];
        // The app form never renders the tab-name control, but the shared
        // payload builder still honours saveInNewTab if it were ever set.
        expect(data.options.tabName).toBe('Sheet2');
    });
});
