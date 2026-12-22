import { DashboardTileTypes, type Dashboard } from '@lightdash/common';
import { act, fireEvent, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { describe, expect, it } from 'vitest';
import {
    buildInitialDashboardState,
    createDashboardStore,
    dashboardEditActions,
    DashboardStoreContext,
} from '../../../features/dashboard/store';
import { renderWithProviders } from '../../../testing/testUtils';
import { CloseTileGapsButton } from './CloseTileGapsButton';

const makeTile = (
    uuid: string,
    x: number,
    y: number,
    w: number,
    h: number,
): Dashboard['tiles'][number] => ({
    uuid,
    type: DashboardTileTypes.SAVED_CHART,
    x,
    y,
    w,
    h,
    tabUuid: undefined,
    properties: { savedChartUuid: `chart-${uuid}`, title: uuid },
});

const renderButton = (tiles: Dashboard['tiles']) => {
    const { state } = buildInitialDashboardState({
        search: '',
        isEditMode: true,
        parameterLabelOverrides: undefined,
        dateZoom: undefined,
        invalidateCache: false,
    });
    const store = createDashboardStore(state);
    store.dispatch(dashboardEditActions.setTiles(tiles));
    renderWithProviders(
        <Provider store={store} context={DashboardStoreContext}>
            <CloseTileGapsButton />
        </Provider>,
    );
    return store;
};

describe('CloseTileGapsButton', () => {
    it('closes vertical gaps without resizing and becomes disabled once closed', () => {
        const store = renderButton([
            makeTile('a', 2, 4, 10, 4),
            makeTile('b', 2, 14, 8, 6),
        ]);

        const button = screen.getByRole('button', { name: 'Close gaps' });
        expect(button).toBeEnabled();

        fireEvent.click(button);

        expect(
            store.getState().edit.tiles?.map(({ x, y, w, h }) => [x, y, w, h]),
        ).toEqual([
            [2, 0, 10, 4],
            [2, 4, 8, 6],
        ]);
        expect(button).toBeDisabled();

        act(() => {
            store.dispatch(dashboardEditActions.undoTileLayout());
        });
        expect(
            store.getState().edit.tiles?.map(({ x, y, w, h }) => [x, y, w, h]),
        ).toEqual([
            [2, 4, 10, 4],
            [2, 14, 8, 6],
        ]);
        expect(button).toBeEnabled();
    });

    it('is disabled when tiles have no vertical gaps even if rows do not fill the grid', () => {
        renderButton([makeTile('a', 0, 0, 10, 4), makeTile('b', 12, 0, 8, 6)]);

        expect(
            screen.getByRole('button', { name: 'Close gaps' }),
        ).toBeDisabled();
    });
});
