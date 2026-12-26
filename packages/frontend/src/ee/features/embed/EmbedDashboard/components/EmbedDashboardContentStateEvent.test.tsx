import {
    FilterInteractivityValues,
    FilterOperator,
    type Dashboard,
    type DashboardFilterRule,
    type DashboardParameterControl,
    type DashboardFilters,
    type DashboardVersionedFields,
    type InteractivityOptions,
} from '@lightdash/common';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    dashboardDateZoomActions,
    dashboardEditActions,
    dashboardFiltersActions,
    dashboardParametersActions,
} from '../../../../../features/dashboard/store';
import { createDashboardTestStore } from '../../../../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../../../../testing/DashboardStoreTestProvider';
import { LightdashEventType } from '../../events/types';
import { CONTENT_STATE_DEBOUNCE_MS } from '../../hooks/useEmbedContentStateEvent';
import EmbedDashboardContentStateEvent from './EmbedDashboardContentStateEvent';

const dispatchEmbedEvent = vi.fn();
vi.mock('../../../../providers/Embed/useEmbed', () => ({
    default: () => ({ dispatchEmbedEvent, isEmbedEventReady: true }),
}));

const rule = (id: string, values: string[]): DashboardFilterRule => ({
    id,
    label: undefined,
    target: { fieldId: 'orders_status', tableName: 'orders' },
    operator: FilterOperator.EQUALS,
    values,
});

const filters = (dimensions: DashboardFilterRule[]): DashboardFilters => ({
    dimensions,
    metrics: [],
    tableCalculations: [],
});

const embedDashboard = (
    enabled: FilterInteractivityValues | null,
): Dashboard & InteractivityOptions =>
    ({
        uuid: 'dashboard-uuid',
        dashboardFiltersInteractivity: enabled ? { enabled } : undefined,
    }) as Dashboard & InteractivityOptions;

const withFilterInteractivity = {
    source: { embedDashboard: embedDashboard(FilterInteractivityValues.all) },
};

const dashboardVersion: DashboardVersionedFields = {
    tiles: [],
    tabs: [],
    filters: filters([]),
    parameters: {},
    config: { isDateZoomDisabled: false },
};

const control = (
    id: string,
    value: string,
    key = 'region',
): DashboardParameterControl => ({
    id,
    label: id,
    value,
    valueType: { type: 'string', multiple: false },
    parameters: { [key]: 'all' },
});

// The store's by-name copy of the saved values, as the embed page passes it
const savedVersion: DashboardVersionedFields = {
    ...dashboardVersion,
    parameters: { region: { parameterName: 'region', value: 'US' } },
};

const renderEmitter = (
    store: ReturnType<typeof createDashboardTestStore>,
    version = dashboardVersion,
) =>
    render(
        <DashboardStoreTestProvider store={store}>
            <EmbedDashboardContentStateEvent
                dashboardUuid="dashboard-uuid"
                dashboardVersion={version}
            />
        </DashboardStoreTestProvider>,
    );

