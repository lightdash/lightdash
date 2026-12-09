import {
    ChartType,
    isAppScheduler,
    isChartScheduler,
    isDashboardScheduler,
    SchedulerFormat,
    type Dashboard,
    type DashboardFilterRule,
    type FilterRule,
    type ItemsMap,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type SavedChart,
    type SchedulerAndTargets,
    type SchedulerAppState,
    type UnmetFilterRequirement,
} from '@lightdash/common';
import {
    Anchor,
    Box,
    Checkbox,
    Code,
    Divider,
    Group,
    Input,
    MultiSelect,
    SegmentedControl,
    Stack,
    Switch,
    Table,
    Text,
    Tooltip,
} from '@mantine/core';
import { isEqual } from 'es-toolkit/compat';
import { useMemo, type FC } from 'react';
import useHealth from '../../../../../hooks/health/useHealth';
import { useIsResultsCacheEnabled } from '../../../../../hooks/useProjectResultsCacheSettings';
import { useProjectUuid } from '../../../../../hooks/useProjectUuid';
import { useGetApp } from '../../../../apps/hooks/useGetApp';
import { useDeliveryParameterControls } from '../../../utils/schedulerParameterControls';
import { CsvFormattingOptions } from '../../CsvFormattingOptions';
import { Limit, Values } from '../../types';
import { SchedulerFormChartFilterOverridesTab } from '../SchedulerFormChartFilterOverridesTab';
import {
    hasFileAttachmentTargets,
    useSchedulerFormContext,
} from '../schedulerFormContext';
import { SchedulerFormFiltersTab } from '../SchedulerFormFiltersTab';
import { SchedulerFormParameterControlsTab } from '../SchedulerFormParameterControlsTab';
import { SchedulerFormParametersTab } from '../SchedulerFormParametersTab';
import classes from './SchedulerDeliveryModal.module.css';

// Counted from the interactive session (active tab only). Apps wired to load
// every tab's data during deliveries can capture more queries than this — the
// count is advisory, never a gate; the delivery itself fails if nothing runs.
const getAppQueryCountCaption = (
    capturedQueryCount: number | undefined,
): string | null => {
    if (capturedQueryCount === undefined) return null;
    if (capturedQueryCount === 0)
        return 'No data queries detected in the current view. Apps set up for full-data deliveries may still capture data — if none runs, the delivery fails.';
    if (capturedQueryCount === 1)
        return '1 data query detected in the current view — it becomes a file';
    return `${capturedQueryCount} data queries detected in the current view — each query becomes a file`;
};

type Props = {
    dashboard: Dashboard | undefined;
    /** Chart deliveries only: the chart whose saved filters can be adjusted. */
    savedChart?: SavedChart;
    /** Set only for chart deliveries on installations using native images without a headless browser. */
    nativeChartImageAvailable?: boolean;
    /** Chart deliveries opened from the chart page: the explorer's fields. */
    itemsMap?: ItemsMap;
    /** Chart deliveries only: whether this user may replace the chart's saved filters. */
    canAdjustChartFilters?: boolean;
    chartFiltersWithUnmetRequirements?: FilterRule[];
    savedSchedulerData?: SchedulerAndTargets;
    isApp: boolean;
    appUuid?: string;
    /** App deliveries only: the app state currently reflected in the page URL. */
    currentAppState?: SchedulerAppState | null;
    /** App deliveries only: count of ready queries captured by the live preview.
     *  Undefined (no live data) leaves csv/xlsx enabled rather than gated shut. */
    capturedQueryCount?: number;
    isDashboardTabsAvailable: boolean;
    currentParameterValues?: ParametersValuesMap;
    availableParameters?: ParameterDefinitions;
    loading: boolean;
    unmetFilterRequirements: UnmetFilterRequirement[];
    filtersWithUnmetRequirements: DashboardFilterRule[];
};

