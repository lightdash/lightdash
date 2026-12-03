import { type DashboardParameterControl } from '@lightdash/common';
import { act, cleanup, renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LightdashEventType } from '../../ee/features/embed/events/types';
import {
    dashboardParametersActions,
    selectParameterControlPicks,
    selectParameterPicks,
    useDashboardDispatch,
    useDashboardSelector,
} from '../../features/dashboard/store';
import DashboardProvider from './DashboardProvider';
import useDashboardContext from './useDashboardContext';

const mocks = vi.hoisted(() => ({
    dispatchEmbedEvent: vi.fn(),
    embedMode: undefined as string | undefined,
    allProjectParameters: {} as {
        data?: Record<string, unknown>;
        isInitialLoading?: boolean;
    },
}));
vi.mock('../../ee/providers/Embed/useEmbed', () => ({
    default: () => ({
        mode: mocks.embedMode,
        dispatchEmbedEvent: mocks.dispatchEmbedEvent,
    }),
}));
vi.mock('../../hooks/dashboard/useDashboardTileParameterReferences', () => ({
    useDashboardTileParameterReferences: () => undefined,
}));
vi.mock('../../hooks/dashboard/useSyncParameterControls', () => ({
    useSyncParameterControls: () => undefined,
}));
vi.mock('../../hooks/dashboard/useDashboard', () => ({
    useDashboardQuery: () => ({ data: undefined }),
    useDashboardVersionRefresh: () => ({ mutateAsync: vi.fn() }),
    useDashboardsAvailableFilters: () => ({ data: undefined }),
}));
vi.mock('../../hooks/toaster/useToaster', () => ({
    default: () => ({ showToastWarning: vi.fn(), showToastInfo: vi.fn() }),
}));
vi.mock('../../features/comments', () => ({
    useGetComments: () => ({ data: undefined }),
}));
vi.mock('../../features/parameters', () => ({
    useParameters: (_projectUuid: unknown, names: string[] | undefined) =>
        names === undefined ? mocks.allProjectParameters : { data: undefined },
}));
vi.mock('../../features/parameters/hooks/useParameterDataDefaults', () => {
    const none = {};
    return { useParameterDataDefaults: () => none };
});
vi.mock('./DashboardTileStatusProvider', () => ({
    default: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./useDashboardTileStatusContext', () => ({
    default: (selector: (context: Record<string, unknown>) => unknown) =>
        selector({
            areAllChartsLoaded: false,
            availableCustomGranularities: {},
        }),
}));

const savedParameters = {
    status: { parameterName: 'status', value: 'Shipped' },
};

const renderParameters = (
    path = '/dashboard/dashboard-uuid',
    isEditModeExternal = false,
) =>
    renderHook(
        () => ({
            ...useDashboardContext((context) => context),
            dispatch: useDashboardDispatch(),
            search: useLocation().search,
            parameterState: useDashboardSelector((state) => state.parameters),
            controlPicks: useDashboardSelector(selectParameterControlPicks),
            parameterPicks: useDashboardSelector(selectParameterPicks),
        }),
        {
            wrapper: ({ children }: { children: ReactNode }) => (
                <MemoryRouter initialEntries={[path]}>
                    <Routes>
                        <Route
                            path="/dashboard/:dashboardUuid/:mode?"
                            element={
                                <DashboardProvider
                                    isEditModeExternal={isEditModeExternal}
                                >
                                    {children}
                                </DashboardProvider>
                            }
                        />
                    </Routes>
                </MemoryRouter>
            ),
        },
    );

afterEach(() => {
    cleanup();
    mocks.dispatchEmbedEvent.mockClear();
    mocks.embedMode = undefined;
    mocks.allProjectParameters = {};
});

