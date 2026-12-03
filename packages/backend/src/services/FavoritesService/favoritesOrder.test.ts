import { ResourceViewItemType, type FavoriteItems } from '@lightdash/common';
import { sortFavoriteItems } from './favoritesOrder';

const favorite = (uuid: string) =>
    ({
        type: ResourceViewItemType.DASHBOARD,
        data: { uuid },
    }) as FavoriteItems[number];

const uuids = (items: FavoriteItems) => items.map((item) => item.data.uuid);

describe('sortFavoriteItems', () => {
    const items = [favorite('a'), favorite('b'), favorite('c'), favorite('d')];

    it('keeps the given order when the user has not arranged anything', () => {
        const sorted = sortFavoriteItems(
            items,
            uuids(items).map((contentUuid) => ({
                contentUuid,
                sortOrder: null,
            })),
        );

        expect(uuids(sorted)).toEqual(['a', 'b', 'c', 'd']);
    });

    it("follows the user's order", () => {
        const sorted = sortFavoriteItems(items, [
            { contentUuid: 'a', sortOrder: 3 },
            { contentUuid: 'b', sortOrder: 1 },
            { contentUuid: 'c', sortOrder: 4 },
            { contentUuid: 'd', sortOrder: 2 },
        ]);

        expect(uuids(sorted)).toEqual(['b', 'd', 'a', 'c']);
    });

    it('puts favorites the user has not arranged after the arranged ones', () => {
        const sorted = sortFavoriteItems(items, [
            { contentUuid: 'a', sortOrder: null },
            { contentUuid: 'b', sortOrder: 2 },
            { contentUuid: 'c', sortOrder: null },
            { contentUuid: 'd', sortOrder: 1 },
        ]);

        expect(uuids(sorted)).toEqual(['d', 'b', 'a', 'c']);
    });
});
