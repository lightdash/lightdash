import {
    type ApiErrorDetail,
    type ComposerChartWithDetails,
    type ParametersValuesMap,
} from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Center,
    Group,
    SegmentedControl,
    Stack,
    Text,
    Tooltip,
} from '@mantine/core';
import * as Sentry from '@sentry/react';
import { IconExternalLink } from '@tabler/icons-react';
import clsx from 'clsx';
import { useState, type FC } from 'react';
import { Link } from 'react-router';
import ErrorState from '../../../../../components/common/ErrorState';
import MantineIcon from '../../../../../components/common/MantineIcon';
import { ComposerChartVisualization } from '../../../../../features/composerCharts/components/ComposerChartVisualization';
import { ComposerTileLineage } from '../../../../../features/composerCharts/components/ComposerTileLineage';
import {
    COMPOSER_CHART_SENTRY_TAGS,
    useComposerChartDraw,
} from '../../../../../features/composerCharts/hooks/useComposerChartDraw';
import { useComposerChartPageRun } from '../../../../../features/composerCharts/hooks/useComposerChartPage';
import { useComposerChart } from '../../../../../features/composerCharts/hooks/useComposerChartRun';
import { ArtifactLoadingSketch } from '../../../../../features/composerCharts/lineage/ArtifactLoadingSketch';
import { ComposerRunParametersContext } from '../../../../../features/composerCharts/lineage/composerRunParametersContext';
import { useUiStrings } from '../../../../providers/Embed/useUiStrings';
import {
    clearPreview,
    type ComposerChartPreviewData,
} from '../../store/aiArtifactSlice';
import { useAiAgentStoreDispatch } from '../../store/hooks';
import styles from './AiArtifactPanel.module.css';
import { ArtifactWindowControls } from './ArtifactFocusToggle';
import { ArtifactPanelHeading } from './ArtifactPanelHeading';

const noop = () => {};
const NO_PARAMETERS: ParametersValuesMap = {};
const NO_RUN_PARAMETERS: Record<string, ParametersValuesMap> = {};

const toErrorDetail = (message: string): ApiErrorDetail => ({
    name: 'Error',
    statusCode: 500,
    message,
    data: {},
});

type View = 'chart' | 'lineage';

type Props = {
    composerChartPreview: ComposerChartPreviewData;
};

