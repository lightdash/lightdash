import { LightdashMode } from '@lightdash/common';
import { act, renderHook } from '@testing-library/react';
import { createElement, type PropsWithChildren } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import AppProviderContext from '../providers/App/context';
import { type AppContext } from '../providers/App/types';
import { useGuidedTour } from './useGuidedTour';
import { TOUR_AUTO_START_OVERRIDE_KEY } from './useIsTourAutoStartSuppressed';

const storageKey = 'ld.test.tour.v1';

afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
});

describe('useGuidedTour', () => {
    it.each(['url', 'session'])(
        'defers first-visit tours during a %s walkthrough without marking them seen',
        (source) => {
            if (source === 'url') {
                window.history.replaceState(
                    null,
                    '',
                    '/?tour=view%3AMetricsCatalog',
                );
            } else {
                sessionStorage.setItem(
                    'lightdash.scopeTour',
                    JSON.stringify({ scope: 'view:MetricsCatalog' }),
                );
            }

            const walkthroughVisit = renderHook(() =>
                useGuidedTour({ storageKey }),
            );
            expect(walkthroughVisit.result.current.isOpen).toBe(false);
            expect(localStorage.getItem(storageKey)).toBeNull();
            walkthroughVisit.unmount();

            sessionStorage.clear();
            window.history.replaceState(null, '', '/');
            const laterVisit = renderHook(() => useGuidedTour({ storageKey }));
            expect(laterVisit.result.current.isOpen).toBe(true);
            act(() => laterVisit.result.current.closeTour());
            laterVisit.unmount();

            const seenVisit = renderHook(() => useGuidedTour({ storageKey }));
            expect(seenVisit.result.current.isOpen).toBe(false);
            act(() => seenVisit.result.current.startTour());
            expect(seenVisit.result.current.isOpen).toBe(true);
        },
    );

    describe.each([LightdashMode.DEV, LightdashMode.PR])(
        'on a %s instance',
        (mode) => {
            const wrapper = ({ children }: PropsWithChildren) =>
                createElement(
                    AppProviderContext.Provider,
                    { value: { health: { data: { mode } } } as AppContext },
                    children,
                );

            it('stays closed on a first visit until started on purpose', () => {
                const { result } = renderHook(
                    () => useGuidedTour({ storageKey }),
                    { wrapper },
                );
                expect(result.current.isOpen).toBe(false);
                expect(localStorage.getItem(storageKey)).toBeNull();

                act(() => result.current.startTour());
                expect(result.current.isOpen).toBe(true);
                act(() => result.current.closeTour());
                expect(result.current.isOpen).toBe(false);
                expect(localStorage.getItem(storageKey)).toBe('1');
            });

            it('auto-starts again with the local override', () => {
                localStorage.setItem(TOUR_AUTO_START_OVERRIDE_KEY, '1');
                const { result } = renderHook(
                    () => useGuidedTour({ storageKey }),
                    { wrapper },
                );
                expect(result.current.isOpen).toBe(true);
            });
        },
    );

    it.each([LightdashMode.DEFAULT, LightdashMode.CLOUD_BETA])(
        'auto-starts on a %s instance',
        (mode) => {
            const { result } = renderHook(() => useGuidedTour({ storageKey }), {
                wrapper: ({ children }: PropsWithChildren) =>
                    createElement(
                        AppProviderContext.Provider,
                        { value: { health: { data: { mode } } } as AppContext },
                        children,
                    ),
            });
            expect(result.current.isOpen).toBe(true);
        },
    );
});
