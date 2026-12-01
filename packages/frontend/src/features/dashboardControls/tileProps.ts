import { type DashboardTile } from '@lightdash/common';
import { shallowEqual } from '@mantine/hooks';

// filtered: on the control, no field active.
// mapped: on the active field.
// other: on the control through another field than the active one.
// available: reachable, but not on the control
export type TileHighlight = 'filtered' | 'mapped' | 'other' | 'available';

const isPlainObject = (value: unknown): value is object =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

// For memoised per-tile components: props are equal when each one is the same
// value, or an array with the same items (plain objects compared shallowly)
export const areTilePropsEqual = <Props extends object>(
    previous: Props,
    next: Props,
): boolean =>
    (Object.keys(next) as (keyof Props)[]).every((key) => {
        const before = previous[key];
        const after = next[key];
        return (
            Object.is(before, after) ||
            (Array.isArray(before) &&
                Array.isArray(after) &&
                before.length === after.length &&
                before.every(
                    (item, index) =>
                        Object.is(item, after[index]) ||
                        (isPlainObject(item) &&
                            isPlainObject(after[index]) &&
                            shallowEqual(item, after[index])),
                ))
        );
    });

// `fallback` names a tile with no title
export const getTileTitle = (tile: DashboardTile, fallback: string): string => {
    if (tile.properties.title) return tile.properties.title;
    if ('chartName' in tile.properties && tile.properties.chartName)
        return tile.properties.chartName;
    return fallback;
};

/** A tile's ring: none unreachable; available off the control; else by the active field or key. */
export const getTileHighlight = ({
    isReachable,
    isOnControl,
    activeId,
    isOnActive,
}: {
    isReachable: boolean;
    isOnControl: boolean;
    activeId: string | null;
    isOnActive: (id: string) => boolean;
}): TileHighlight | null =>
    !isReachable
        ? null
        : !isOnControl
          ? 'available'
          : activeId === null
            ? 'filtered'
            : isOnActive(activeId)
              ? 'mapped'
              : 'other';