/** The chart and its lineage from one run of the chart page's query, toggled like a composer artifact. */
const ComposerChartPreviewContent: FC<{
    projectUuid: string;
    chart: ComposerChartWithDetails;
    chartUrl: string;
    onClose: () => void;
}> = ({ projectUuid, chart, chartUrl, onClose }) => {
    const getUiString = useUiStrings();
    const [view, setView] = useState<View>('chart');
    const { runQuery, run } = useComposerChartPageRun({
        projectUuid,
        chart,
        parameters: NO_PARAMETERS,
    });
    const {
        draw,
        results,
        rows,
        error: drawError,
    } = useComposerChartDraw({ projectUuid, chart, run, title: chart.name });
    const runError = runQuery.error?.error ?? null;
    const errorMessage = runError?.message ?? drawError;

    const visualization =
        errorMessage !== null ? (
            <ErrorState error={runError ?? toErrorDetail(errorMessage)} />
        ) : !draw || !results.hasFetchedAllRows ? (
            <ArtifactLoadingSketch />
        ) : (
            <Sentry.ErrorBoundary
                beforeCapture={(scope) =>
                    scope.setTags(COMPOSER_CHART_SENTRY_TAGS)
                }
                fallback={({ error }) => (
                    <ErrorState
                        error={toErrorDetail(
                            error instanceof Error
                                ? error.message
                                : String(error),
                        )}
                    />
                )}
            >
                <Box h="100%">
                    <ComposerChartVisualization
                        key={chart.versionUuid}
                        projectUuid={projectUuid}
                        composerChartUuid={chart.uuid}
                        dashboardUuid={null}
                        tileUuid={null}
                        isDashboard={false}
                        isTitleHidden
                        minimal={false}
                        draw={draw}
                        results={results}
                        rows={rows}
                        onScreenshotReady={noop}
                        onScreenshotError={noop}
                    />
                </Box>
            </Sentry.ErrorBoundary>
        );

    // Per-node rows and statuses come from the same run that draws the chart
    const lineage = (
        <ComposerRunParametersContext.Provider
            value={run?.usedParameterValuesByNodeId ?? NO_RUN_PARAMETERS}
        >
            <ComposerTileLineage
                projectUuid={projectUuid}
                pipeline={chart.pipeline}
                run={run}
                runError={runError?.message ?? null}
                chart={null}
                layout="stacked"
            />
        </ComposerRunParametersContext.Provider>
    );

    return (
        <Stack gap="md" h="100%" mih={0}>
            <Box className={clsx(styles.head, styles.flushHead)}>
                <ArtifactPanelHeading
                    title={chart.name}
                    description={chart.description ?? null}
                    marker={null}
                    descriptionDisplay="expandable"
                />
                <Group gap={4} className={styles.headRight}>
                    <SegmentedControl
                        mr={4}
                        classNames={{
                            root: styles.viewToggle,
                            label: styles.viewToggleLabel,
                        }}
                        value={view}
                        onChange={(next) =>
                            setView(next === 'lineage' ? 'lineage' : 'chart')
                        }
                        data={[
                            {
                                label: getUiString(
                                    'aiAgent.composer.view.chart',
                                ),
                                value: 'chart',
                            },
                            {
                                label: getUiString(
                                    'aiAgent.composer.view.lineage',
                                ),
                                value: 'lineage',
                            },
                        ]}
                    />
                    <Tooltip label="Open chart">
                        <ActionIcon
                            component={Link}
                            to={chartUrl}
                            target="_blank"
                            rel="noreferrer"
                            size="sm"
                            aria-label="Open chart"
                        >
                            <MantineIcon icon={IconExternalLink} />
                        </ActionIcon>
                    </Tooltip>
                    <ArtifactWindowControls onClose={onClose} separated />
                </Group>
            </Box>
            <Box flex={1} mih={0}>
                {view === 'lineage' ? lineage : visualization}
            </Box>
        </Stack>
    );
};

/** A space-owned composer chart linked from an answer, drawn beside the chat. */
export const AiComposerChartPreviewPanel: FC<Props> = ({
    composerChartPreview,
}) => {
    const getUiString = useUiStrings();
    const dispatch = useAiAgentStoreDispatch();
    const { projectUuid, composerChartUuidOrSlug } = composerChartPreview;
    const chartQuery = useComposerChart(projectUuid, composerChartUuidOrSlug);
    const chart = chartQuery.data;
    const chartUrl = `/projects/${projectUuid}/composer-charts/${composerChartUuidOrSlug}`;
    const onClose = () => dispatch(clearPreview());

    // As on its page: a chart the user cannot open, or one a dashboard owns, is not shown
    if (chartQuery.isError || (chart && chart.owner.type !== 'space')) {
        return (
            <div className={styles.floatingPanel}>
                <Center className={styles.loading}>
                    <Stack gap="xs" align="center">
                        <Text size="xs" c="dimmed" ta="center">
                            {chartQuery.error?.error.message ??
                                getUiString('aiAgent.composer.chartNotFound')}
                        </Text>
                        <ArtifactWindowControls
                            onClose={onClose}
                            separated={false}
                        />
                    </Stack>
                </Center>
            </div>
        );
    }

    if (!chart) {
        return (
            <div className={styles.floatingPanel}>
                <Box className={styles.floatingContent}>
                    <Group justify="flex-end">
                        <ArtifactWindowControls
                            onClose={onClose}
                            separated={false}
                        />
                    </Group>
                    <Box flex={1} mih={0}>
                        <ArtifactLoadingSketch />
                    </Box>
                </Box>
            </div>
        );
    }

    return (
        <div className={styles.floatingPanel}>
            <Box className={clsx(styles.floatingContent, styles.flushContent)}>
                <ComposerChartPreviewContent
                    key={chart.uuid}
                    projectUuid={projectUuid}
                    chart={chart}
                    chartUrl={chartUrl}
                    onClose={onClose}
                />
            </Box>
        </div>
    );
};
