import {
    getParameterReferences,
    isVizBigNumberConfig,
    isVizTableConfig,
    type ParameterValue,
} from '@lightdash/common';
import {
    Box,
    Group,
    Paper,
    SegmentedControl,
    Stack,
    Text,
} from '@mantine/core';
import { IconChartHistogram } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Provider } from 'react-redux';
import { useParams } from 'react-router';
import { validate as isValidUuid } from 'uuid';
import { ConditionalVisibility } from '../components/common/ConditionalVisibility';
import { TableIcon } from '../components/common/ContentIcons';
import ErrorState from '../components/common/ErrorState';
import MantineIcon from '../components/common/MantineIcon';
import Page from '../components/common/Page/Page';
import BigNumberView from '../components/DataViz/visualizations/BigNumberView';
import { ChartDataTable } from '../components/DataViz/visualizations/ChartDataTable';
import ChartView from '../components/DataViz/visualizations/ChartView';
import { Table } from '../components/DataViz/visualizations/Table';
import type { EChartsInstance } from '../components/EChartsReactWrapper';
import { Parameters, useParameters } from '../features/parameters';
import {
    getFailedDataDefault,
    getMissingParameterReferences,
    withExecutedDataDefaults,
} from '../features/parameters/utils/executedDataDefaults';
import styles from '../features/sqlRunner/components/ContentPanel.module.css';
import { ChartDownload } from '../features/sqlRunner/components/Download/ChartDownload';
import ResultsDownloadButton from '../features/sqlRunner/components/Download/ResultsDownloadButton';
import { Header } from '../features/sqlRunner/components/Header';
import { useSavedSqlChartResults } from '../features/sqlRunner/hooks/useSavedSqlChartResults';
import { store } from '../features/sqlRunner/store';
import {
    useAppDispatch,
    useAppSelector,
} from '../features/sqlRunner/store/hooks';
import {
    clearParameterValues,
    selectParameterValues,
    setProjectUuid,
    setSavedChartData,
    updateParameterValue,
} from '../features/sqlRunner/store/sqlRunnerSlice';
import { useProjectUuid } from '../hooks/useProjectUuid';

enum TabOption {
    CHART = 'chart',
    RESULTS = 'results',
    SQL = 'sql',
}

