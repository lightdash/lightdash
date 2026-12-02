import { type FavoriteItems } from '@lightdash/common';
import { sortBy } from 'es-toolkit/compat';

type FavoriteSortOrder = { contentUuid: string; sortOrder: number | null };

/**
 * Favorites the user arranged come first, in their order; the rest follow in
 * the order they were given.
 */
export const sortFavoriteItems = (
    items: FavoriteItems,
    sortOrders: FavoriteSortOrder[],
): FavoriteItems => {
    const sortOrderByUuid = new Map(
        sortOrders.map(({ contentUuid, sortOrder }) => [
            contentUuid,
            sortOrder,
        ]),
    );
    const getSortOrder = (item: FavoriteItems[number]) =>
        sortOrderByUuid.get(item.data.uuid) ?? null;

    return [
        ...sortBy(
            items.filter((item) => getSortOrder(item) !== null),
            getSortOrder,
        ),
        ...items.filter((item) => getSortOrder(item) === null),
    ];
};
