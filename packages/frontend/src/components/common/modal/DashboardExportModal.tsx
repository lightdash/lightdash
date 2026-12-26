import {
    SchedulerFormat,
    XlsxExportContent,
    type Dashboard,
    type ExportContentFormat,
    type SchedulerCsvOptions,
} from '@lightdash/common';
import {
    Button,
    Checkbox,
    Group,
    Input,
    MultiSelect,
    SegmentedControl,
    Stack,
    Text,
    Tooltip,
} from '@mantine/core';
import {
    IconCsv,
    IconFileExport,
    IconFileTypePdf,
    IconFileTypeXls,
    IconHelpCircle,
    IconScreenshot,
} from '@tabler/icons-react';
import { useCallback, useMemo, useState, type FC } from 'react';
import {
    selectDateZoomGranularity,
    selectDashboardWideParameterValues,
    selectParameterControlInputs,
    selectTileParameterReferences,
    useDashboardAllFilters,
    useDashboardSelector,
} from '../../../features/dashboard/store';
import { getDashboardExportTileParameters } from '../../../features/dashboard/store/parameterControls';
import { PreviewAndCustomizeScreenshot } from '../../../features/preview';
import { CsvFormattingOptions } from '../../../features/scheduler/components/CsvFormattingOptions';
import { Limit, Values } from '../../../features/scheduler/components/types';
import { CUSTOM_WIDTH_OPTIONS } from '../../../features/scheduler/constants';
import {
    useExportDashboardContent,
    useExportDashboardContentPreview,
} from '../../../hooks/dashboard/useDashboard';
import Callout from '../Callout';
import { DashboardIcon } from '../ContentIcons';
import MantineIcon from '../MantineIcon';
import MantineModal, { type MantineModalProps } from '../MantineModal';

type DashboardExportModalProps = Pick<
    MantineModalProps,
    'opened' | 'onClose'
> & {
    gridWidth: number;
    dashboard: Dashboard;
};