const ViewSqlChart = () => {
    const params = useParams<{ slug?: string }>();
    const projectUuid = useProjectUuid();
    const dispatch = useAppDispatch();
    const [activeTab, setActiveTab] = useState<TabOption>(TabOption.CHART);

    const [echartsInstance, setEchartsInstance] = useState<EChartsInstance>();

    // Parameter state management for SQL Runner context
    const parameterValues = useAppSelector(selectParameterValues);

    // The :slug route param may contain a UUID (e.g. when navigating from
    // the schedulers settings page which only has the savedSqlUuid).
    const slugParam = params.slug;
    const isUuid = slugParam ? isValidUuid(slugParam) : false;

    const {
        chartQuery: {
            data: chartData,
            isLoading: isChartLoading,
            error: chartError,
        },
        chartResultsQuery: {
            data: chartResultsData,
            isLoading: isChartResultsLoading,
            error: chartResultsError,
            isFetching: isChartResultsFetching,
        },
        getDownloadQueryUuid,
    } = useSavedSqlChartResults({
        projectUuid: projectUuid,
        ...(isUuid ? { savedSqlUuid: slugParam } : { slug: slugParam }),
        parameters: parameterValues,
    });

    const handleParameterChange = useCallback(
        (key: string, value: ParameterValue | null) => {
            dispatch(updateParameterValue({ key, value }));
        },
        [dispatch],
    );

    const parameterReferences = useMemo(() => {
        return new Set(getParameterReferences(chartData?.sql ?? ''));
    }, [chartData]);

    const clearAllParameters = useCallback(() => {
        dispatch(clearParameterValues());
    }, [dispatch]);

    // TODO: remove state sync - this is because the <Header /> component depends on the Redux state
    useEffect(() => {
        if (chartData && !chartError) {
            dispatch(setSavedChartData(chartData));
        }
        if (projectUuid) {
            dispatch(setProjectUuid(projectUuid));
        }
    }, [dispatch, chartData, chartError, projectUuid]);

    const {
        data: projectParameters,
        isLoading: isProjectParametersLoading,
        isError: isProjectParametersError,
    } = useParameters(projectUuid, Array.from(parameterReferences ?? []));
    // Data defaults show the value the chart's query ran with; a refused run ran without the keys it names
    const parameterDefinitions = useMemo(() => {
        const ignoredKeys = Object.keys(parameterValues);
        const missing = getMissingParameterReferences(chartResultsError);
        const failed = getFailedDataDefault(chartResultsError);
        const isRefused = missing !== null || failed !== null;
        const run = {
            references: missing ?? [...parameterReferences],
            usedValues: isRefused
                ? {}
                : (chartResultsData?.usedParametersValues ?? {}),
            ignoredKeys,
            failedDataDefaults: failed === null ? [] : [failed],
        };
        return (
            projectParameters &&
            withExecutedDataDefaults(
                projectParameters,
                isRefused || chartResultsData ? [run] : [],
            )
        );
    }, [
        projectParameters,
        parameterValues,
        chartResultsError,
        chartResultsData,
        parameterReferences,
    ]);

    if (chartError) {
        return (
            <Page title="SQL chart">
                <ErrorState error={chartError.error} />
            </Page>
        );
    }

    return (
        <Page
            title="SQL chart"
            noContentPadding
            withFullHeight
            header={<Header mode="view" />}
        >
            <Stack p="lg" flex={1} miw={0} className={styles.root}>
                <Paper className={styles.pane}>
                    <Box className={styles.paneHeader}>
                        <Group justify="space-between">
                            <SegmentedControl
                                size="sm"
                                disabled={isChartResultsLoading}
                                data={[
                                    {
                                        value: TabOption.CHART,
                                        label: (
                                            <Group gap="xs" wrap="nowrap">
                                                <MantineIcon
                                                    icon={IconChartHistogram}
                                                />
                                                <Text fz="sm" fw={500}>
                                                    Chart
                                                </Text>
                                            </Group>
                                        ),
                                    },
                                    {
                                        value: TabOption.RESULTS,
                                        label: (
                                            <Group gap="xs" wrap="nowrap">
                                                <MantineIcon icon={TableIcon} />
                                                <Text fz="sm" fw={500}>
                                                    Results
                                                </Text>
                                            </Group>
                                        ),
                                    },
                                ]}
                                value={activeTab}
                                onChange={(value: string) =>
                                    setActiveTab(value as TabOption)
                                }
                            />
                        </Group>
                        <Group justify="space-between">
                            <Parameters
                                parameters={parameterDefinitions}
                                parameterValues={parameterValues}
                                onParameterChange={handleParameterChange}
                                onClearAll={clearAllParameters}
                                isLoading={isProjectParametersLoading}
                                isError={isProjectParametersError}
                            />
                            {(activeTab === TabOption.RESULTS ||
                                (activeTab === TabOption.CHART &&
                                    (isVizTableConfig(chartData?.config) ||
                                        isVizBigNumberConfig(
                                            chartData?.config,
                                        )))) &&
                                projectUuid && (
                                    <ResultsDownloadButton
                                        projectUuid={projectUuid}
                                        disabled={!chartResultsData}
                                        vizTableConfig={
                                            isVizTableConfig(chartData?.config)
                                                ? chartData.config
                                                : undefined
                                        }
                                        chartName={chartData?.name}
                                        totalResults={
                                            chartResultsData
                                                ?.chartUnderlyingData?.rows
                                                .length ?? 0
                                        }
                                        columnOrder={
                                            chartResultsData
                                                ?.chartUnderlyingData
                                                ?.columns ?? []
                                        }
                                        getDownloadQueryUuid={
                                            getDownloadQueryUuid
                                        }
                                    />
                                )}
                            {activeTab === TabOption.CHART &&
                                echartsInstance &&
                                projectUuid && (
                                    <ChartDownload
                                        echartsInstance={echartsInstance}
                                        chartName={chartData?.name}
                                        projectUuid={projectUuid}
                                        disabled={!chartResultsData}
                                        totalResults={
                                            chartResultsData
                                                ?.chartUnderlyingData?.rows
                                                .length ?? 0
                                        }
                                        columnOrder={
                                            chartResultsData
                                                ?.chartUnderlyingData
                                                ?.columns ?? []
                                        }
                                        getDownloadQueryUuid={
                                            getDownloadQueryUuid
                                        }
                                    />
                                )}
                        </Group>
                    </Box>

                    {chartResultsError && (
                        <ErrorState error={chartResultsError.error} />
                    )}

                    {chartData && !isChartLoading && (
                        <Box
                            className={styles.paneBody}
                            data-padded={
                                activeTab === TabOption.CHART &&
                                !isVizTableConfig(chartData.config)
                            }
                        >
                            <ConditionalVisibility
                                isVisible={activeTab === TabOption.CHART}
                            >
                                {
                                    <>
                                        {isVizTableConfig(chartData.config) &&
                                            chartResultsData && (
                                                <Table
                                                    resultsRunner={
                                                        chartResultsData.resultsRunner
                                                    }
                                                    columnsConfig={
                                                        chartData.config.columns
                                                    }
                                                    flexProps={{
                                                        mah: 'calc(100vh - 250px)',
                                                    }}
                                                />
                                            )}
                                        {isVizBigNumberConfig(
                                            chartData.config,
                                        ) && (
                                            <BigNumberView
                                                spec={
                                                    chartResultsData?.chartSpec
                                                }
                                                isLoading={
                                                    isChartLoading ||
                                                    isChartResultsFetching
                                                }
                                                error={chartResultsError?.error}
                                                hasValueField={
                                                    !!chartData.config
                                                        .fieldConfig?.y?.length
                                                }
                                            />
                                        )}
                                        {!isVizTableConfig(chartData.config) &&
                                            !isVizBigNumberConfig(
                                                chartData.config,
                                            ) &&
                                            params.slug &&
                                            chartData.sql && (
                                                <ChartView
                                                    config={chartData.config}
                                                    spec={
                                                        chartResultsData?.chartSpec
                                                    }
                                                    isLoading={
                                                        isChartLoading ||
                                                        isChartResultsFetching
                                                    }
                                                    error={
                                                        chartResultsError?.error
                                                    }
                                                    onChartReady={
                                                        setEchartsInstance
                                                    }
                                                />
                                            )}
                                    </>
                                }
                            </ConditionalVisibility>
                            <ConditionalVisibility
                                isVisible={activeTab === TabOption.RESULTS}
                            >
                                {!isVizTableConfig(chartData.config) &&
                                    chartResultsData && (
                                        <ChartDataTable
                                            columnNames={
                                                chartResultsData
                                                    .chartUnderlyingData
                                                    ?.columns ?? []
                                            }
                                            rows={
                                                chartResultsData
                                                    .chartUnderlyingData
                                                    ?.rows ?? []
                                            }
                                            columnTypes={
                                                chartResultsData
                                                    .chartUnderlyingData
                                                    ?.columnTypes
                                            }
                                            columnsConfig={
                                                chartResultsData
                                                    .chartUnderlyingData
                                                    ?.columnsConfig
                                            }
                                            flexProps={{
                                                mah: '100%',
                                            }}
                                        />
                                    )}

                                {isVizTableConfig(chartData.config) &&
                                    chartResultsData && (
                                        <Table
                                            resultsRunner={
                                                chartResultsData.resultsRunner
                                            }
                                            columnsConfig={
                                                chartData.config.columns
                                            }
                                            flexProps={{
                                                mah: 'calc(100vh - 250px)',
                                            }}
                                        />
                                    )}
                            </ConditionalVisibility>
                        </Box>
                    )}
                </Paper>
            </Stack>
        </Page>
    );
};

const ViewSqlChartPage = () => {
    return (
        <Provider store={store}>
            <ViewSqlChart />
        </Provider>
    );
};
export default ViewSqlChartPage;