describe("the project's data defaults", () => {
    const asOf = {
        label: 'As of',
        default_from_dimension: {
            model: 'orders',
            dimension: 'order_date',
            aggregate: 'max',
        },
    };

    it('holds the tiles while the definitions load, then registers only those with a data default', () => {
        mocks.allProjectParameters = { isInitialLoading: true };
        const { result, rerender } = renderParameters();
        expect(result.current.parameterState).toMatchObject({
            areProjectDataDefaultsLoading: true,
            parameterDefinitions: {},
        });

        mocks.allProjectParameters = {
            data: { as_of: asOf, region: { label: 'Region' } },
        };
        rerender();
        expect(result.current.parameterState).toMatchObject({
            areProjectDataDefaultsLoading: false,
            parameterDefinitions: { as_of: asOf },
        });
        expect(
            result.current.parameterState.parameterDefinitions,
        ).not.toHaveProperty('region');
    });

    it('holds no tile when the definitions cannot be read', () => {
        const { result } = renderParameters();
        expect(result.current.parameterState).toMatchObject({
            areProjectDataDefaultsLoading: false,
            parameterDefinitions: {},
        });
    });
});

describe('ParameterChanged embed event', () => {
    const parameterChangedCalls = () =>
        mocks.dispatchEmbedEvent.mock.calls.filter(
            ([type]) => type === LightdashEventType.ParameterChanged,
        );

    it('sends the values when the viewer changes a parameter, not on load', () => {
        const { result } = renderParameters();
        act(() => result.current.setSavedParameters(savedParameters));
        expect(parameterChangedCalls()).toEqual([]);

        act(() => result.current.setParameter('status', 'Cancelled'));
        expect(parameterChangedCalls()).toEqual([
            [
                LightdashEventType.ParameterChanged,
                { parameters: { status: 'Cancelled' } },
            ],
        ]);
    });

    it('sends the first change on a dashboard with no saved parameters', () => {
        const { result } = renderParameters();
        act(() => result.current.setSavedParameters({}));
        act(() => result.current.setParameter('status', 'Cancelled'));
        expect(parameterChangedCalls()).toEqual([
            [
                LightdashEventType.ParameterChanged,
                { parameters: { status: 'Cancelled' } },
            ],
        ]);
    });

    it('stays quiet in edit mode', () => {
        const { result } = renderParameters('/dashboard/dashboard-uuid/edit');
        act(() => result.current.setSavedParameters(savedParameters));
        act(() => result.current.setParameter('status', 'Cancelled'));
        expect(parameterChangedCalls()).toEqual([]);
    });

    it('stays quiet when an embed editor enters edit mode', () => {
        const { result } = renderParameters(undefined, true);
        act(() => result.current.setSavedParameters(savedParameters));
        act(() => result.current.setParameter('status', 'Cancelled'));
        mocks.dispatchEmbedEvent.mockClear();

        act(() => {
            result.current.dispatch(
                dashboardParametersActions.setIsEditMode(true),
            );
        });
        expect(parameterChangedCalls()).toEqual([]);
    });
});

