import {
    type ApiErrorDetail,
    type ComposerChartWithDetails,
} from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Center,
    Group,
    Stack,
    Text,
    Tooltip,
} from '@mantine/core';
import * as Sentry from '@sentry/react';
import { IconExternalLink } from '@tabler/icons-react';
import { type FC } from 'react';
import { Link } from 'react-router';
import ErrorState from '../../../../../components/common/ErrorState';
import MantineIcon from '../../../../../components/common/MantineIcon';
import { ComposerChartVisualization } from '../../../../../features/composerCharts/components/ComposerChartVisualization';
import {
    COMPOSER_CHART_SENTRY_TAGS,
    useComposerChartDraw,
} from '../../../../../features/composerCharts/hooks/useComposerChartDraw';
import { useComposerChartPageRun } from '../../../../../features/composerCharts/hooks/useComposerChartPage';
import { useComposerChart } from '../../../../../features/composerCharts/hooks/useComposerChartRun';
import { ArtifactLoadingSketch } from '../../../../../features/composerCharts/lineage/ArtifactLoadingSketch';
import {
    clearPreview,
    type ComposerChartPreviewData,
} from '../../store/aiArtifactSlice';
import { useAiAgentStoreDispatch } from '../../store/hooks';
import artifactStyles from './AiArtifactPanel.module.css';
import { ArtifactWindowControls } from './ArtifactFocusToggle';
import { ArtifactPanelHeading } from './ArtifactPanelHeading';

const noop = () => {};
const NO_PARAMETERS = {};

const toErrorDetail = (message: string): ApiErrorDetail => ({
    name: 'Error',
    statusCode: 500,
    message,
    data: {},
});

type Props = {
    composerChartPreview: ComposerChartPreviewData;
};

const ComposerChartPreviewBody: FC<{
    projectUuid: string;
    chart: ComposerChartWithDetails;
}> = ({ projectUuid, chart }) => {
    // The same run as the chart's page, with its default parameters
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

    if (errorMessage !== null) {
        return <ErrorState error={runError ?? toErrorDetail(errorMessage)} />;
    }
    if (!draw || !results.hasFetchedAllRows) {
        return <ArtifactLoadingSketch />;
    }
    return (
        <Sentry.ErrorBoundary
            beforeCapture={(scope) => scope.setTags(COMPOSER_CHART_SENTRY_TAGS)}
            fallback={({ error }) => (
                <ErrorState
                    error={toErrorDetail(
                        error instanceof Error ? error.message : String(error),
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
};

/** A space-owned composer chart linked from an answer, drawn beside the chat. */
export const AiComposerChartPreviewPanel: FC<Props> = ({
    composerChartPreview,
}) => {
    const dispatch = useAiAgentStoreDispatch();
    const { projectUuid, composerChartUuidOrSlug } = composerChartPreview;
    const chartQuery = useComposerChart(projectUuid, composerChartUuidOrSlug);
    const chart = chartQuery.data;
    const chartUrl = `/projects/${projectUuid}/composer-charts/${composerChartUuidOrSlug}`;

    const windowControls = (separated: boolean) => (
        <ArtifactWindowControls
            onClose={() => dispatch(clearPreview())}
            separated={separated}
        />
    );

    // As on its page: a chart the user cannot open, or one a dashboard owns, is not shown
    if (chartQuery.isError || (chart && chart.owner.type !== 'space')) {
        return (
            <div className={artifactStyles.floatingPanel}>
                <Center className={artifactStyles.loading}>
                    <Stack gap="xs" align="center">
                        <Text size="xs" c="dimmed" ta="center">
                            {chartQuery.error?.error.message ??
                                'Composer chart not found'}
                        </Text>
                        {windowControls(false)}
                    </Stack>
                </Center>
            </div>
        );
    }

    if (!chart) {
        return (
            <div className={artifactStyles.floatingPanel}>
                <Box className={artifactStyles.floatingContent}>
                    <Group justify="flex-end">{windowControls(false)}</Group>
                    <Box flex={1} mih={0}>
                        <ArtifactLoadingSketch />
                    </Box>
                </Box>
            </div>
        );
    }

    return (
        <div className={artifactStyles.floatingPanel}>
            <div className={artifactStyles.floatingContent}>
                <div className={artifactStyles.head}>
                    <ArtifactPanelHeading
                        title={chart.name}
                        description={chart.description ?? null}
                        marker={null}
                        descriptionDisplay="expandable"
                    />
                    <Group gap={2} className={artifactStyles.headRight}>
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
                        {windowControls(true)}
                    </Group>
                </div>
                <Box flex={1} mih={0}>
                    <ComposerChartPreviewBody
                        key={chart.uuid}
                        projectUuid={projectUuid}
                        chart={chart}
                    />
                </Box>
            </div>
        </div>
    );
};
