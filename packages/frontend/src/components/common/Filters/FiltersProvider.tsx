import {
    getDashboardFilterableFieldKey,
    getDashboardFilterField,
    type ApiSourceExplore,
    getDefaultStartOfWeek,
    isCustomSqlDimension,
    isDashboardChartTileType,
    type DashboardFilterableField,
    type DashboardFilters,
    type DashboardTile,
    type FilterableItem,
    type FilterRule,
    type ParametersValuesMap,
    type WeekDay,
    type WarehouseTypes,
} from '@lightdash/common';
import { useCallback, type ReactNode } from 'react';
import Context, {
    type DefaultFieldsMap,
    type FilterPopoverProps,
} from './context';
import { getAutocompleteFilterGroup } from './utils/getAutocompleteFilterGroup';

type Props<T extends DefaultFieldsMap> = {
    projectUuid?: string;
    itemsMap?: T;
    baseTable?: string;
    startOfWeek?: WeekDay;
    warehouseType?: WarehouseTypes | null;
    dashboardFilters?: DashboardFilters;
    dashboardTiles?: DashboardTile[];
    filterableFieldsByTileUuid?: Record<string, DashboardFilterableField[]>;
    popoverProps?: FilterPopoverProps;
    parameterValues?: ParametersValuesMap;
    activeTabUuid?: string;
    metricQueryTimezone?: string;
    apiSource?: ApiSourceExplore | null;
    children?: ReactNode;
};

const FiltersProvider = <T extends DefaultFieldsMap = DefaultFieldsMap>({
    projectUuid,
    itemsMap = {} as T,
    baseTable,
    startOfWeek,
    warehouseType,
    dashboardFilters,
    dashboardTiles,
    filterableFieldsByTileUuid,
    popoverProps,
    parameterValues,
    activeTabUuid,
    metricQueryTimezone,
    apiSource,
    children,
}: Props<T>) => {
    const getField = useCallback(
        (filterRule: FilterRule) => {
            return getDashboardFilterField(
                itemsMap,
                filterRule,
                filterableFieldsByTileUuid,
            );
        },
        [itemsMap, filterableFieldsByTileUuid],
    );

    const getAutocompleteFilterGroupCallback = useCallback(
        (filterId: string, item: FilterableItem) =>
            getAutocompleteFilterGroup({
                filterId,
                item,
                dashboardFilters,
                dashboardTiles,
                filterableFieldsByTileUuid,
                activeTabUuid,
            }),
        [
            dashboardFilters,
            dashboardTiles,
            filterableFieldsByTileUuid,
            activeTabUuid,
        ],
    );

    const getFieldValuesChartUuid = useCallback(
        (item: FilterableItem) => {
            if (!isCustomSqlDimension(item)) return undefined;
            const key = getDashboardFilterableFieldKey(item);
            const tile = dashboardTiles?.find((t) =>
                filterableFieldsByTileUuid?.[t.uuid]?.some(
                    (f) =>
                        isCustomSqlDimension(f) &&
                        getDashboardFilterableFieldKey(f) === key,
                ),
            );
            return tile && isDashboardChartTileType(tile)
                ? (tile.properties.savedChartUuid ?? undefined)
                : undefined;
        },
        [dashboardTiles, filterableFieldsByTileUuid],
    );

    return (
        <Context.Provider
            value={{
                projectUuid,
                itemsMap,
                startOfWeek:
                    startOfWeek ??
                    (warehouseType
                        ? getDefaultStartOfWeek(warehouseType)
                        : undefined),
                baseTable,
                getField,
                getAutocompleteFilterGroup: getAutocompleteFilterGroupCallback,
                getFieldValuesChartUuid,
                popoverProps,
                parameterValues,
                metricQueryTimezone,
                apiSource,
            }}
        >
            {children}
        </Context.Provider>
    );
};

export default FiltersProvider;