export const DashboardExportModal: FC<DashboardExportModalProps> = ({
    opened,
    onClose,
    gridWidth,
    dashboard,
}) => {
    const [exportType, setExportType] = useState<ExportContentFormat>(
        SchedulerFormat.IMAGE,
    );
    const isDataExport =
        exportType === SchedulerFormat.CSV ||
        exportType === SchedulerFormat.XLSX;
    const exportDashboardContentMutation = useExportDashboardContent();
    const dashboardFilters = useDashboardAllFilters();
    const controlInputs = useDashboardSelector(selectParameterControlInputs);
    const tileParameterReferences = useDashboardSelector(
        selectTileParameterReferences,
    );
    const tileParameters = useMemo(
        () =>
            getDashboardExportTileParameters({
                controlInputs,
                tileUuids: dashboard.tiles.map(({ uuid }) => uuid),
                tileParameterReferences,
            }),
        [controlInputs, dashboard.tiles, tileParameterReferences],
    );
    const dateZoomGranularity =
        useDashboardSelector(selectDateZoomGranularity) ?? null;
    const parameterValues = useDashboardSelector(
        selectDashboardWideParameterValues,
    );

    const [previews, setPreviews] = useState<Record<string, string>>({});
    const [previewChoice, setPreviewChoice] = useState<
        (typeof CUSTOM_WIDTH_OPTIONS)[number]['value'] | undefined
    >(CUSTOM_WIDTH_OPTIONS[1].value);
    const exportPreviewMutation = useExportDashboardContentPreview();

    const [formatted, setFormatted] = useState<Values>(Values.FORMATTED);
    const [limit, setLimit] = useState<Limit>(Limit.TABLE);
    const [customLimit, setCustomLimit] = useState(1);
    const [exportPivotedData, setExportPivotedData] = useState(true);
    const [xlsxFileLayout, setXlsxFileLayout] =
        useState<NonNullable<SchedulerCsvOptions['xlsxFileLayout']>>('zip');
    const [xlsxContent, setXlsxContent] = useState<XlsxExportContent>(
        XlsxExportContent.DATA,
    );
    const exportChartsAsImages =
        exportType === SchedulerFormat.XLSX &&
        xlsxContent === XlsxExportContent.CHART_IMAGE;
    const isDashboardTabsAvailable =
        dashboard?.tabs !== undefined && dashboard.tabs.length > 0;
    const [allTabsSelected, setAllTabsSelected] = useState(true);
    const [selectedTabs, setSelectedTabs] = useState<string[]>(
        dashboard?.tabs?.map((tab) => tab.uuid) || [],
    );

    const exportSelectedTabs =
        isDashboardTabsAvailable && !allTabsSelected && selectedTabs.length > 0
            ? selectedTabs
            : null;

    const hasTilesInSelectedTabs = useCallback(() => {
        if (allTabsSelected) {
            return dashboard.tiles.length > 0;
        }
        return dashboard.tiles.some((tile) =>
            selectedTabs.includes(tile.tabUuid || ''),
        );
    }, [allTabsSelected, dashboard.tiles, selectedTabs]);

    // Filters and parameters are part of the key so a cached preview is not
    // reused after the user changes the dashboard view.
    const getPreviewKey = useCallback(
        (width: string) => {
            return `${width}-${selectedTabs.join('-')}-${JSON.stringify(
                dashboardFilters,
            )}-${JSON.stringify(parameterValues)}-${JSON.stringify(tileParameters)}`;
        },
        [selectedTabs, dashboardFilters, parameterValues, tileParameters],
    );

    const currentPreview = previewChoice
        ? previews[getPreviewKey(previewChoice)]
        : undefined;

    const getCsvOptions = useCallback(
        (): SchedulerCsvOptions => ({
            formatted: formatted === Values.FORMATTED,
            limit: limit === Limit.CUSTOM ? customLimit : limit,
            asAttachment: false,
            exportPivotedData,
            xlsxFileLayout:
                exportType === SchedulerFormat.XLSX
                    ? xlsxFileLayout
                    : undefined,
            xlsxContent: exportChartsAsImages
                ? XlsxExportContent.CHART_IMAGE
                : undefined,
        }),
        [
            customLimit,
            exportChartsAsImages,
            exportPivotedData,
            exportType,
            formatted,
            limit,
            xlsxFileLayout,
        ],
    );

    const handleAsyncExport = useCallback(() => {
        exportDashboardContentMutation.mutate({
            dashboard,
            format: exportType,
            options: isDataExport ? getCsvOptions() : {},
            dashboardFilters,
            dateZoomGranularity,
            parameters: parameterValues,
            ...(tileParameters !== undefined && { tileParameters }),
            customViewportWidth:
                exportType === SchedulerFormat.IMAGE && previewChoice
                    ? parseInt(previewChoice)
                    : undefined,
            selectedTabs: exportSelectedTabs,
        });
        onClose();
    }, [
        dashboard,
        dashboardFilters,
        dateZoomGranularity,
        exportDashboardContentMutation,
        exportSelectedTabs,
        exportType,
        getCsvOptions,
        isDataExport,
        onClose,
        parameterValues,
        previewChoice,
        tileParameters,
    ]);

    const handleImageExport = useCallback(() => {
        if (previewChoice && previews[getPreviewKey(previewChoice)]) {
            window.open(
                previews[getPreviewKey(previewChoice)],
                '_blank',
                'noopener,noreferrer',
            );
            return;
        }

        handleAsyncExport();
    }, [getPreviewKey, handleAsyncExport, previewChoice, previews]);

    const handlePreviewClick = useCallback(async () => {
        const url = await exportPreviewMutation.mutateAsync({
            dashboard,
            customViewportWidth: previewChoice
                ? parseInt(previewChoice)
                : undefined,
            dashboardFilters,
            dateZoomGranularity,
            parameters: parameterValues,
            ...(tileParameters !== undefined && { tileParameters }),
            selectedTabs: exportSelectedTabs,
        });

        if (previewChoice) {
            const key = getPreviewKey(previewChoice);
            setPreviews((prev) => ({
                ...prev,
                [key]: url,
            }));
        }
    }, [
        dashboard,
        dashboardFilters,
        dateZoomGranularity,
        exportPreviewMutation,
        exportSelectedTabs,
        getPreviewKey,
        parameterValues,
        previewChoice,
        tileParameters,
    ]);

    const renderActions = () => {
        if (exportType === SchedulerFormat.PDF) {
            return (
                <Button
                    loading={exportDashboardContentMutation.isLoading}
                    onClick={handleAsyncExport}
                    disabled={!hasTilesInSelectedTabs()}
                    leftSection={<MantineIcon icon={IconFileTypePdf} />}
                >
                    Export PDF
                </Button>
            );
        }

        if (exportType === SchedulerFormat.CSV) {
            return (
                <Button
                    loading={exportDashboardContentMutation.isLoading}
                    onClick={handleAsyncExport}
                    disabled={limit === Limit.CUSTOM && customLimit < 1}
                    leftSection={<MantineIcon icon={IconCsv} />}
                >
                    Export CSV
                </Button>
            );
        }

        if (exportType === SchedulerFormat.XLSX) {
            return (
                <Button
                    loading={exportDashboardContentMutation.isLoading}
                    onClick={handleAsyncExport}
                    disabled={limit === Limit.CUSTOM && customLimit < 1}
                    leftSection={<MantineIcon icon={IconFileTypeXls} />}
                >
                    Export XLSX
                </Button>
            );
        }

        return (
            <Button
                loading={exportDashboardContentMutation.isLoading}
                onClick={handleImageExport}
                disabled={!hasTilesInSelectedTabs()}
                leftSection={
                    <MantineIcon
                        icon={previewChoice ? IconScreenshot : IconFileExport}
                    />
                }
            >
                Export dashboard
            </Button>
        );
    };

    return (
        <MantineModal
            opened={opened}
            onClose={onClose}
            title="Export dashboard"
            icon={DashboardIcon}
            size="xl"
            actions={renderActions()}
        >
            <Stack gap="md">
                <Stack gap="xs">
                    <Input.Label>Export format</Input.Label>
                    <SegmentedControl
                        data={[
                            { label: 'Image', value: SchedulerFormat.IMAGE },
                            { label: 'PDF', value: SchedulerFormat.PDF },
                            { label: '.csv', value: SchedulerFormat.CSV },
                            { label: '.xlsx', value: SchedulerFormat.XLSX },
                        ]}
                        w="min-content"
                        value={exportType}
                        onChange={(value) =>
                            setExportType(value as ExportContentFormat)
                        }
                    />
                    {isDataExport && (
                        <Text fs="italic" fz="sm" c="dimmed">
                            {exportChartsAsImages
                                ? 'Charts from the selected tabs will be exported as images and tables as data'
                                : 'Charts from the selected tabs will be exported as tables'}
                            {exportType === SchedulerFormat.XLSX &&
                            xlsxFileLayout === 'workbook'
                                ? ' in one workbook.'
                                : ' in a ZIP file.'}
                        </Text>
                    )}
                </Stack>

                {isDataExport && (
                    <Stack gap="xs">
                        {!!dateZoomGranularity && (
                            <Callout
                                title="Date zoom is enabled"
                                variant="info"
                            >
                                Your export will include data for the selected
                                date zoom granularity.
                            </Callout>
                        )}
                        <CsvFormattingOptions
                            format={exportType}
                            formatted={formatted}
                            onFormattedChange={setFormatted}
                            limit={limit}
                            onLimitChange={setLimit}
                            customLimit={customLimit}
                            onCustomLimitChange={setCustomLimit}
                            exportPivotedData={exportPivotedData}
                            onExportPivotedDataChange={setExportPivotedData}
                            xlsxFileLayout={xlsxFileLayout}
                            onXlsxFileLayoutChange={setXlsxFileLayout}
                            xlsxContent={xlsxContent}
                            onXlsxContentChange={setXlsxContent}
                        />
                    </Stack>
                )}

                {isDashboardTabsAvailable && dashboard.tabs.length > 1 && (
                    <Stack gap="xs">
                        <Input.Label>
                            <Group gap="xs">
                                Tabs
                                <Tooltip
                                    maw={400}
                                    label="When unchecked, choose specific tabs to include in the export."
                                >
                                    <MantineIcon
                                        icon={IconHelpCircle}
                                        size="md"
                                        display="inline"
                                        color="gray"
                                    />
                                </Tooltip>
                            </Group>
                        </Input.Label>
                        <Checkbox
                            size="sm"
                            label="Include all tabs"
                            labelPosition="right"
                            checked={allTabsSelected}
                            onChange={(e) => {
                                setAllTabsSelected(e.target.checked);
                                if (e.target.checked) {
                                    setSelectedTabs(
                                        dashboard?.tabs?.map(
                                            (tab) => tab.uuid,
                                        ) || [],
                                    );
                                } else {
                                    const firstTabUuid =
                                        dashboard?.tabs?.[0]?.uuid;
                                    setSelectedTabs(
                                        firstTabUuid ? [firstTabUuid] : [],
                                    );
                                }
                            }}
                        />
                        {!allTabsSelected && (
                            <MultiSelect
                                placeholder="Select tabs to include in the export"
                                value={selectedTabs}
                                data={(dashboard?.tabs || []).map((tab) => ({
                                    value: tab.uuid,
                                    label: tab.name,
                                }))}
                                clearable={selectedTabs.length > 1}
                                searchable
                                onChange={setSelectedTabs}
                                required
                                error={
                                    !hasTilesInSelectedTabs()
                                        ? 'There are no tiles in the selected tab(s)'
                                        : undefined
                                }
                            />
                        )}
                    </Stack>
                )}

                {exportType === SchedulerFormat.IMAGE && (
                    <Stack gap="xs">
                        <PreviewAndCustomizeScreenshot
                            containerWidth={gridWidth}
                            isLoading={exportPreviewMutation.isLoading}
                            previewChoice={previewChoice}
                            setPreviewChoice={setPreviewChoice}
                            onPreviewClick={handlePreviewClick}
                            currentPreview={currentPreview}
                            disabled={!hasTilesInSelectedTabs()}
                        />
                    </Stack>
                )}
            </Stack>
        </MantineModal>
    );
};