describe('EmbedDashboardContentStateEvent', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        dispatchEmbedEvent.mockClear();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('waits for the filters to be applied', () => {
        const store = createDashboardTestStore(withFilterInteractivity);
        renderEmitter(store);
        act(() => {
            vi.advanceTimersByTime(CONTENT_STATE_DEBOUNCE_MS);
        });
        expect(dispatchEmbedEvent).not.toHaveBeenCalled();

        act(() => {
            store.dispatch(
                dashboardFiltersActions.setDashboardFilters(filters([])),
            );
        });
        act(() => {
            vi.advanceTimersByTime(CONTENT_STATE_DEBOUNCE_MS);
        });
        expect(dispatchEmbedEvent).toHaveBeenCalledOnce();
    });

    it.each([null, FilterInteractivityValues.none])(
        'emits with filter interactivity %s, where filters stay empty',
        (enabled) => {
            const store = createDashboardTestStore({
                source: { embedDashboard: embedDashboard(enabled) },
            });
            renderEmitter(store);
            act(() => {
                vi.advanceTimersByTime(CONTENT_STATE_DEBOUNCE_MS);
            });
            expect(dispatchEmbedEvent).toHaveBeenCalledOnce();
        },
    );

    it('waits for the embed dashboard to load', () => {
        renderEmitter(createDashboardTestStore());
        act(() => {
            vi.advanceTimersByTime(CONTENT_STATE_DEBOUNCE_MS);
        });
        expect(dispatchEmbedEvent).not.toHaveBeenCalled();
    });

    it('emits the dashboard, parameters, date zoom and tab', () => {
        const store = createDashboardTestStore({
            ...withFilterInteractivity,
            dashboardFilters: filters([rule('saved', ['completed'])]),
            dashboardTemporaryFilters: filters([rule('added', ['placed'])]),
            parameterValues: { region: 'EMEA' },
            dateZoomGranularity: 'MONTH',
        });
        act(() => {
            store.dispatch(
                dashboardEditActions.setActiveTab({
                    uuid: 'tab-2',
                    name: 'Tab 2',
                    order: 1,
                }),
            );
        });
        renderEmitter(store);
        act(() => {
            vi.advanceTimersByTime(CONTENT_STATE_DEBOUNCE_MS);
        });

        expect(dispatchEmbedEvent).toHaveBeenCalledExactlyOnceWith(
            LightdashEventType.ContentStateChanged,
            {
                type: 'dashboard',
                dashboardUuid: 'dashboard-uuid',
                activeTabUuid: 'tab-2',
                dashboard: dashboardVersion,
                exportRequest: {
                    dashboardFilters: dashboardVersion.filters,
                    parameters: { region: 'EMEA' },
                    dateZoomGranularity: 'MONTH',
                },
            },
        );
    });

    it('emits again when the user changes the view', () => {
        const store = createDashboardTestStore({
            ...withFilterInteractivity,
            dashboardFilters: filters([]),
        });
        renderEmitter(store);
        act(() => {
            vi.advanceTimersByTime(CONTENT_STATE_DEBOUNCE_MS);
        });

        act(() => {
            store.dispatch(dashboardDateZoomActions.setGranularity('WEEK'));
        });
        act(() => {
            vi.advanceTimersByTime(CONTENT_STATE_DEBOUNCE_MS);
        });

        expect(dispatchEmbedEvent).toHaveBeenCalledTimes(2);
        expect(dispatchEmbedEvent).toHaveBeenLastCalledWith(
            LightdashEventType.ContentStateChanged,
            expect.objectContaining({
                exportRequest: expect.objectContaining({
                    dateZoomGranularity: 'WEEK',
                }),
            }),
        );
    });

    it('reports a cleared date zoom as null', () => {
        const store = createDashboardTestStore({
            ...withFilterInteractivity,
            dashboardFilters: filters([]),
        });
        renderEmitter(store);
        act(() => {
            vi.advanceTimersByTime(CONTENT_STATE_DEBOUNCE_MS);
        });

        expect(dispatchEmbedEvent).toHaveBeenLastCalledWith(
            LightdashEventType.ContentStateChanged,
            expect.objectContaining({
                exportRequest: expect.objectContaining({
                    dateZoomGranularity: null,
                }),
            }),
        );
    });

    describe('with parameter controls', () => {
        const storeWith = (
            controls: DashboardParameterControl[],
            isSaved: boolean,
        ) => {
            const store = createDashboardTestStore({
                source: {
                    embedDashboard: {
                        ...embedDashboard(FilterInteractivityValues.all),
                        parameterInteractivity: { enabled: true },
                    },
                },
                dashboardFilters: filters([]),
                parameterValues: { region: 'US' },
            });
            store.dispatch(
                dashboardParametersActions.syncParameterControls({
                    controls,
                    isSaved,
                }),
            );
            return store;
        };
        const pick = (
            store: ReturnType<typeof storeWith>,
            id: string,
            value: string | null,
        ) =>
            act(() => {
                store.dispatch(
                    dashboardParametersActions.setParameterControlPick({
                        id,
                        value,
                    }),
                );
            });
        const lastState = () => {
            act(() => {
                vi.advanceTimersByTime(CONTENT_STATE_DEBOUNCE_MS);
            });
            return dispatchEmbedEvent.mock.lastCall?.[1];
        };

        it.each([
            ['saved', true],
            ['generated', false],
        ])("reports a viewer's pick on a %s control by name", (_, isSaved) => {
            const store = storeWith([control('a', 'US')], isSaved);
            renderEmitter(store, savedVersion);
            pick(store, 'a', 'EU');

            const state = lastState();
            expect(state.dashboard.parameters).toEqual({
                region: { parameterName: 'region', value: 'EU' },
            });
            expect(state.exportRequest.parameters).toEqual({ region: 'EU' });
        });

        it('reports the pick when every control of the parameter shows it', () => {
            const store = storeWith(
                [control('a', 'US'), control('b', 'EU')],
                true,
            );
            renderEmitter(store, savedVersion);
            pick(store, 'a', 'EU');

            expect(lastState().exportRequest.parameters).toEqual({
                region: 'EU',
            });
        });

        it.each([
            ['saved', true, {}],
            ['generated', false, { region: 'US' }],
        ])(
            'keeps a parameter as it was when its %s controls disagree',
            (_, isSaved, parameters) => {
                const store = storeWith(
                    [control('a', 'US'), control('b', 'US')],
                    isSaved,
                );
                renderEmitter(store, savedVersion);
                pick(store, 'a', 'EU');

                const state = lastState();
                expect(state.dashboard).toBe(savedVersion);
                expect(state.exportRequest.parameters).toEqual(parameters);
            },
        );

        it("keeps a parameter as it was when a tile's own pick disagrees with its control", () => {
            const store = storeWith(
                [
                    {
                        ...control('a', 'US'),
                        parameters: { region: { only: ['tile-a'] } },
                    },
                ],
                true,
            );
            renderEmitter(store, savedVersion);
            pick(store, 'a', 'EU');
            act(() => {
                store.dispatch(
                    dashboardParametersActions.setParameterTilePicks({
                        key: 'region',
                        value: 'CA',
                        tileUuids: ['tile-b'],
                    }),
                );
            });

            const state = lastState();
            expect(state.dashboard).toBe(savedVersion);
            expect(state.exportRequest.parameters).toEqual({});
        });

        it('compares what each control shows, a value given by name included', () => {
            const store = storeWith(
                [
                    {
                        ...control('a', 'EU'),
                        parameters: { region: 'all', country: 'all' },
                    },
                    control('b', 'EU'),
                ],
                true,
            );
            renderEmitter(store, savedVersion);
            act(() => {
                store.dispatch(
                    dashboardParametersActions.setParameterPicks({
                        country: 'US',
                    }),
                );
            });
            pick(store, 'b', 'US');

            expect(lastState().exportRequest.parameters).toEqual({
                country: 'US',
                region: 'US',
            });
        });

        it('reports a control pick over a value given by name', () => {
            const store = storeWith([control('a', 'US')], true);
            renderEmitter(store, savedVersion);
            // As a link or the host sets it
            act(() => {
                store.dispatch(
                    dashboardParametersActions.setParameterPicks({
                        region: 'APAC',
                    }),
                );
            });
            pick(store, 'a', 'EU');

            const state = lastState();
            expect(state.dashboard.parameters).toEqual({
                region: { parameterName: 'region', value: 'EU' },
            });
            expect(state.exportRequest.parameters).toEqual({ region: 'EU' });
        });

        it('keeps the value given by name while another control of it shows that value', () => {
            const store = storeWith(
                [control('a', 'EU'), control('b', 'EU')],
                true,
            );
            renderEmitter(store, savedVersion);
            act(() => {
                store.dispatch(
                    dashboardParametersActions.setParameterPicks({
                        region: 'US',
                    }),
                );
            });
            pick(store, 'a', 'CA');

            const state = lastState();
            expect(state.dashboard).toBe(savedVersion);
            expect(state.exportRequest.parameters).toEqual({ region: 'US' });
        });

        it("ignores a URL pick on a control the token doesn't let the viewer change", () => {
            const store = createDashboardTestStore({
                source: {
                    embedDashboard: {
                        ...embedDashboard(FilterInteractivityValues.all),
                        parameterInteractivity: {
                            enabled: true,
                            allowedParameters: ['status'],
                            values: { region: 'US' },
                        },
                    },
                },
                dashboardFilters: filters([]),
                parameterValues: { region: 'US' },
            });
            store.dispatch(
                dashboardParametersActions.syncParameterControls({
                    controls: [
                        control('a', 'US'),
                        control('b', 'US', 'status'),
                    ],
                    isSaved: true,
                }),
            );
            renderEmitter(store, savedVersion);
            // As a stale or crafted `parameter.a` link restores it
            pick(store, 'a', 'EU');
            pick(store, 'b', 'shipped');

            const state = lastState();
            expect(state.dashboard.parameters).toEqual({
                region: { parameterName: 'region', value: 'US' },
                status: { parameterName: 'status', value: 'shipped' },
            });
            expect(state.exportRequest.parameters).toEqual({
                status: 'shipped',
            });
        });

        it('drops the by-name value of a parameter the viewer cleared', () => {
            const store = storeWith([control('a', 'US')], false);
            renderEmitter(store, savedVersion);
            pick(store, 'a', null);

            const state = lastState();
            expect(state.dashboard.parameters).toEqual({});
            expect(state.exportRequest.parameters).toEqual({});
        });

        it('reports a clear on a parameter the token gives a value for as no change, as the server runs the token value', () => {
            const store = createDashboardTestStore({
                source: {
                    embedDashboard: {
                        ...embedDashboard(FilterInteractivityValues.all),
                        parameterInteractivity: {
                            enabled: true,
                            values: { region: 'US' },
                        },
                    },
                },
                dashboardFilters: filters([]),
                parameterValues: { region: 'US' },
            });
            store.dispatch(
                dashboardParametersActions.syncParameterControls({
                    controls: [control('a', 'EU')],
                    isSaved: true,
                }),
            );
            renderEmitter(store, savedVersion);
            const before = lastState();
            pick(store, 'a', null);

            const state = lastState();
            expect(state.dashboard.parameters).toEqual(
                before.dashboard.parameters,
            );
            expect(state.exportRequest.parameters).toEqual(
                before.exportRequest.parameters,
            );
        });

        it.each([
            ['saved', true, {}],
            ['generated', false, { region: 'US' }],
        ])(
            'reports %s controls as before while the viewer changed nothing',
            (_, isSaved, parameters) => {
                renderEmitter(
                    storeWith([control('a', 'US')], isSaved),
                    savedVersion,
                );

                const state = lastState();
                expect(state.dashboard).toBe(savedVersion);
                expect(state.exportRequest.parameters).toEqual(parameters);
            },
        );
    });
});