describe('control picks in the URL', () => {
    const regionControl: DashboardParameterControl = {
        id: 'control-1',
        label: null,
        value: 'EU',
        valueType: { type: 'string', multiple: false },
        parameters: { region: 'all' },
    };
    const pickedPath = `/dashboard/dashboard-uuid?${new URLSearchParams({
        'parameter.control-1': JSON.stringify('US'),
        'parameter.gone': JSON.stringify('x'),
    }).toString()}`;
    const paramsOf = (search: string) =>
        Object.fromEntries(new URLSearchParams(search));
    const syncControls = (isSaved: boolean) =>
        dashboardParametersActions.syncParameterControls({
            controls: [regionControl],
            isSaved,
        });
    const pick = (value: string) =>
        dashboardParametersActions.setParameterControlPick({
            id: 'control-1',
            value,
        });

    it("keeps a pick on a saved control under the control's own key", () => {
        const { result } = renderParameters();
        act(() => {
            result.current.dispatch(syncControls(true));
        });
        act(() => {
            result.current.dispatch(pick('US'));
        });
        expect(paramsOf(result.current.search)).toEqual({
            'parameter.control-1': '"US"',
        });

        act(() => {
            result.current.dispatch(pick('EU'));
        });
        expect(result.current.search).toBe('');
    });

    it("keeps a pick equal to the control's value when a token gives another one", () => {
        const { result } = renderParameters();
        act(() => {
            result.current.setEmbedDashboard({
                uuid: 'dashboard-uuid',
                filters: { dimensions: [], metrics: [], tableCalculations: [] },
                tiles: [],
                tabs: [],
                parameterInteractivity: {
                    enabled: true,
                    values: { region: 'US' },
                },
            } as unknown as Parameters<
                typeof result.current.setEmbedDashboard
            >[0]);
            result.current.dispatch(syncControls(true));
            // As useEmbedSavedParameters writes the token value
            result.current.dispatch(
                dashboardParametersActions.setParameterPicks({ region: 'US' }),
            );
        });
        act(() => {
            result.current.dispatch(pick('EU'));
        });
        expect(paramsOf(result.current.search)).toEqual({
            parameters: '{"region":"US"}',
            'parameter.control-1': '"EU"',
        });
    });

    it('restores a link with both keys as it was shared', () => {
        const shared = new URLSearchParams({
            parameters: JSON.stringify({ region: 'US' }),
            'parameter.control-1': JSON.stringify('CA'),
        }).toString();
        const { result } = renderParameters(
            `/dashboard/dashboard-uuid?${shared}`,
        );
        act(() => {
            result.current.dispatch(
                dashboardParametersActions.syncParameterControls({
                    controls: [
                        regionControl,
                        { ...regionControl, id: 'control-2' },
                    ],
                    isSaved: true,
                }),
            );
        });
        expect(result.current.controlPicks).toEqual({ 'control-1': 'CA' });
        expect(result.current.parameterPicks).toEqual({ region: 'US' });
        expect(paramsOf(result.current.search)).toEqual(paramsOf(shared));
    });

    it('restores a pick on load and drops the key of an unknown control', () => {
        const { result } = renderParameters(pickedPath);
        expect(result.current.controlPicks).toMatchObject({
            'control-1': 'US',
        });
        // Controls not known yet, or the flag off: the keys are left alone
        expect(paramsOf(result.current.search)).toEqual({
            'parameter.control-1': '"US"',
            'parameter.gone': '"x"',
        });

        act(() => {
            result.current.dispatch(syncControls(true));
        });
        expect(paramsOf(result.current.search)).toEqual({
            'parameter.control-1': '"US"',
        });
    });

    it('names a pick by parameter on a dashboard without saved controls', () => {
        const { result } = renderParameters(
            `/dashboard/dashboard-uuid?${new URLSearchParams({
                'parameter.gone': JSON.stringify('x'),
            }).toString()}`,
        );
        act(() => {
            result.current.dispatch(syncControls(false));
        });
        expect(result.current.search).toBe('');

        act(() => {
            result.current.dispatch(pick('US'));
        });
        expect(paramsOf(result.current.search)).toEqual({
            parameters: '{"region":"US"}',
        });

        act(() => {
            result.current.dispatch(pick('EU'));
        });
        expect(result.current.search).toBe('');
    });

    it('keeps a pick over a value from the link on a dashboard without saved controls', () => {
        const { result } = renderParameters(
            `/dashboard/dashboard-uuid?${new URLSearchParams({
                parameters: JSON.stringify({ region: 'US' }),
            }).toString()}`,
        );
        act(() => {
            result.current.dispatch(syncControls(false));
        });
        act(() => {
            result.current.dispatch(pick('CA'));
        });
        expect(paramsOf(result.current.search)).toEqual({
            parameters: '{"region":"CA"}',
        });

        act(() => {
            result.current.dispatch(pick('EU'));
        });
        expect(paramsOf(result.current.search)).toEqual({
            parameters: '{"region":"EU"}',
        });
    });

    it('writes nothing in edit mode or in an SDK embed', () => {
        const edit = renderParameters('/dashboard/dashboard-uuid/edit');
        act(() => {
            edit.result.current.dispatch(syncControls(true));
        });
        act(() => {
            edit.result.current.dispatch(pick('US'));
        });
        expect(edit.result.current.search).toBe('');
        cleanup();

        mocks.embedMode = 'sdk';
        const sdk = renderParameters();
        act(() => {
            sdk.result.current.dispatch(syncControls(true));
        });
        act(() => {
            sdk.result.current.dispatch(pick('US'));
        });
        expect(sdk.result.current.search).toBe('');
    });
});
