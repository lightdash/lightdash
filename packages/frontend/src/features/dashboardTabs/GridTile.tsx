import {
    assertUnreachable,
    DashboardTileTypes,
    type DashboardTab,
    type Dashboard as IDashboard,
} from '@lightdash/common';
import { Box } from '@mantine/core';
import { memo, useContext, type FC, type MouseEvent } from 'react';
import ChartTile from '../../components/DashboardTiles/DashboardChartTile';
import DataAppTile from '../../components/DashboardTiles/DashboardDataAppTile';
import HeadingTile from '../../components/DashboardTiles/DashboardHeadingTile';
import LoomTile from '../../components/DashboardTiles/DashboardLoomTile';
import MarkdownTile from '../../components/DashboardTiles/DashboardMarkdownTile';
import SqlChartTile from '../../components/DashboardTiles/DashboardSqlChartTile';
import TileBase from '../../components/DashboardTiles/TileBase';
import UnmetRequirementsPlaceholder from '../../components/DashboardTiles/UnmetRequirementsPlaceholder';
import DashboardComposerChartTile from '../composerCharts/components/DashboardComposerChartTile';
import { ReadOnlyDashboardContext } from '../dashboard/ReadOnlyDashboardContext';
import ErrorBoundary from '../errorBoundary/ErrorBoundary';
import styles from './tabs.module.css';

type GridTileProps = Pick<
    React.ComponentProps<typeof TileBase>,
    'tile' | 'onEdit' | 'onDelete' | 'isEditMode'
> & {
    tabs?: DashboardTab[];
    onAddTiles: (
        tiles: IDashboard['tiles'][number][],
        // Map of new tile UUID → source tile UUID, so dashboard filter `tileTargets` are copied from the source.
        tileUuidMapping?: Record<string, string>,
    ) => Promise<void>;
    locked: boolean;
};

const GridTileInner: FC<GridTileProps> = memo((props) => {
    const { tile } = props;
    // Read-only tiles render as in an export: no menus, no editing
    const minimal = useContext(ReadOnlyDashboardContext);

    if (props.locked) {
        // Allow non-filterable tiles to show even when locked.
        if (tile.type === DashboardTileTypes.MARKDOWN) {
            return <MarkdownTile {...props} tile={tile} minimal={minimal} />;
        }
        if (tile.type === DashboardTileTypes.LOOM) {
            return <LoomTile {...props} tile={tile} minimal={minimal} />;
        }
        if (tile.type === DashboardTileTypes.HEADING) {
            return <HeadingTile {...props} tile={tile} />;
        }
        if (tile.type === DashboardTileTypes.DATA_APP) {
            return <DataAppTile {...props} tile={tile} />;
        }
        if (tile.type === DashboardTileTypes.COMPOSER_CHART) {
            return (
                <DashboardComposerChartTile
                    {...props}
                    tile={tile}
                    minimal={minimal}
                />
            );
        }

        return (
            <Box h="100%">
                <TileBase
                    isLoading={false}
                    title={''}
                    {...props}
                    minimal={minimal}
                >
                    <UnmetRequirementsPlaceholder />
                </TileBase>
            </Box>
        );
    }

    switch (tile.type) {
        case DashboardTileTypes.SAVED_CHART:
            return <ChartTile {...props} tile={tile} minimal={minimal} />;
        case DashboardTileTypes.MARKDOWN:
            return <MarkdownTile {...props} tile={tile} minimal={minimal} />;
        case DashboardTileTypes.LOOM:
            return <LoomTile {...props} tile={tile} minimal={minimal} />;
        case DashboardTileTypes.SQL_CHART:
            return <SqlChartTile {...props} tile={tile} minimal={minimal} />;
        case DashboardTileTypes.HEADING:
            return <HeadingTile {...props} tile={tile} />;
        case DashboardTileTypes.DATA_APP:
            return <DataAppTile {...props} tile={tile} />;
        case DashboardTileTypes.COMPOSER_CHART:
            return (
                <DashboardComposerChartTile
                    {...props}
                    tile={tile}
                    minimal={minimal}
                />
            );
        default: {
            return assertUnreachable(
                tile,
                `Dashboard tile type "${props.tile.type}" not recognised`,
            );
        }
    }
});

// A tile's menus and modals render outside it but still bubble through it in
// React, so without this a press on one would start dragging the tile
const stopPressFromOutsideTile = (event: MouseEvent<HTMLDivElement>) => {
    if (
        event.target instanceof Node &&
        !event.currentTarget.contains(event.target)
    ) {
        event.stopPropagation();
    }
};

const GridTile: FC<GridTileProps> = (props) => (
    <div
        className={styles.tilePressBoundary}
        onMouseDown={props.isEditMode ? stopPressFromOutsideTile : undefined}
    >
        <ErrorBoundary wrapper={{ h: '100%', w: '100%' }}>
            <GridTileInner {...props} />
        </ErrorBoundary>
    </div>
);

export default GridTile;
