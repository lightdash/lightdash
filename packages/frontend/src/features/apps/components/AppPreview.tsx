import {
    type AppSdkCaptureHold,
    type DataAppInsightAction,
    type DataAppInsightsPayload,
    type DataAppVizContext,
} from '@lightdash/common';
import { Group, Loader, Text } from '@mantine/core';
import { forwardRef } from 'react';
import AppIframePreview, {
    type AppIframePreviewHandle,
} from '../AppIframePreview';
import { getVisiblePreviewTokenError } from '../hooks/previewTokenQueryOptions';
import { useAppPreviewToken } from '../hooks/useAppPreviewToken';
import type {
    AppStateEvent,
    ElementSelectedEvent,
    ExternalRequestEvent,
    QueryEvent,
    SdkManifest,
} from '../hooks/useAppSdkBridge';
import { usePreviewOrigin } from '../previewOrigin';

export type AppPreviewProps = {
    projectUuid: string;
    appUuid: string;
    version: number;
    /** Bumping this changes the iframe URL to force a reload: the new query
     *  string defeats caching and flushes in-iframe state. */
    refreshKey: number;
    /** Send the iframe's metric queries with `invalidateCache` so the
     *  warehouse results cache is bypassed. */
    invalidateCache?: boolean;
    onQueryEvent?: (event: QueryEvent) => void;
    onExternalRequestEvent?: (event: ExternalRequestEvent) => void;
    /** Reports app-state reads/writes for the same inspector tab. */
    onAppStateEvent?: (event: AppStateEvent) => void;
    inspectorEnabled?: boolean;
    onElementSelected?: (event: ElementSelectedEvent) => void;
    onInspectorAvailabilityChange?: (available: boolean) => void;
    onScreenshotAvailabilityChange?: (available: boolean) => void;
    onInspectAtAvailabilityChange?: (available: boolean) => void;
    onInspectorCancelled?: () => void;
    lineageEnabled?: boolean;
    onLineageAvailabilityChange?: (available: boolean) => void;
    onLineageSelected?: (event: { queryUuid: string }) => void;
    lineageHighlightQueryUuid?: string | null;
    onLineageCancelled?: () => void;
    dataAppVizContext?: DataAppVizContext;
    dataAppVizMode?: boolean;
    onVizSubtotalsIntent?: (
        intentBody: unknown,
    ) => Promise<{ rows: DataAppVizContext['rows'] }>;
    onSdkManifest?: (manifest: SdkManifest) => void;
    /** Whether the app may mirror its own state into the page URL. */
    urlStateSync?: boolean;
    /** See `useAppSdkBridge`. */
    linkPageUrl?: string;
    /** The host's AI analysis of the current view, pushed into the app. */
    insights?: DataAppInsightsPayload | null;
    onInsightAction?: (action: DataAppInsightAction) => void;
    onInsightsInUse?: () => void;
    onInsightInstructionsChange?: (instructions: string | null) => void;
    analysisTextMaxChars?: number;
    onInsightAnalyseOnLoadChange?: (analyseOnLoad: boolean | null) => void;
    onMountedQueriesChange?: (queryUuids: string[]) => void;
    onCaptureHotkey?: () => void;
    /** A Design Mode hold key went down or came up inside the app. */
    onCaptureHold?: (hold: AppSdkCaptureHold) => void;
};

const AppPreview = forwardRef<AppIframePreviewHandle, AppPreviewProps>(
    (
        {
            projectUuid,
            appUuid,
            version,
            refreshKey,
            invalidateCache,
            onQueryEvent,
            onExternalRequestEvent,
            onAppStateEvent,
            inspectorEnabled,
            onElementSelected,
            onInspectorAvailabilityChange,
            onScreenshotAvailabilityChange,
            onInspectAtAvailabilityChange,
            onInspectorCancelled,
            lineageEnabled,
            onLineageAvailabilityChange,
            onLineageSelected,
            lineageHighlightQueryUuid,
            onLineageCancelled,
            dataAppVizContext,
            dataAppVizMode,
            onVizSubtotalsIntent,
            onSdkManifest,
            urlStateSync = true,
            linkPageUrl,
            insights,
            onInsightAction,
            onInsightsInUse,
            onInsightInstructionsChange,
            analysisTextMaxChars,
            onInsightAnalyseOnLoadChange,
            onMountedQueriesChange,
            onCaptureHotkey,
            onCaptureHold,
        },
        ref,
    ) => {
        const {
            data: token,
            isLoading,
            error,
        } = useAppPreviewToken(
            projectUuid,
            appUuid,
            version,
            dataAppVizMode ? 'chart' : 'builder',
        );

        const previewOrigin = usePreviewOrigin();
        const previewUrl = token
            ? `${previewOrigin}/api/apps/${appUuid}/versions/${version}/t/${token}/?r=${refreshKey}#transport=postMessage&projectUuid=${projectUuid}`
            : undefined;
        const visibleError = getVisiblePreviewTokenError(error, !!token);

        if (isLoading) {
            return (
                <Group gap="sm" p="md" justify="center">
                    <Loader size="sm" />
                    <Text size="sm" c="dimmed">
                        Loading preview...
                    </Text>
                </Group>
            );
        }

        if (visibleError) {
            return (
                <Text c="red" p="md" size="sm">
                    Failed to load preview:{' '}
                    {visibleError instanceof Error
                        ? visibleError.message
                        : 'Unknown error'}
                </Text>
            );
        }

        if (!previewUrl || !token) return null;

        return (
            <AppIframePreview
                ref={ref}
                src={previewUrl}
                previewToken={token}
                expectedPreviewOrigin={previewOrigin}
                projectUuid={projectUuid}
                appUuid={appUuid}
                identityKey={appUuid}
                invalidateCache={invalidateCache}
                onQueryEvent={onQueryEvent}
                onExternalRequestEvent={onExternalRequestEvent}
                onAppStateEvent={onAppStateEvent}
                inspectorEnabled={inspectorEnabled}
                onElementSelected={onElementSelected}
                onInspectorAvailabilityChange={onInspectorAvailabilityChange}
                onScreenshotAvailabilityChange={onScreenshotAvailabilityChange}
                onInspectAtAvailabilityChange={onInspectAtAvailabilityChange}
                onInspectorCancelled={onInspectorCancelled}
                lineageEnabled={lineageEnabled}
                onLineageAvailabilityChange={onLineageAvailabilityChange}
                onLineageSelected={onLineageSelected}
                lineageHighlightQueryUuid={lineageHighlightQueryUuid}
                onLineageCancelled={onLineageCancelled}
                capabilities={{ gsheetExport: true }}
                dataAppVizContext={dataAppVizContext}
                dataAppVizMode={dataAppVizMode}
                onVizSubtotalsIntent={onVizSubtotalsIntent}
                urlStateSync={urlStateSync}
                linkPageUrl={linkPageUrl}
                onSdkManifest={onSdkManifest}
                insights={insights}
                onInsightAction={onInsightAction}
                onInsightsInUse={onInsightsInUse}
                onInsightInstructionsChange={onInsightInstructionsChange}
                analysisTextMaxChars={analysisTextMaxChars}
                onInsightAnalyseOnLoadChange={onInsightAnalyseOnLoadChange}
                onMountedQueriesChange={onMountedQueriesChange}
                onCaptureHotkey={onCaptureHotkey}
                onCaptureHold={onCaptureHold}
            />
        );
    },
);

AppPreview.displayName = 'AppPreview';

export default AppPreview;
