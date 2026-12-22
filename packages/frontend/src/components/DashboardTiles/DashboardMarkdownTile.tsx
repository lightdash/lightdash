import {
    EMBED_MINIMAL_SEARCH_PARAM,
    getMarkdownTileRenderRules,
    HTML_SANITIZE_MARKDOWN_TILE_EXPORT_RULES,
    MARKDOWN_TILE_CLASS,
    sanitizeHtml,
    type DashboardMarkdownTile,
} from '@lightdash/common';
import { Box, Menu, useMantineColorScheme } from '@mantine/core';
import { IconCopy } from '@tabler/icons-react';
import MarkdownPreview from '@uiw/react-markdown-preview';
import React, { useCallback, useMemo, useState, type FC } from 'react';
import rehypeExternalLinks from 'rehype-external-links';
import { v4 as uuid4 } from 'uuid';
import useEmbed from '../../ee/providers/Embed/useEmbed';
import { DashboardTileComments } from '../../features/comments';
import {
    selectDashboardTiles,
    useDashboardSelector,
} from '../../features/dashboard/store';
import { appendNewTilesToBottom } from '../../hooks/dashboard/useDashboard';
import useDashboardStorage from '../../hooks/dashboard/useDashboardStorage';
import { isCaptureRender } from '../../hooks/resultsFirstPage';
import useDashboardContext from '../../providers/Dashboard/useDashboardContext';
import { markdownUrlTransform } from '../../utils/markdownUtils';
import MantineIcon from '../common/MantineIcon';
import styles from './DashboardMarkdownTile.module.css';
import TileBase from './TileBase/index';

export type Props = Pick<
    React.ComponentProps<typeof TileBase>,
    'tile' | 'onEdit' | 'onDelete' | 'isEditMode' | 'minimal'
> & {
    tile: DashboardMarkdownTile;
};

const MarkdownTile: FC<Props> = (props) => {
    const { colorScheme } = useMantineColorScheme();

    const {
        tile: {
            properties: { title, content, hideFrame },
            uuid,
        },
        isEditMode,
        minimal,
    } = props;
    // With the SDK the tile is on another site's page, where no path is known to be the app
    const isAppPage = useEmbed().mode !== 'sdk';
    const isExport =
        minimal === true ||
        isCaptureRender() ||
        new URLSearchParams(window.location.search).get(
            EMBED_MINIMAL_SEARCH_PARAM,
        ) === 'true';
    const sanitizedContent = useMemo(
        () =>
            sanitizeHtml(
                content,
                isExport
                    ? HTML_SANITIZE_MARKDOWN_TILE_EXPORT_RULES
                    : getMarkdownTileRenderRules({
                          pageUrl: window.location.href,
                          isAppPage,
                      }),
            ),
        [content, isExport, isAppPage],
    );

    const [isCommentsMenuOpen, setIsCommentsMenuOpen] = useState(false);
    const showComments = useDashboardContext(
        (c) => c.dashboardCommentsCheck?.canViewDashboardComments,
    );
    const dashboardTiles = useDashboardSelector(selectDashboardTiles);
    const { getUnsavedDashboardTiles } = useDashboardStorage();
    const tileHasComments = useDashboardContext((c) => c.hasTileComments(uuid));
    const setDashboardTiles = useDashboardContext((c) => c.setDashboardTiles);
    const setHaveTilesChanged = useDashboardContext(
        (c) => c.setHaveTilesChanged,
    );
    const dashboardUuid = useDashboardContext((c) => c.dashboard?.uuid);

    const dashboardComments = useMemo(
        () =>
            !!showComments && (
                <DashboardTileComments
                    opened={isCommentsMenuOpen}
                    onOpen={() => setIsCommentsMenuOpen(true)}
                    onClose={() => setIsCommentsMenuOpen(false)}
                    dashboardTileUuid={props.tile.uuid}
                />
            ),
        [showComments, isCommentsMenuOpen, props.tile.uuid],
    );

    const handleDuplicate = useCallback(() => {
        const newTile: DashboardMarkdownTile = {
            ...props.tile,
            uuid: uuid4(),
        };

        const unsavedDashboardTiles = dashboardUuid
            ? getUnsavedDashboardTiles(dashboardUuid)
            : [];
        const existingTiles =
            unsavedDashboardTiles.length > 0
                ? unsavedDashboardTiles
                : dashboardTiles;

        setDashboardTiles(
            appendNewTilesToBottom(existingTiles || [], [newTile]),
        );
        setHaveTilesChanged(true);
    }, [
        props.tile,
        dashboardUuid,
        getUnsavedDashboardTiles,
        dashboardTiles,
        setDashboardTiles,
        setHaveTilesChanged,
    ]);

    return (
        <TileBase
            title={hideFrame ? '' : title}
            transparent={hideFrame}
            lockHeaderVisibility={isCommentsMenuOpen}
            visibleHeaderElement={
                tileHasComments ? dashboardComments : undefined
            }
            extraHeaderElement={tileHasComments ? undefined : dashboardComments}
            extraMenuItems={
                isEditMode && (
                    <Menu.Item
                        leftSection={<MantineIcon icon={IconCopy} />}
                        onClick={handleDuplicate}
                    >
                        Duplicate
                    </Menu.Item>
                )
            }
            {...props}
        >
            <Box className={`non-draggable ${styles.markdownContainer}`}>
                <div data-color-mode={colorScheme}>
                    <MarkdownPreview
                        urlTransform={markdownUrlTransform}
                        className={MARKDOWN_TILE_CLASS}
                        source={sanitizedContent}
                        rehypePlugins={[
                            [rehypeExternalLinks, { target: '_blank' }],
                        ]}
                    />
                </div>
            </Box>
        </TileBase>
    );
};

export default MarkdownTile;