export const SchedulerDataFormatSection: FC<Props> = ({
    dashboard,
    savedChart,
    nativeChartImageAvailable,
    itemsMap,
    canAdjustChartFilters = true,
    chartFiltersWithUnmetRequirements = [],
    savedSchedulerData,
    isApp,
    appUuid,
    currentAppState,
    capturedQueryCount,
    isDashboardTabsAvailable,
    currentParameterValues,
    availableParameters,
    loading,
    unmetFilterRequirements,
    filtersWithUnmetRequirements,
}) => {
    const form = useSchedulerFormContext();
    const health = useHealth();
    const projectUuid = useProjectUuid();
    const isResultsCacheEnabled = useIsResultsCacheEnabled(projectUuid);
    const browserUnavailable = !health.data?.hasHeadlessBrowser;
    const isImageDisabled = browserUnavailable && !nativeChartImageAvailable;
    // Null/undefined = unknown, which keeps PDF available.
    const appQuery = useGetApp(projectUuid, appUuid);
    const isAppPdfExportMissing =
        isApp &&
        appQuery.data?.pages[0]?.latestReadyVersionHasPdfExport === false;
    const isDashboard = dashboard !== undefined;
    const parameterControls = useDeliveryParameterControls();
    // Images inside XLSX files still use the headless browser.
    const canExportChartsAsImages =
        !browserUnavailable &&
        (isDashboard ||
            (savedChart !== undefined &&
                savedChart.chartConfig.type !== ChartType.TABLE));

    // The state the toggle can attach: the scheduler's saved snapshot in edit
    // mode, otherwise whatever the page URL carries right now.
    const savedAppState =
        savedSchedulerData && isAppScheduler(savedSchedulerData)
            ? (savedSchedulerData.appState ?? null)
            : null;
    const availableAppState = savedAppState ?? currentAppState ?? null;

    const appStateUrl = useMemo(() => {
        const state = form.values.appState ?? availableAppState;
        if (!state || !appUuid || !projectUuid) return null;
        return `${window.location.origin}/projects/${projectUuid}/apps/${appUuid}/view?state=${encodeURIComponent(
            JSON.stringify(state),
        )}`;
    }, [form.values.appState, availableAppState, appUuid, projectUuid]);

    const allTabsSelected = useMemo(
        () =>
            form.values.selectedTabs === null ||
            isEqual(
                dashboard?.tabs.map((tab) => tab.uuid),
                form.values.selectedTabs,
            ),
        [form.values.selectedTabs, dashboard?.tabs],
    );

    const format = form.values.format;
    const appQueryCountCaption = getAppQueryCountCaption(capturedQueryCount);

    return (
        <Stack gap="lg">
            <Stack gap="xs">
                <Input.Label>Format</Input.Label>
                <Group gap="xs" wrap="nowrap">
                    {isApp ? (
                        <SegmentedControl
                            fullWidth
                            data={[
                                {
                                    label: '.csv',
                                    value: SchedulerFormat.CSV,
                                },
                                {
                                    label: '.xlsx',
                                    value: SchedulerFormat.XLSX,
                                },
                                {
                                    label: 'Image',
                                    value: SchedulerFormat.IMAGE,
                                    disabled: isImageDisabled,
                                },
                                {
                                    label: 'PDF',
                                    value: SchedulerFormat.PDF,
                                    disabled:
                                        browserUnavailable ||
                                        isAppPdfExportMissing ||
                                        (form.values.msTeamsTargets?.length ??
                                            0) > 0 ||
                                        (form.values.googleChatTargets
                                            ?.length ?? 0) > 0,
                                },
                            ]}
                            w="100%"
                            value={format}
                            onChange={(value) => {
                                const previousFormat = form.values.format;
                                form.setFieldValue(
                                    'format',
                                    value as SchedulerFormat,
                                );
                                if (
                                    value === SchedulerFormat.CSV ||
                                    value === SchedulerFormat.XLSX
                                ) {
                                    // CSV<->XLSX keeps its app-legal limit
                                    // (table/all); other origins normalize.
                                    const wasAlreadyCsvOrXlsx =
                                        previousFormat ===
                                            SchedulerFormat.CSV ||
                                        previousFormat === SchedulerFormat.XLSX;
                                    form.setFieldValue('options', {
                                        ...form.values.options,
                                        formatted: Values.FORMATTED,
                                        limit: wasAlreadyCsvOrXlsx
                                            ? form.values.options.limit
                                            : Limit.TABLE,
                                    });
                                }
                            }}
                        />
                    ) : (
                        <SegmentedControl
                            fullWidth
                            data={[
                                { label: '.csv', value: SchedulerFormat.CSV },
                                { label: '.xlsx', value: SchedulerFormat.XLSX },
                                {
                                    label: 'Image',
                                    value: SchedulerFormat.IMAGE,
                                    disabled: isImageDisabled,
                                },
                                {
                                    label: 'PDF',
                                    value: SchedulerFormat.PDF,
                                    disabled:
                                        browserUnavailable ||
                                        (form.values.msTeamsTargets?.length ??
                                            0) > 0 ||
                                        (form.values.googleChatTargets
                                            ?.length ?? 0) > 0,
                                },
                            ]}
                            w="100%"
                            {...form.getInputProps('format')}
                        />
                    )}
                </Group>
                {isApp &&
                    (format === SchedulerFormat.CSV ||
                        format === SchedulerFormat.XLSX) &&
                    appQueryCountCaption && (
                        <Text size="xs" c="dimmed">
                            {appQueryCountCaption}
                        </Text>
                    )}
                {isApp && format === SchedulerFormat.PDF && (
                    <Text size="xs" c="dimmed">
                        Sends the report from the app's Download PDF button
                    </Text>
                )}
                {isAppPdfExportMissing && (
                    <Text size="xs" c="dimmed">
                        Ask the app builder to add a PDF export to send this app
                        as a PDF
                    </Text>
                )}
                {isImageDisabled && (
                    <Text size="xs" c="dimmed">
                        You must enable the
                        <Anchor href="https://docs.lightdash.com/self-host/customize-deployment/enable-headless-browser-for-lightdash">
                            {' '}
                            headless browser{' '}
                        </Anchor>
                        to send images
                        {nativeChartImageAvailable === false
                            ? ' with these settings'
                            : ''}
                    </Text>
                )}

                {isDashboardTabsAvailable && (
                    <Checkbox
                        size="xs"
                        label="Include all dashboard tabs"
                        checked={allTabsSelected}
                        onChange={(e) => {
                            form.setFieldValue(
                                'selectedTabs',
                                e.target.checked ? null : [],
                            );
                        }}
                    />
                )}
                {isDashboardTabsAvailable && !allTabsSelected && (
                    <MultiSelect
                        placeholder="Select tabs to include in the delivery"
                        value={form.values.selectedTabs ?? undefined}
                        error={
                            form.errors.selectedTabs
                                ? 'Selected tabs should not be empty'
                                : undefined
                        }
                        data={(dashboard?.tabs || []).map((tab) => ({
                            value: tab.uuid,
                            label: tab.name,
                        }))}
                        searchable
                        onChange={(val) => {
                            form.setFieldValue('selectedTabs', val);
                        }}
                    />
                )}

                {format === SchedulerFormat.IMAGE && (
                    <Checkbox
                        size="xs"
                        label="Also include image as PDF attachment"
                        disabled={
                            nativeChartImageAvailable !== undefined &&
                            !form.values.options.withPdf
                        }
                        description={
                            nativeChartImageAvailable !== undefined
                                ? 'PDF attachments require a headless browser'
                                : undefined
                        }
                        {...form.getInputProps('options.withPdf', {
                            type: 'checkbox',
                        })}
                    />
                )}
                {isDashboardTabsAvailable &&
                    (format === SchedulerFormat.PDF ||
                        (format === SchedulerFormat.IMAGE &&
                            form.values.options.withPdf)) && (
                        <Checkbox
                            size="xs"
                            label="Each tab on its own page (with dashboard and tab title)"
                            {...form.getInputProps('options.pagePerTab', {
                                type: 'checkbox',
                            })}
                        />
                    )}
                {(format === SchedulerFormat.CSV ||
                    format === SchedulerFormat.XLSX) && (
                    <Tooltip
                        label="Add an email or Slack recipient to attach the file"
                        position="top-start"
                        disabled={hasFileAttachmentTargets(form.values)}
                    >
                        <Box display="flex" w="fit-content">
                            <Checkbox
                                size="xs"
                                label="Attach the file to the delivery"
                                description="Emails get it as an attachment, Slack channels get it in the message thread"
                                {...form.getInputProps('options.asAttachment', {
                                    type: 'checkbox',
                                })}
                                disabled={
                                    !hasFileAttachmentTargets(form.values)
                                }
                            />
                        </Box>
                    </Tooltip>
                )}
                {(format === SchedulerFormat.CSV ||
                    format === SchedulerFormat.XLSX) && (
                    <Box mt="sm">
                        <CsvFormattingOptions
                            inline
                            format={
                                format as
                                    | SchedulerFormat.CSV
                                    | SchedulerFormat.XLSX
                            }
                            formatted={form.values.options.formatted}
                            onFormattedChange={(value) =>
                                form.setFieldValue('options.formatted', value)
                            }
                            limit={form.values.options.limit}
                            onLimitChange={(value) =>
                                form.setFieldValue('options.limit', value)
                            }
                            customLimit={form.values.options.customLimit}
                            onCustomLimitChange={(value) =>
                                form.setFieldValue('options.customLimit', value)
                            }
                            exportPivotedData={
                                form.values.options.exportPivotedData
                            }
                            onExportPivotedDataChange={(value) =>
                                form.setFieldValue(
                                    'options.exportPivotedData',
                                    value,
                                )
                            }
                            xlsxFileLayout={form.values.options.xlsxFileLayout}
                            onXlsxFileLayoutChange={(value) =>
                                form.setFieldValue(
                                    'options.xlsxFileLayout',
                                    value,
                                )
                            }
                            xlsxContent={form.values.options.xlsxContent}
                            onXlsxContentChange={
                                canExportChartsAsImages
                                    ? (value) =>
                                          form.setFieldValue(
                                              'options.xlsxContent',
                                              value,
                                          )
                                    : undefined
                            }
                            limitVariant={isApp ? 'tableOrAll' : 'full'}
                            hideExportPivotedData={isApp}
                        />
                    </Box>
                )}
            </Stack>

            {isApp && availableAppState && (
                <>
                    <Divider />
                    <Stack gap="xs">
                        <span className={classes.subBlockLabel}>App state</span>
                        <Checkbox
                            size="xs"
                            label="Send current app state"
                            description={
                                form.values.format === SchedulerFormat.IMAGE
                                    ? 'The delivery renders the app with this state applied (selected filters, tabs, etc.) instead of its default view.'
                                    : 'Filters and selections in this state shape the delivered data. Apps set up for full-data deliveries include every tab’s data regardless of the tab selected here.'
                            }
                            checked={form.values.appState != null}
                            onChange={(e) => {
                                form.setFieldValue(
                                    'appState',
                                    e.target.checked ? availableAppState : null,
                                );
                            }}
                        />
                        {form.values.appState != null && appStateUrl && (
                            <Stack gap="xs">
                                <Box>
                                    <Text size="xs" fw={500} mb={4}>
                                        URL
                                    </Text>
                                    <Code block className={classes.appStateUrl}>
                                        {appStateUrl}
                                    </Code>
                                </Box>
                                <Box>
                                    <Text size="xs" fw={500} mb={4}>
                                        State values
                                    </Text>
                                    <Table
                                        withTableBorder
                                        withColumnBorders
                                        verticalSpacing="xs"
                                        horizontalSpacing="sm"
                                        className={classes.appStateTable}
                                    >
                                        <Table.Thead>
                                            <Table.Tr>
                                                <Table.Th>Key</Table.Th>
                                                <Table.Th>Value</Table.Th>
                                            </Table.Tr>
                                        </Table.Thead>
                                        <Table.Tbody>
                                            {Object.entries(
                                                form.values.appState,
                                            ).map(([key, value]) => (
                                                <Table.Tr key={key}>
                                                    <Table.Td>
                                                        <Code>{key}</Code>
                                                    </Table.Td>
                                                    <Table.Td>
                                                        <Code>
                                                            {typeof value ===
                                                            'string'
                                                                ? value
                                                                : JSON.stringify(
                                                                      value,
                                                                  )}
                                                        </Code>
                                                    </Table.Td>
                                                </Table.Tr>
                                            ))}
                                        </Table.Tbody>
                                    </Table>
                                </Box>
                            </Stack>
                        )}
                    </Stack>
                </>
            )}

            {savedChart && (
                <>
                    <Divider />
                    <Stack gap="xs">
                        <span className={classes.subBlockLabel}>Filters</span>
                        <SchedulerFormChartFilterOverridesTab
                            savedChart={savedChart}
                            itemsMap={itemsMap}
                            readOnly={!canAdjustChartFilters}
                            draftFilters={form.values.chartFilters}
                            isEditMode={savedSchedulerData !== undefined}
                            savedFilters={
                                savedSchedulerData &&
                                isChartScheduler(savedSchedulerData)
                                    ? savedSchedulerData.filters
                                    : undefined
                            }
                            onChange={(chartFilters) => {
                                form.setFieldValue(
                                    'chartFilters',
                                    chartFilters,
                                );
                            }}
                            filtersWithUnmetRequirements={
                                chartFiltersWithUnmetRequirements
                            }
                        />
                    </Stack>
                </>
            )}

            {isDashboard && (
                <>
                    <Divider />
                    <Stack gap="xs">
                        <span className={classes.subBlockLabel}>Filters</span>
                        <SchedulerFormFiltersTab
                            dashboard={dashboard}
                            draftFilters={form.values.dashboardFilters}
                            isEditMode={savedSchedulerData !== undefined}
                            savedFilters={
                                savedSchedulerData &&
                                isDashboardScheduler(savedSchedulerData)
                                    ? savedSchedulerData.filters
                                    : []
                            }
                            onChange={(schedulerFilters) => {
                                form.setFieldValue(
                                    'dashboardFilters',
                                    schedulerFilters,
                                );
                            }}
                            unmetRequirements={unmetFilterRequirements}
                            filtersWithUnmetRequirements={
                                filtersWithUnmetRequirements
                            }
                        />
                    </Stack>

                    <Divider />
                    <Stack gap="xs">
                        <span className={classes.subBlockLabel}>
                            Parameters
                        </span>
                        {parameterControls === null ? (
                            <SchedulerFormParametersTab
                                dashboard={dashboard}
                                currentParameterValues={currentParameterValues}
                                schedulerParameterValues={
                                    form.values.parameters
                                }
                                availableParameters={availableParameters}
                                isLoading={loading}
                                onChange={(schedulerParameters) => {
                                    form.setFieldValue(
                                        'parameters',
                                        schedulerParameters,
                                    );
                                }}
                            />
                        ) : (
                            <SchedulerFormParameterControlsTab
                                controls={parameterControls}
                                values={{
                                    parameters: form.values.parameters,
                                    parameterControlValues:
                                        form.values.parameterControlValues,
                                }}
                                currentParameterValues={
                                    currentParameterValues ?? {}
                                }
                                availableParameters={availableParameters ?? {}}
                                projectUuid={dashboard?.projectUuid ?? ''}
                                onChange={(values) => form.setValues(values)}
                            />
                        )}
                    </Stack>
                </>
            )}

            {!isApp && isResultsCacheEnabled && (
                <>
                    <Divider />
                    <Group
                        justify="space-between"
                        wrap="nowrap"
                        align="flex-start"
                    >
                        <Stack gap={2}>
                            <Text fw={500} fz="sm">
                                Use cached results when available
                            </Text>
                            <Text fz="xs" c="dimmed">
                                Reuses unexpired results instead of querying
                                your warehouse on every run.
                            </Text>
                        </Stack>
                        <Switch
                            aria-label="Use cached results when available"
                            checked={form.values.useCachedResults}
                            onChange={(event) =>
                                form.setFieldValue(
                                    'useCachedResults',
                                    event.currentTarget.checked,
                                )
                            }
                        />
                    </Group>
                </>
            )}
        </Stack>
    );
};
