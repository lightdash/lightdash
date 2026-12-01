import {
    DashboardTileTypes,
    isDashboardComposerChartTile,
    type DashboardFilterRule,
} from '@lightdash/common';
import { useMemo } from 'react';
import useDashboardContext from '../../providers/Dashboard/useDashboardContext';
import {
    selectDashboardTiles,
    selectSqlChartTilesMetadata,
    useDashboardSelector,
    type DashboardStoreState,
} from '../dashboard/store';
import { type FieldsByTile, type SqlColumnsByTile } from './peers';

const NO_SQL_COLUMNS: SqlColumnsByTile = {};

const toSqlColumnsByTile = (
    dashboardTiles: ReturnType<typeof selectDashboardTiles>,
    sqlChartTilesMetadata: ReturnType<typeof selectSqlChartTilesMetadata>,
    fieldsByTile: FieldsByTile,
): SqlColumnsByTile =>
    Object.fromEntries(
        (dashboardTiles ?? [])
            .filter(
                (tile) =>
                    tile.type === DashboardTileTypes.SQL_CHART ||
                    // shortcut: a composer tile with explore fields stays a field tile, its columns not offered; upgrade when the tile card can list both
                    (isDashboardComposerChartTile(tile) &&
                        fieldsByTile !== undefined &&
                        fieldsByTile[tile.uuid] === undefined),
            )
            .map((tile) => [
                tile.uuid,
                (sqlChartTilesMetadata[tile.uuid]?.columns ?? []).flatMap(
                    (column) =>
                        typeof column.reference === 'string'
                            ? [
                                  {
                                      reference: column.reference,
                                      type: column.type,
                                  },
                              ]
                            : [],
                ),
            ]),
    );

// As the hook, read once from the store's state
export const getSqlColumnsByTile = (
    rule: DashboardFilterRule,
    state: DashboardStoreState,
    fieldsByTile: FieldsByTile,
): SqlColumnsByTile =>
    rule.target.fieldId === ''
        ? NO_SQL_COLUMNS
        : toSqlColumnsByTile(
              selectDashboardTiles(state),
              selectSqlChartTilesMetadata(state),
              fieldsByTile,
          );

// Every column of every SQL chart tile, and of a composer chart tile that
// has columns and no fields, whatever the filter's type, as the
// shipped popover offers them. A placeholder reaches no tile yet
export const useSqlColumnsByTile = (
    rule: DashboardFilterRule | null,
): SqlColumnsByTile => {
    const dashboardTiles = useDashboardSelector(selectDashboardTiles);
    const sqlChartTilesMetadata = useDashboardSelector(
        selectSqlChartTilesMetadata,
    );
    const fieldsByTile = useDashboardContext(
        (c) => c.filterableFieldsByTileUuid,
    );
    const hasTarget = rule !== null && rule.target.fieldId !== '';

    return useMemo(
        () =>
            hasTarget
                ? toSqlColumnsByTile(
                      dashboardTiles,
                      sqlChartTilesMetadata,
                      fieldsByTile,
                  )
                : NO_SQL_COLUMNS,
        [hasTarget, dashboardTiles, sqlChartTilesMetadata, fieldsByTile],
    );
};
