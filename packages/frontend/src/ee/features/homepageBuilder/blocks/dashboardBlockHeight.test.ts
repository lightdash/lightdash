import { type DashboardTab, type DashboardTile } from '@lightdash/common';
import {
    doTilesOverflowHeight,
    getTilesOnActiveTab,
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

    it("finds the active tab's tiles, with untabbed tiles on the first tab", () => {
        const tab = (uuid: string, hidden = false) =>
            ({ uuid, hidden }) as DashboardTab;
        const onTab = (uuid: string, tabUuid: string | undefined) =>
            ({ ...tile(uuid, 0, 6), tabUuid }) as DashboardTile;
        const all = [onTab('a', 't1'), onTab('b', 't2'), onTab('c', undefined)];
        const tabs = [tab('t1'), tab('t2')];
        const ids = (ts: DashboardTile[]) => ts.map((t) => t.uuid);

        expect(ids(getTilesOnActiveTab(all, tabs, undefined))).toEqual([
            'a',
            'c',
        ]);
        expect(ids(getTilesOnActiveTab(all, tabs, 't2'))).toEqual(['b']);
        // A hidden tab leaves one grid without that tab's tiles
        expect(
            ids(getTilesOnActiveTab(all, [tab('t1'), tab('t2', true)], 't1')),
        ).toEqual(['a', 'c']);
    });
});
