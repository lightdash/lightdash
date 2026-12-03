import { type Dashboard, type ParametersValuesMap } from '@lightdash/common';
import { renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dashboardParametersActions } from '.';
import { createDashboardTestStore } from '../../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../../testing/DashboardStoreTestProvider';
import { type ParameterDataDefaults } from '../../parameters/utils/parameterDataDefaults';
import { useTileDashboardParameterInputs } from './hooks';

const { flag } = vi.hoisted(() => ({ flag: { enabled: true } }));
vi.mock('../../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: () => ({ data: flag }),
}));

const source = { model: 'orders', dimension: 'd', aggregate: 'max' as const };
const render = (
    withControls: boolean,
    dataDefaults: ParameterDataDefaults = {},
    references = ['region'],
    tileChartSavedParameters: Record<string, ParametersValuesMap> = {},
) => {
    const store = createDashboardTestStore({
        tileChartSavedParameters,
        parameterValues: { region: 'EU' },
        source: { queryDashboard: { uuid: 'dashboard' } as Dashboard },
        tileParameterReferences: { tile: references },
        parameterDefinitions: {
            region: { label: 'Region', default_from_dimension: source },
            as_of: { label: 'As of', default_from_dimension: source },
        },
    });
    store.dispatch(
        dashboardParametersActions.setParameterDataDefaults(dataDefaults),
    );
    if (withControls) {
        store.dispatch(
            dashboardParametersActions.syncParameterControls({
                controls: [
                    {
                        id: 'region',
                        label: 'Region',
                        value: 'EU',
                        valueType: { type: 'string', multiple: false },
                        parameters: { region: { only: ['other'] } },
                    },
                ],
                isSaved: true,
            }),
        );
    }
    return renderHook(
        () => useTileDashboardParameterInputs('tile', { region: 'EU' }),
        {
            wrapper: ({ children }: { children: ReactNode }) => (
                <DashboardStoreTestProvider store={store}>
                    {children}
                </DashboardStoreTestProvider>
            ),
        },
    ).result.current;
};

describe('useTileDashboardParameterInputs', () => {
    afterEach(() => {
        sessionStorage.clear();
        flag.enabled = true;
    });
    it('reports the keys the tile keeps as its own when controls are active', () => {
        expect(render(true)).toMatchObject({
            dashboardValues: {},
            excludedParameterKeys: ['region'],
        });
    });

    it.each([true, false])(
        'sends a data default where the tile has no value (controls: %s)',
        (withControls) => {
            flag.enabled = withControls;
            expect(
                render(
                    withControls,
                    {
                        as_of: { status: 'ready', value: '2026-03-04' },
                        region: { status: 'ready', value: 'APAC' },
                    },
                    ['region', 'as_of'],
                ),
            ).toMatchObject({
                dashboardValues: withControls
                    ? { as_of: '2026-03-04', region: 'APAC' }
                    : { as_of: '2026-03-04', region: 'EU' },
                excludedParameterKeys: withControls ? [] : undefined,
                isLoadingDataDefaults: false,
            });
        },
    );

    it("sends a data default over the tile's own saved value, as a static default", () => {
        expect(
            render(
                true,
                { as_of: { status: 'ready', value: '2026-03-04' } },
                ['as_of'],
                { tile: { as_of: '2020-01-01' } },
            ),
        ).toMatchObject({
            dashboardValues: { as_of: '2026-03-04' },
            dataDefaultValues: { as_of: '2026-03-04' },
        });
    });

    it('reports no resolution with the flag off', () => {
        flag.enabled = false;
        expect(render(false)).toMatchObject({
            dashboardValues: { region: 'EU' },
            excludedParameterKeys: undefined,
        });
    });
    it('uses the injected values and exclusions only when the flag is enabled', () => {
        sessionStorage.setItem(
            'dashboardExportTileParameters:dashboard',
            JSON.stringify({
                tile: {
                    parameters: { region: 'US' },
                    excludedParameterKeys: ['week'],
                },
            }),
        );
        expect(render(true)).toMatchObject({
            dashboardValues: { region: 'US' },
            excludedParameterKeys: ['week'],
        });
        flag.enabled = false;
        expect(render(false)).toMatchObject({
            dashboardValues: { region: 'EU' },
            excludedParameterKeys: undefined,
        });
    });

    it('uses injected data with the flag on even before the control list is saved', () => {
        sessionStorage.setItem(
            'dashboardExportTileParameters:dashboard',
            JSON.stringify({
                tile: {
                    parameters: { region: 'US' },
                    excludedParameterKeys: [],
                },
            }),
        );
        expect(render(false)).toMatchObject({
            dashboardValues: { region: 'US' },
            excludedParameterKeys: [],
        });
    });

    it('ignores malformed session data', () => {
        sessionStorage.setItem('dashboardExportTileParameters:dashboard', '{');
        expect(render(true)).toMatchObject({
            dashboardValues: {},
            excludedParameterKeys: ['region'],
        });
        sessionStorage.setItem(
            'dashboardExportTileParameters:dashboard',
            JSON.stringify({
                tile: { parameters: {}, excludedParameterKeys: 5 },
            }),
        );
        expect(render(true)).toMatchObject({
            dashboardValues: {},
            excludedParameterKeys: ['region'],
        });
    });
});
