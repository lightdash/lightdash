import { subject } from '@casl/ability';
import {
    ChartKind,
    isVizBigNumberConfig,
    isVizCartesianChartConfig,
    isVizPieChartConfig,
    isVizTableConfig,
    type DashboardSqlChartTile,
} from '@lightdash/common';
import { Box, Menu } from '@mantine/core';
import {
    IconAlertCircle,
    IconFilePencil,
    IconTableExport,
} from '@tabler/icons-react';
import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type FC,
} from 'react';
import { AskAiAgentButton } from '../../ee/features/aiCopilot/components/AskAiAgentMenuItem/AskAiAgentButton';
import { AskAiAgentMenuItem } from '../../ee/features/aiCopilot/components/AskAiAgentMenuItem/AskAiAgentMenuItem';
import useIsEmbedded from '../../ee/providers/Embed/useIsEmbedded';
import {
    dashboardParametersActions,
    selectInvalidateCache,
    selectParameterValues,
    selectRefreshCounter,
    useDashboardDispatch,
    useDashboardSelector,
    useTileDashboardParameterInputs,
} from '../../features/dashboard/store';
import {
    getFailedDataDefault,
    getMissingParameterReferences,
} from '../../features/parameters/utils/executedDataDefaults';
import { useSavedSqlChartResults } from '../../features/sqlRunner/hooks/useSavedSqlChartResults';
import useDashboardFiltersForTile from '../../hooks/dashboard/useDashboardFiltersForTile';
import { useConnectionBadges } from '../../hooks/useConnectionBadges';
import { useProjectUuid } from '../../hooks/useProjectUuid';
import useSearchParams from '../../hooks/useSearchParams';
import useApp from '../../providers/App/useApp';
import useDashboardContext from '../../providers/Dashboard/useDashboardContext';
import useDashboardTileStatusContext from '../../providers/Dashboard/useDashboardTileStatusContext';
import { useRegisterTileQuery } from '../../providers/Dashboard/useRegisterTileQuery';
import { getConnectionName } from '../common/connectionName';
import LinkMenuItem from '../common/LinkMenuItem';
import MantineIcon from '../common/MantineIcon';
import SuboptimalState from '../common/SuboptimalState/SuboptimalState';
import BigNumberView from '../DataViz/visualizations/BigNumberView';
import ChartView from '../DataViz/visualizations/ChartView';
import { Table } from '../DataViz/visualizations/Table';
import { NO_CELL_LIMITED_SCOPES } from '../ExportResults/exportCellEstimate';
import tileClasses from './DashboardTiles.module.css';
import ExportDataModal from './ExportDataModal';
import { getSqlTileParameterReport } from './sqlTileParameterReferences';
import TileBase from './TileBase';

interface Props extends Pick<
    React.ComponentProps<typeof TileBase>,
    'tile' | 'onEdit' | 'onDelete' | 'isEditMode'
> {
    tile: DashboardSqlChartTile;
    /** Hides the Ask AI action; the tile chrome itself stays unchanged. */
    minimal?: boolean;
    /**
     * Render via the embed-only API surface (JWT-authorized via dashboard
     * tile membership) instead of the registered chart endpoints.
     */
    isEmbed?: boolean;
    projectUuidOverride?: string;
    dashboardUuidOverride?: string;
}

/**
 * TODO
 * Handle minimal mode
 * handle tabs
 */
const DashboardOptions = memo(
    ({
        isEditMode,
        projectUuid,
        slug,
    }: {
        isEditMode: boolean;
        projectUuid: string;
        slug: string;
    }) => (
        <LinkMenuItem
            leftSection={<MantineIcon icon={IconFilePencil} />}
            href={`/projects/${projectUuid}/sql-runner/${slug}/edit`}
            disabled={isEditMode}
            target="_blank"
        >
            Edit SQL chart
        </LinkMenuItem>
    ),
);

