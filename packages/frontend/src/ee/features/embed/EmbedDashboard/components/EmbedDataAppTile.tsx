import {
    hashStringToBase36,
    type DashboardDataAppTile,
} from '@lightdash/common';
import { Box, Loader, Stack } from '@mantine/core';
import { IconAppsOff } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, type FC } from 'react';
import SuboptimalState from '../../../../../components/common/SuboptimalState/SuboptimalState';
import DashboardDataAppIframe from '../../../../../components/DashboardTiles/DashboardDataAppIframe';
import TileBase from '../../../../../components/DashboardTiles/TileBase';
import { getVisiblePreviewTokenError } from '../../../../../features/apps/hooks/previewTokenQueryOptions';
import { useEmbedAppPreviewToken } from '../../../../../features/apps/hooks/useEmbedAppPreviewToken';
import { usePreviewOrigin } from '../../../../../features/apps/previewOrigin';
import {
    selectInvalidateCache,
    selectParameterControls,
    selectRefreshCounter,
    useDashboardSelector,
} from '../../../../../features/dashboard/store';
import useDashboardFiltersForTile from '../../../../../hooks/dashboard/useDashboardFiltersForTile';
import useDashboardTileStatusContext from '../../../../../providers/Dashboard/useDashboardTileStatusContext';
import { convertDateDashboardFilters } from '../../../../../utils/dateFilter';

type Props = {
    tile: DashboardDataAppTile;
    projectUuid: string;
};

/**
 * Embed-mode counterpart to `DashboardDataAppTile`. Mints the preview token
 * via the embed-specific endpoint (which gates on the embed's dashboard
 * allowlist) and stamps tile-scoped dashboard filters onto the iframe URL
 * the same way as the non-embed tile.
 *
 * Unlike the non-embed tile, this one has no edit menu, no comments, no
 * preview-project detection, and no per-user ability checks. Cross-project
 * apps (preview environments) surface as a backend 404 — rendered here as
 * the "Data app not available" placeholder.
 */
const EmbedDataAppTile: FC<Props> = ({ tile, projectUuid }) => {
    const {
        properties: { title, appUuid, appDeletedAt },
        uuid,
    } = tile;

    const tileDashboardFilters = useDashboardFiltersForTile(uuid);
    const dashboardFiltersForApp = useMemo(
        () => convertDateDashboardFilters(tileDashboardFilters),
        [tileDashboardFilters],
    );

    const previewOrigin = usePreviewOrigin();
    // Skip the round-trip when the backend already flagged the app as gone.
    const shouldFetch = !!projectUuid && !!appUuid && !appDeletedAt;
    const tokenQuery = useEmbedAppPreviewToken(
        shouldFetch ? projectUuid : undefined,
        shouldFetch ? appUuid : undefined,
    );

    // Bumping the URL whenever filters change forces the iframe to remount so
    // its mount-time metric queries re-fire — matching DashboardDataAppTile.
    // Hash instead of serialize so the URL doesn't 502 on large dashboards.
    const filtersKey = useMemo(
        () => hashStringToBase36(JSON.stringify(dashboardFiltersForApp)),
        [dashboardFiltersForApp],
    );

    // A dashboard refresh reloads the iframe so its queries re-fire
    const invalidateCache = useDashboardSelector(selectInvalidateCache);
    const refreshCounter = useDashboardSelector(selectRefreshCounter);

    const previewUrl = tokenQuery.data
        ? `${previewOrigin}/api/apps/${appUuid}/versions/${tokenQuery.data.version}/t/${tokenQuery.data.token}/?f=${filtersKey}&r=${refreshCounter}#transport=postMessage&projectUuid=${projectUuid}`
        : undefined;

    const visibleTokenError = getVisiblePreviewTokenError(
        tokenQuery.error,
        !!tokenQuery.data,
    );
    const statusCode = visibleTokenError?.error?.statusCode;
    const isNotFound = !!appDeletedAt || statusCode === 404;
    const isForbidden = statusCode === 403;
    const hasLoadError = isNotFound || isForbidden || !!visibleTokenError;
    const markEmbedTileComplete = useDashboardTileStatusContext(
        (c) => c.markEmbedTileComplete,
    );
    const markTileScreenshotErrored = useDashboardTileStatusContext(
        (c) => c.markTileScreenshotErrored,
    );
    const iframeKey = tokenQuery.data
        ? `${appUuid}:${tokenQuery.data.version}:${filtersKey}:${refreshCounter}`
        : null;
    const loadedIframeKey = useRef<string | null>(null);
    const handleIframeLoad = useCallback(() => {
        loadedIframeKey.current = iframeKey;
        markEmbedTileComplete(uuid);
    }, [iframeKey, markEmbedTileComplete, uuid]);
    const hasParameterControls = useDashboardSelector(
        (state) => selectParameterControls(state) !== null,
    );
    // With controls, a new load cycle that keeps the iframe (a parameter pick) gets no load event
    useEffect(() => {
        if (
            hasParameterControls &&
            iframeKey !== null &&
            loadedIframeKey.current === iframeKey
        )
            markEmbedTileComplete(uuid);
    }, [hasParameterControls, iframeKey, markEmbedTileComplete, uuid]);

    useEffect(() => {
        if (!hasLoadError) return;
        markEmbedTileComplete(uuid);
        markTileScreenshotErrored(uuid);
    }, [hasLoadError, markEmbedTileComplete, markTileScreenshotErrored, uuid]);

    return (
        <TileBase
            tile={tile}
            title={title}
            isEditMode={false}
            onDelete={() => {}}
            onEdit={() => {}}
        >
            <Box className="non-draggable" flex={1} mih={0}>
                {isNotFound ? (
                    <SuboptimalState
                        icon={IconAppsOff}
                        title="Data app not available"
                        description="This data app no longer exists or hasn't finished building yet."
                    />
                ) : isForbidden ? (
                    <SuboptimalState
                        icon={IconAppsOff}
                        title="No access"
                        description="This data app isn't authorized for this embed."
                    />
                ) : tokenQuery.isLoading || !previewUrl || !tokenQuery.data ? (
                    <Stack align="center" justify="center" h="100%">
                        <Loader size="sm" />
                    </Stack>
                ) : (
                    // Marks screenshot-ready once the app's queries go quiet.
                    <DashboardDataAppIframe
                        key={iframeKey ?? undefined}
                        tileUuid={uuid}
                        src={previewUrl}
                        previewToken={tokenQuery.data.token}
                        expectedPreviewOrigin={previewOrigin}
                        projectUuid={projectUuid}
                        appUuid={appUuid}
                        identityKey={`${appUuid}:${tokenQuery.data.version}`}
                        dashboardFilters={dashboardFiltersForApp}
                        invalidateCache={invalidateCache}
                        onIframeLoad={handleIframeLoad}
                    />
                )}
            </Box>
        </TileBase>
    );
};

export default EmbedDataAppTile;
