import { type DashboardTile } from '@lightdash/common';
import {
    doTilesOverflowHeight,
    getTilesWithinHeight,
} from './dashboardBlockHeight';

const tile = (uuid: string, y: number, h: number): DashboardTile =>
    ({ uuid, x: 0, y, w: 12, h }) as DashboardTile;

// One grid row is 65px
const tiles = [tile('a', 0, 6), tile('b', 6, 6), tile('c', 12, 6)];

describe('dashboard block height', () => {
    it('keeps tiles that start inside the height, even when they run past it', () => {
        expect(getTilesWithinHeight(tiles, 560).map((t) => t.uuid)).toEqual([
            'a',
            'b',
        ]);
    });

    it('overflows only when a tile ends below the height', () => {
        expect(doTilesOverflowHeight(tiles, 560)).toBe(true);
        expect(doTilesOverflowHeight([tile('a', 0, 6)], 560)).toBe(false);
    });
});
