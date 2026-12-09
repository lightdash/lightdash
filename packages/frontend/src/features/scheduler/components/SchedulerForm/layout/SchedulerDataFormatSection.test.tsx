import {
    ChartType,
    SchedulerFormat,
    XlsxExportContent,
    type AppScheduler,
    type Dashboard,
    type DashboardFilterRule,
    type SavedChart,
    type SchedulerAndTargets,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type FC, type MutableRefObject, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../../../testing/testUtils';
import { Limit, Values } from '../../types';
import {
    DEFAULT_VALUES,
    getFormValuesFromScheduler,
    SchedulerFormProvider,
    useSchedulerForm,
    type SchedulerFormValues,
} from '../schedulerFormContext';
import { SchedulerDataFormatSection } from './SchedulerDataFormatSection';

type SchedulerForm = ReturnType<typeof useSchedulerForm>;

const health = vi.hoisted(() => ({
    hasHeadlessBrowser: true,
}));

const resultsCache = vi.hoisted(() => ({ enabled: true }));

vi.mock('../../../../../hooks/useProjectResultsCacheSettings', () => ({
    useIsResultsCacheEnabled: vi.fn(() => resultsCache.enabled),
}));

vi.mock('../../../../../hooks/health/useHealth', () => ({
    default: vi.fn(() => ({
        data: {
            hasHeadlessBrowser: health.hasHeadlessBrowser,
            query: { csvCellsLimit: 100000 },
        },
    })),
}));

const appPdfExport = vi.hoisted(() => ({
    value: null as boolean | null,
}));

vi.mock('../../../../apps/hooks/useGetApp', () => ({
    useGetApp: vi.fn(() => ({
        data: {
            pages: [{ latestReadyVersionHasPdfExport: appPdfExport.value }],
        },
    })),
}));

vi.mock('../../../../../hooks/useProjectUuid', () => ({
    useProjectUuid: vi.fn(() => 'project-uuid'),
}));

vi.mock('../SchedulerFormFiltersTab', () => ({
    SchedulerFormFiltersTab: ({
        filtersWithUnmetRequirements,
    }: {
        filtersWithUnmetRequirements: DashboardFilterRule[];
    }) => (
        <div data-testid="scheduler-filter-warnings">
            {filtersWithUnmetRequirements.map((filter) => filter.id).join(',')}
        </div>
    ),
}));

vi.mock('../SchedulerFormChartFilterOverridesTab', () => ({
    SchedulerFormChartFilterOverridesTab: () => null,
}));

vi.mock('../SchedulerFormParametersTab', () => ({
    SchedulerFormParametersTab: vi.fn(() => null),
}));

const FormWrapper: FC<{
    initialValues: SchedulerFormValues;
    formRef?: MutableRefObject<SchedulerForm | null>;
    children: ReactNode;
}> = ({ initialValues, formRef, children }) => {
    const form = useSchedulerForm({ initialValues });
    if (formRef) formRef.current = form;
    return (
        <SchedulerFormProvider form={form}>{children}</SchedulerFormProvider>
    );
};

const renderSection = (
    props: Partial<
        React.ComponentProps<typeof SchedulerDataFormatSection>
    > = {},
    initialValues: SchedulerFormValues = DEFAULT_VALUES,
    formRef?: MutableRefObject<SchedulerForm | null>,
) =>
    renderWithProviders(
        <FormWrapper initialValues={initialValues} formRef={formRef}>
            <SchedulerDataFormatSection
                dashboard={undefined}
                savedSchedulerData={undefined}
                isApp
                appUuid="app-uuid"
                currentAppState={null}
                isDashboardTabsAvailable={false}
                loading={false}
                unmetFilterRequirements={[]}
                filtersWithUnmetRequirements={[]}
                {...props}
            />
        </FormWrapper>,
    );

const savedCsvAppScheduler: SchedulerAndTargets = {
    schedulerUuid: 'scheduler-uuid',
    slug: 'app-delivery',
    name: 'App delivery',
    createdAt: new Date(),
    updatedAt: new Date(),
    createdBy: 'user-uuid',
    createdByName: 'User',
    format: SchedulerFormat.CSV,
    cron: '0 9 * * 1',
    savedChartUuid: null,
    savedChartName: null,
    dashboardUuid: null,
    dashboardName: null,
    savedSqlUuid: null,
    savedSqlName: null,
    appUuid: 'app-uuid',
    appName: 'App',
    options: { formatted: true, limit: 'table' },
    enabled: true,
    includeLinks: true,
    targets: [],
} as AppScheduler & { targets: [] };

describe('SchedulerDataFormatSection - app formats', () => {
    afterEach(() => {
        health.hasHeadlessBrowser = true;
    });

    // The Image segment is greyed out for apps too, so the hint that explains
    // why has to show there as well.
    it.each([true, false])(
        'explains the disabled image option when the headless browser is off (isApp: %s)',
        (isApp) => {
            health.hasHeadlessBrowser = false;
            renderSection({
                isApp,
                appUuid: isApp ? 'app-uuid' : undefined,
                capturedQueryCount: 3,
            });

            expect(screen.getByRole('radio', { name: 'Image' })).toBeDisabled();
            expect(
                screen.getByRole('link', { name: 'headless browser' }),
            ).toBeInTheDocument();
        },
    );

    it('shows csv/xlsx/image/pdf and the query-count caption when the app has captured queries', () => {
        renderSection({ capturedQueryCount: 3 });

        expect(screen.getByRole('radio', { name: '.csv' })).toBeEnabled();
        expect(screen.getByRole('radio', { name: '.xlsx' })).toBeEnabled();
        expect(screen.getByRole('radio', { name: 'Image' })).toBeVisible();
        expect(screen.getByRole('radio', { name: 'PDF' })).toBeVisible();
        expect(
            screen.getByText(
                '3 data queries detected in the current view — each query becomes a file',
            ),
        ).toBeInTheDocument();
    });

    // "Each query becomes a file" is only true for the tabular formats —
    // image and pdf deliveries produce a single file.
    it('disables PDF and says how to add one when the app has no PDF export', () => {
        appPdfExport.value = false;
        try {
            renderSection();
            expect(screen.getByRole('radio', { name: 'PDF' })).toBeDisabled();
            expect(
                screen.getByText(/Ask the app builder to add a PDF export/),
            ).toBeVisible();
        } finally {
            appPdfExport.value = null;
        }
    });

    it('keeps PDF available when the app registers a PDF export or the scan is unknown', () => {
        for (const value of [true, null]) {
            appPdfExport.value = value;
            const { unmount } = renderSection();
            expect(screen.getByRole('radio', { name: 'PDF' })).toBeEnabled();
            expect(
                screen.queryByText(/Ask the app builder to add a PDF export/),
            ).not.toBeInTheDocument();
            unmount();
        }
        appPdfExport.value = null;
    });

    it('hides the query-count caption for pdf and image formats', () => {
        for (const format of [SchedulerFormat.PDF, SchedulerFormat.IMAGE]) {
            const { unmount } = renderSection(
                { capturedQueryCount: 3 },
                { ...DEFAULT_VALUES, format },
            );
            expect(
                screen.queryByText(/each query becomes a file/),
            ).not.toBeInTheDocument();
            unmount();
        }
    });

    it('uses singular copy for exactly one captured query', () => {
        renderSection({ capturedQueryCount: 1 });

        expect(
            screen.getByText(
                '1 data query detected in the current view — it becomes a file',
            ),
        ).toBeInTheDocument();
    });

    // Data formats deliver every tab's data on wired apps, so the app-state
    // copy must not promise a state-restricted render outside Image.
    it('describes app state per format: WYSIWYG for image, filters-only for data', () => {
        const stateProps = {
            capturedQueryCount: 3,
            currentAppState: { slide: 9 },
        };

        const { unmount } = renderSection(stateProps, {
            ...DEFAULT_VALUES,
            format: SchedulerFormat.CSV,
        });
        expect(
            screen.getByText(/Filters and selections in this state/),
        ).toBeInTheDocument();
        unmount();

        renderSection(stateProps, {
            ...DEFAULT_VALUES,
            format: SchedulerFormat.IMAGE,
        });
        expect(
            screen.getByText(/renders the app with this state applied/),
        ).toBeInTheDocument();
    });

    // The interactive count is advisory: a delivery-wired app can capture
    // queries the current view never ran, so zero must not lock data formats.
    it('keeps csv/xlsx enabled and warns when the current view ran no data queries', () => {
        renderSection({ capturedQueryCount: 0 });

        expect(screen.getByRole('radio', { name: '.csv' })).toBeEnabled();
        expect(screen.getByRole('radio', { name: '.xlsx' })).toBeEnabled();
        expect(
            screen.getByText(
                'No data queries detected in the current view. Apps set up for full-data deliveries may still capture data — if none runs, the delivery fails.',
            ),
        ).toBeInTheDocument();
    });

    it('preserves and enables a saved csv format when editing without a live query count', () => {
        renderSection(
            {
                savedSchedulerData: savedCsvAppScheduler,
                capturedQueryCount: undefined,
            },
            getFormValuesFromScheduler(savedCsvAppScheduler),
        );

        const csvRadio = screen.getByRole('radio', { name: '.csv' });
        expect(csvRadio).toBeEnabled();
        expect(csvRadio).toBeChecked();
    });

    it('shows only the table/all limit options for apps, no Custom', () => {
        renderSection(
            { capturedQueryCount: 3 },
            { ...DEFAULT_VALUES, format: SchedulerFormat.CSV },
        );

        expect(screen.getByText('Limit')).toBeInTheDocument();
        expect(
            screen.getByRole('radio', { name: 'Results in Table' }),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('radio', { name: 'All Results' }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('radio', { name: 'Custom...' }),
        ).not.toBeInTheDocument();
    });

    it('defaults the app limit control to table', () => {
        renderSection(
            { capturedQueryCount: 3 },
            { ...DEFAULT_VALUES, format: SchedulerFormat.CSV },
        );

        expect(
            screen.getByRole('radio', { name: 'Results in Table' }),
        ).toBeChecked();
    });

    it('hints that limit-hit queries are re-run unbounded when All Results is selected for an app', async () => {
        const user = userEvent.setup();
        renderSection(
            { capturedQueryCount: 3 },
            { ...DEFAULT_VALUES, format: SchedulerFormat.CSV },
        );

        expect(
            screen.queryByText(/re-run without a limit at delivery time/i),
        ).not.toBeInTheDocument();

        await user.click(screen.getByRole('radio', { name: 'All Results' }));

        expect(
            screen.getByText(/re-run without a limit at delivery time/i),
        ).toBeInTheDocument();
    });

    it('round-trips a saved app scheduler with limit "all"', () => {
        const savedWithAllLimit: SchedulerAndTargets = {
            ...savedCsvAppScheduler,
            options: { formatted: true, limit: 'all' },
        };

        renderSection(
            {
                savedSchedulerData: savedWithAllLimit,
                capturedQueryCount: undefined,
            },
            getFormValuesFromScheduler(savedWithAllLimit),
        );

        expect(
            screen.getByRole('radio', { name: 'All Results' }),
        ).toBeChecked();
    });

    it('shows the row-limit control for non-app deliveries', () => {
        renderSection(
            { isApp: false, appUuid: undefined, capturedQueryCount: 3 },
            { ...DEFAULT_VALUES, format: SchedulerFormat.CSV },
        );

        expect(screen.getByText('Limit')).toBeInTheDocument();
        expect(
            screen.getByRole('radio', { name: 'Custom...' }),
        ).toBeInTheDocument();
    });

    it('passes the shared scoped requirements to the filter warnings', () => {
        const requiredFilter = { id: 'required' } as DashboardFilterRule;
        const dashboard = {
            tabs: [{ uuid: 'tab-1' }, { uuid: 'tab-2' }],
        } as Dashboard;

        renderSection({
            dashboard,
            isApp: false,
            isDashboardTabsAvailable: true,
            unmetFilterRequirements: [
                { type: 'single', filter: requiredFilter },
            ],
            filtersWithUnmetRequirements: [requiredFilter],
        });

        expect(
            screen.getByTestId('scheduler-filter-warnings'),
        ).toHaveTextContent('required');
    });

    describe('format-switch side effect', () => {
        const createFormRef = (): MutableRefObject<SchedulerForm | null> => ({
            current: null,
        });

        // Deliberately NOT the app-legal csv shape (formatted/limit differ
        // from DEFAULT_VALUES.options) — otherwise a no-op switch handler
        // would pass these assertions by coincidence.
        const nonLegalCsvOptions: SchedulerFormValues['options'] = {
            ...DEFAULT_VALUES.options,
            formatted: Values.RAW,
            limit: Limit.ALL,
        };

        it('sets options to the only backend-legal csv shape when switched to csv', async () => {
            const formRef = createFormRef();
            const user = userEvent.setup();
            renderSection(
                { capturedQueryCount: 3 },
                {
                    ...DEFAULT_VALUES,
                    format: SchedulerFormat.IMAGE,
                    options: nonLegalCsvOptions,
                },
                formRef,
            );

            await user.click(screen.getByRole('radio', { name: '.csv' }));

            expect(formRef.current?.values.format).toBe(SchedulerFormat.CSV);
            // Full-object equality (not toMatchObject): a handler that drops
            // customLimit/exportPivotedData/xlsxFileLayout etc. from the
            // spread must fail this, not just the two fields the switch cares
            // about. nonLegalCsvOptions only perturbs formatted/limit, so the
            // normalized result is exactly DEFAULT_VALUES.options.
            expect(formRef.current?.values.options).toEqual(
                DEFAULT_VALUES.options,
            );
        });

        it('sets options to the only backend-legal xlsx shape when switched to xlsx', async () => {
            const formRef = createFormRef();
            const user = userEvent.setup();
            renderSection(
                { capturedQueryCount: 3 },
                {
                    ...DEFAULT_VALUES,
                    format: SchedulerFormat.IMAGE,
                    options: nonLegalCsvOptions,
                },
                formRef,
            );

            await user.click(screen.getByRole('radio', { name: '.xlsx' }));

            expect(formRef.current?.values.format).toBe(SchedulerFormat.XLSX);
            expect(formRef.current?.values.options).toEqual(
                DEFAULT_VALUES.options,
            );
        });

        it('restores the image-appropriate options when switched back to image', async () => {
            const formRef = createFormRef();
            const user = userEvent.setup();
            renderSection(
                { capturedQueryCount: 3 },
                {
                    ...DEFAULT_VALUES,
                    format: SchedulerFormat.IMAGE,
                    options: nonLegalCsvOptions,
                },
                formRef,
            );

            await user.click(screen.getByRole('radio', { name: '.csv' }));
            await user.click(screen.getByRole('radio', { name: 'Image' }));

            expect(formRef.current?.values.format).toBe(SchedulerFormat.IMAGE);
            // Switching format to Image is a no-op on `options` — the whole
            // object must still be exactly what the csv switch normalized it
            // to (DEFAULT_VALUES.options), not just the withPdf/pagePerTab
            // fields the Image checkbox happens to read.
            expect(formRef.current?.values.options).toEqual(
                DEFAULT_VALUES.options,
            );
        });

        // Regression: a saved app scheduler with limit 'all' must survive a
        // CSV<->XLSX toggle (e.g. checking XLSX layout options) unchanged —
        // only entering CSV/XLSX from a non-CSV/XLSX format normalizes limit.
        it('preserves a saved "all" limit across a csv<->xlsx toggle', async () => {
            const formRef = createFormRef();
            const user = userEvent.setup();
            renderSection(
                { capturedQueryCount: 3 },
                {
                    ...DEFAULT_VALUES,
                    format: SchedulerFormat.CSV,
                    options: {
                        ...DEFAULT_VALUES.options,
                        limit: Limit.ALL,
                    },
                },
                formRef,
            );

            await user.click(screen.getByRole('radio', { name: '.xlsx' }));

            expect(formRef.current?.values.format).toBe(SchedulerFormat.XLSX);
            expect(formRef.current?.values.options.limit).toBe(Limit.ALL);
        });
    });
});

describe('SchedulerDataFormatSection - cached results', () => {
    const name = 'Use cached results when available';

    afterEach(() => {
        resultsCache.enabled = true;
    });

    it('lets chart and dashboard deliveries opt in', async () => {
        const formRef: MutableRefObject<SchedulerForm | null> = {
            current: null,
        };
        renderSection({ isApp: false, appUuid: undefined }, undefined, formRef);

        await userEvent.click(screen.getByRole('switch', { name }));

        expect(formRef.current?.values.useCachedResults).toBe(true);
    });

    it('is hidden for app deliveries', () => {
        renderSection({ isApp: true });

        expect(screen.queryByRole('switch', { name })).not.toBeInTheDocument();
    });

    it('is hidden when the results cache is disabled', () => {
        resultsCache.enabled = false;
        renderSection({ isApp: false, appUuid: undefined });

        expect(screen.queryByRole('switch', { name })).not.toBeInTheDocument();
    });
});

describe('SchedulerDataFormatSection - native chart images', () => {
    afterEach(() => {
        health.hasHeadlessBrowser = true;
    });

    it('offers standalone images and keeps PDF and XLSX images on their browser prerequisites', async () => {
        health.hasHeadlessBrowser = false;
        renderSection(
            {
                isApp: false,
                appUuid: undefined,
                nativeChartImageAvailable: true,
                savedChart: {
                    chartConfig: { type: ChartType.CARTESIAN },
                } as SavedChart,
            },
            { ...DEFAULT_VALUES, format: SchedulerFormat.IMAGE },
        );
        expect(screen.getByRole('radio', { name: 'Image' })).toBeEnabled();
        expect(screen.getByRole('radio', { name: 'PDF' })).toBeDisabled();
        expect(
            screen.getByRole('checkbox', {
                name: /Also include image as PDF attachment/,
            }),
        ).toBeDisabled();
        await userEvent.click(screen.getByRole('radio', { name: '.xlsx' }));
        expect(
            screen.queryByRole('radio', { name: 'As images' }),
        ).not.toBeInTheDocument();
    });

    it('allows an existing PDF attachment to be removed explicitly', async () => {
        health.hasHeadlessBrowser = false;
        renderSection(
            {
                isApp: false,
                appUuid: undefined,
                nativeChartImageAvailable: true,
            },
            {
                ...DEFAULT_VALUES,
                format: SchedulerFormat.IMAGE,
                options: { ...DEFAULT_VALUES.options, withPdf: true },
            },
        );
        const pdf = screen.getByRole('checkbox', {
            name: /Also include image as PDF attachment/,
        });
        expect(pdf).toBeChecked();
        await userEvent.click(pdf);
        expect(pdf).not.toBeChecked();
        expect(pdf).toBeDisabled();
    });
});

describe('SchedulerDataFormatSection - xlsx charts as images', () => {
    const xlsxValues: SchedulerFormValues = {
        ...DEFAULT_VALUES,
        format: SchedulerFormat.XLSX,
    };
    const dashboard = { tabs: [] } as unknown as Dashboard;

    afterEach(() => {
        health.hasHeadlessBrowser = true;
    });

    it('lets a dashboard delivery export charts as images', async () => {
        const formRef: MutableRefObject<SchedulerForm | null> = {
            current: null,
        };
        renderSection(
            { isApp: false, appUuid: undefined, dashboard },
            xlsxValues,
            formRef,
        );

        await userEvent.click(screen.getByRole('radio', { name: 'As images' }));

        expect(formRef.current?.values.options.xlsxContent).toBe(
            XlsxExportContent.CHART_IMAGE,
        );
    });

    it('is hidden for csv deliveries', () => {
        renderSection(
            { isApp: false, appUuid: undefined, dashboard },
            { ...DEFAULT_VALUES, format: SchedulerFormat.CSV },
        );

        expect(
            screen.queryByRole('radio', { name: 'As images' }),
        ).not.toBeInTheDocument();
    });

    it('is hidden for app deliveries', () => {
        renderSection({ isApp: true, capturedQueryCount: 3 }, xlsxValues);

        expect(
            screen.queryByRole('radio', { name: 'As images' }),
        ).not.toBeInTheDocument();
    });

    it('is hidden when there is no headless browser to render charts', () => {
        health.hasHeadlessBrowser = false;
        renderSection(
            { isApp: false, appUuid: undefined, dashboard },
            xlsxValues,
        );

        expect(
            screen.queryByRole('radio', { name: 'As images' }),
        ).not.toBeInTheDocument();
    });
});