const SqlChartTile: FC<Props> = ({
    tile,
    isEditMode,
    isEmbed,
    minimal,
    projectUuidOverride,
    dashboardUuidOverride,
    ...rest
}) => {
    const { user } = useApp();
    const isEmbedded = useIsEmbedded();
    const projectUuid = useProjectUuid();
    const dashboardUuid = useDashboardContext((c) => c.dashboard?.uuid);
    const effectiveProjectUuid = projectUuidOverride ?? projectUuid;
    const effectiveDashboardUuid = dashboardUuidOverride ?? dashboardUuid;
    const context = useSearchParams('context') || undefined;
    const savedSqlUuid = tile.properties.savedSqlUuid || undefined;
    const [isDataExportModalOpen, setIsDataExportModalOpen] = useState(false);
    const canManageSqlRunner = user.data?.ability?.can(
        'manage',
        subject('SqlRunner', {
            organizationUuid: user.data?.organizationUuid,
            projectUuid: effectiveProjectUuid,
        }),
    );
    const updateSqlChartTilesMetadata = useDashboardTileStatusContext(
        (c) => c.updateSqlChartTilesMetadata,
    );
    const appliedParameterValues = useDashboardSelector(selectParameterValues);
    const { dashboardValues: parameters, excludedParameterKeys } =
        useTileDashboardParameterInputs(tile.uuid, appliedParameterValues);
    const invalidateCache = useDashboardSelector(selectInvalidateCache);
    const refreshCounter = useDashboardSelector(selectRefreshCounter);
    const addParameterReferences = useDashboardContext(
        (c) => c.addParameterReferences,
    );
    const markTileScreenshotReady = useDashboardTileStatusContext(
        (c) => c.markTileScreenshotReady,
    );
    const markTileScreenshotErrored = useDashboardTileStatusContext(
        (c) => c.markTileScreenshotErrored,
    );
    const markEmbedTileComplete = useDashboardTileStatusContext(
        (c) => c.markEmbedTileComplete,
    );
    const dashboardFilters = useDashboardFiltersForTile(tile.uuid);

    const closeDataExportModal = useCallback(
        () => setIsDataExportModalOpen(false),
        [],
    );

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
    } = useSavedSqlChartResults(
        isEmbed
            ? {
                  projectUuid: effectiveProjectUuid,
                  savedSqlUuid,
                  context,
                  tileUuid: tile.uuid,
                  dashboardFilters,
                  dashboardSorts: [],
                  parameters,
                  excludedParameterKeys,
                  invalidateCache,
                  refreshCounter,
                  isEmbed: true,
              }
            : {
                  projectUuid: effectiveProjectUuid,
                  savedSqlUuid,
                  context,
                  dashboardUuid: effectiveDashboardUuid!,
                  tileUuid: tile.uuid,
                  dashboardFilters,
                  dashboardSorts: [],
                  parameters,
                  excludedParameterKeys,
                  invalidateCache,
                  refreshCounter,
              },
    );
    const connections = useConnectionBadges(effectiveProjectUuid);

    // Publish this tile's query as an AI analysis source once it settles.
    const sqlQueryUuid = chartResultsData?.queryUuid ?? null;
    const tileError = chartError ?? chartResultsError ?? null;
    const registration = useMemo(() => {
        const label =
            tile.properties.title || tile.properties.chartName || 'Chart';
        // Errors settle the tile before any loading guard: a failed chart
        // fetch leaves the dependent results query disabled with
        // isLoading: true forever, which would pin the dashboard in flight.
        if (tileError) {
            return {
                tileUuid: tile.uuid,
                queryUuid: sqlQueryUuid,
                label,
                status: 'error' as const,
            };
        }
        // Withdraw during background refetches too: a cached tab remount
        // keeps the old queryUuid while replacement results load, and stale
        // uuids must never be analysed.
        if (isChartLoading || isChartResultsLoading || isChartResultsFetching) {
            return null;
        }
        if (!sqlQueryUuid) return null;
        return {
            tileUuid: tile.uuid,
            queryUuid: sqlQueryUuid,
            label,
            status: 'ready' as const,
        };
    }, [
        sqlQueryUuid,
        tileError,
        isChartLoading,
        isChartResultsLoading,
        isChartResultsFetching,
        tile.uuid,
        tile.properties.title,
        tile.properties.chartName,
    ]);
    useRegisterTileQuery(registration);

    // Charts in Dashboard shouldn't have animation
    const specWithoutAnimation = useMemo(() => {
        if (!chartResultsData?.chartSpec) return chartResultsData?.chartSpec;
        return {
            ...chartResultsData.chartSpec,
            animation: false,
        };
    }, [chartResultsData?.chartSpec]);

    // Report the parameters this chart's SQL needs so the dashboard renders
    // controls for them. Derived from the SQL rather than the query response,
    // so the controls appear before the first (otherwise failing) run.
    const parameterReport = useMemo(
        () =>
            getSqlTileParameterReport({
                sql: chartData?.sql,
                hasError: !!chartError,
            }),
        [chartData?.sql, chartError],
    );

    useEffect(() => {
        if (parameterReport === null) return;
        addParameterReferences(tile.uuid, parameterReport.references);
    }, [addParameterReferences, tile.uuid, parameterReport]);

    const dispatch = useDashboardDispatch();
    const tileRun = useMemo(() => {
        const failed = getFailedDataDefault(chartResultsError);
        if (failed !== null)
            return {
                usedValues: {},
                ignoredKeys: [],
                failedDataDefaults: [failed],
            };
        const sentKeys = [
            ...Object.keys(parameters),
            ...(excludedParameterKeys ?? []),
        ];
        // A run refused for missing values ran without them; the rest it resolved, values unknown
        const missing = getMissingParameterReferences(chartResultsError);
        if (missing)
            return {
                usedValues: {},
                ignoredKeys: [
                    ...sentKeys,
                    ...(parameterReport?.references ?? []).filter(
                        (key) => !missing.includes(key),
                    ),
                ],
                failedDataDefaults: [],
            };
        return chartResultsData
            ? {
                  usedValues: chartResultsData.usedParametersValues,
                  ignoredKeys: sentKeys,
                  failedDataDefaults: [],
              }
            : null;
    }, [
        parameters,
        excludedParameterKeys,
        chartResultsError,
        chartResultsData,
        parameterReport,
    ]);
    useEffect(() => {
        if (tileRun)
            dispatch(
                dashboardParametersActions.setTileUsedParameterValues({
                    tileUuid: tile.uuid,
                    ...tileRun,
                }),
            );
    }, [dispatch, tile.uuid, tileRun]);

    // Update SQL chart columns in the dashboard context
    useEffect(() => {
        if (chartResultsData?.originalColumns) {
            updateSqlChartTilesMetadata(tile.uuid, {
                columns: Object.values(chartResultsData.originalColumns),
            });
        }
    }, [
        chartResultsData?.originalColumns,
        tile.uuid,
        updateSqlChartTilesMetadata,
    ]);

    useEffect(() => {
        if (!savedSqlUuid) {
            markTileScreenshotErrored(tile.uuid);
            return;
        }
        if (chartError || chartResultsError) {
            markTileScreenshotErrored(tile.uuid);
            return;
        }
        if (!isChartLoading && !isChartResultsLoading && chartResultsData) {
            markTileScreenshotReady(tile.uuid);
        }
    }, [
        savedSqlUuid,
        isChartLoading,
        isChartResultsLoading,
        chartResultsData,
        chartError,
        chartResultsError,
        tile.uuid,
        markTileScreenshotReady,
        markTileScreenshotErrored,
    ]);

    useEffect(() => {
        const hasLoadError = !savedSqlUuid || !!chartError;
        const hasResultsError = !!chartResultsError;
        const hasResults = !!chartResultsData;

        if (
            (!isChartLoading && hasLoadError) ||
            (!isChartResultsFetching && (hasResultsError || hasResults))
        ) {
            markEmbedTileComplete(tile.uuid);
        }
    }, [
        chartError,
        chartResultsData,
        chartResultsError,
        isChartLoading,
        isChartResultsFetching,
        markEmbedTileComplete,
        savedSqlUuid,
        tile.uuid,
    ]);

    const userCanExportData = user.data?.ability.can(
        'manage',
        subject('ExportCsv', {
            organizationUuid: chartData?.organization.organizationUuid,
            projectUuid: chartData?.project.projectUuid,
        }),
    );

    // No chart available or savedSqlUuid is undefined - which means that the chart was deleted
    if (chartData === undefined || !savedSqlUuid) {
        const errorMessage = !savedSqlUuid
            ? 'This SQL chart has been deleted.'
            : chartError?.error?.message || 'Error fetching chart';

        const tileTitle =
            tile.properties.title ||
            tile.properties.chartName ||
            'Deleted SQL chart';

        return (
            <TileBase
                isEditMode={isEditMode}
                chartName={tile.properties.chartName ?? ''}
                tile={tile}
                isLoading={!!savedSqlUuid && isChartLoading}
                hasError
                title={tileTitle}
                chartKind={null}
                {...rest}
            >
                {(!savedSqlUuid || !isChartLoading) && (
                    <SuboptimalState
                        icon={IconAlertCircle}
                        title={tileTitle}
                        description={errorMessage}
                    />
                )}
            </TileBase>
        );
    }

    const canAskAi = !minimal && !isEmbedded;
    const askAiProps = {
        projectUuid: effectiveProjectUuid,
        sqlChartUuid: chartData.savedSqlUuid,
        dashboardUuid: effectiveDashboardUuid,
        clickedFrom: 'dashboard_sql_chart_tile',
    } as const;
    const askAiTileActions = canAskAi
        ? {
              titleLeftIcon: <AskAiAgentButton {...askAiProps} />,
              mobileMenuItems: <AskAiAgentMenuItem {...askAiProps} />,
          }
        : {};

    // Chart data but no results
    if (chartResultsData === undefined) {
        return (
            <TileBase
                isEditMode={isEditMode}
                chartName={tile.properties.chartName ?? ''}
                tile={tile}
                title={tile.properties.title || tile.properties.chartName || ''}
                isLoading={isChartResultsLoading}
                hasError={!!chartResultsError}
                chartKind={chartData.config.type}
                connectionName={getConnectionName(
                    connections,
                    chartData.warehouseConnectionUuid,
                )}
                {...askAiTileActions}
                {...rest}
                titleHref={`/projects/${effectiveProjectUuid}/sql-runner/${chartData.slug}`}
                extraMenuItems={
                    effectiveProjectUuid &&
                    canManageSqlRunner &&
                    chartData.slug && (
                        <DashboardOptions
                            isEditMode={isEditMode}
                            projectUuid={effectiveProjectUuid}
                            slug={chartData.slug}
                        />
                    )
                }
            >
                {chartResultsError && (
                    <SuboptimalState
                        icon={IconAlertCircle}
                        title={tile.properties.chartName}
                        description={
                            chartResultsError?.error?.message ||
                            'Error running query'
                        }
                    />
                )}
            </TileBase>
        );
    }

    const bigNumberConfig = isVizBigNumberConfig(chartData.config)
        ? chartData.config
        : undefined;

    // Chart available & results available!
    return (
        <TileBase
            isEditMode={isEditMode}
            chartName={tile.properties.chartName ?? ''}
            titleHref={`/projects/${effectiveProjectUuid}/sql-runner/${chartData.slug}`}
            tile={tile}
            title={tile.properties.title || tile.properties.chartName || ''}
            chartKind={chartData.config.type}
            connectionName={getConnectionName(
                connections,
                chartData.warehouseConnectionUuid,
            )}
            fullWidth={chartData.config.type === ChartKind.TABLE}
            {...askAiTileActions}
            {...rest}
            extraMenuItems={
                effectiveProjectUuid &&
                (canManageSqlRunner || userCanExportData) && (
                    <>
                        {canManageSqlRunner && (
                            <DashboardOptions
                                isEditMode={isEditMode}
                                projectUuid={effectiveProjectUuid}
                                slug={chartData.slug}
                            />
                        )}
                        <Menu.Item
                            leftSection={<MantineIcon icon={IconTableExport} />}
                            disabled={isEditMode}
                            onClick={() => setIsDataExportModalOpen(true)}
                        >
                            Download data
                        </Menu.Item>
                    </>
                )
            }
        >
            {chartData.config.type === ChartKind.TABLE &&
                isVizTableConfig(chartData.config) && (
                    // So that the Table tile isn't cropped by the overflow
                    <Box
                        w="100%"
                        h="100%"
                        className={tileClasses.scrollContainer}
                    >
                        <Table
                            resultsRunner={chartResultsData.resultsRunner}
                            columnsConfig={chartData.config.columns}
                            flexProps={{
                                mah: '100%',
                            }}
                        />
                    </Box>
                )}
            {bigNumberConfig && (
                <BigNumberView
                    spec={chartResultsData.chartSpec}
                    isLoading={isChartResultsFetching}
                    error={undefined}
                    hasValueField={!!bigNumberConfig.fieldConfig?.y?.length}
                />
            )}
            {(isVizCartesianChartConfig(chartData.config) ||
                isVizPieChartConfig(chartData.config)) && (
                <ChartView
                    config={chartData.config}
                    spec={specWithoutAnimation}
                    isLoading={isChartResultsFetching}
                    error={undefined}
                    className={tileClasses.chartView}
                />
            )}
            <ExportDataModal
                isOpen={isDataExportModalOpen}
                onClose={closeDataExportModal}
                projectUuid={effectiveProjectUuid!}
                totalResults={
                    chartResultsData.chartUnderlyingData?.rows.length ?? 0
                }
                getDownloadQueryUuid={getDownloadQueryUuid}
                showTableNames
                chartName={tile.properties.title || chartData.name}
                columnOrder={chartResultsData.chartUnderlyingData?.columns}
                cellLimitedScopes={NO_CELL_LIMITED_SCOPES}
            />
        </TileBase>
    );
};

export default SqlChartTile;
