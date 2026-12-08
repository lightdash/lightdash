import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useAppDataTime } from './useAppDataTime';
import type { QueryEvent } from './useAppSdkBridge';

const queryEvent = (
    overrides: Partial<QueryEvent> & Pick<QueryEvent, 'id' | 'status'>,
): QueryEvent => ({
    timestamp: 0,
    label: null,
    exploreName: 'orders',
    dimensions: [],
    metrics: [],
    filters: {},
    sorts: [],
    tableCalculations: [],
    additionalMetrics: [],
    limit: 20,
    queryUuid: null,
    rowCount: null,
    durationMs: null,
    error: null,
    rawMetricQuery: null,
    ...overrides,
});

const NOON = Date.parse('2026-12-08T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;

const renderDataTime = (resetKey = 'app:1:0') =>
    renderHook(({ key }) => useAppDataTime(key), {
        initialProps: { key: resetKey },
    });

describe('useAppDataTime', () => {
    it('has no data time before any query has run', () => {
        const { result } = renderDataTime();

        expect(result.current.dataFrom).toBeUndefined();
    });

    it('uses the cache time of a query served from cache', () => {
        const { result } = renderDataTime();

        act(() =>
            result.current.onQueryEvent(
                queryEvent({
                    id: 'q1',
                    status: 'running',
                    timestamp: NOON,
                    cacheUpdatedTime: new Date(NOON - 3 * HOUR).toISOString(),
                }),
            ),
        );

        expect(result.current.dataFrom).toEqual(new Date(NOON - 3 * HOUR));
    });

    it('uses the time a query started when it was not served from cache', () => {
        const { result } = renderDataTime();

        act(() =>
            result.current.onQueryEvent(
                queryEvent({ id: 'q1', status: 'running', timestamp: NOON }),
            ),
        );

        expect(result.current.dataFrom).toEqual(new Date(NOON));
    });

    it('keeps the oldest time across the queries of an app', () => {
        const { result } = renderDataTime();

        act(() => {
            result.current.onQueryEvent(
                queryEvent({ id: 'q1', status: 'running', timestamp: NOON }),
            );
            result.current.onQueryEvent(
                queryEvent({
                    id: 'q2',
                    status: 'running',
                    timestamp: NOON,
                    cacheUpdatedTime: new Date(NOON - 2 * HOUR).toISOString(),
                }),
            );
            result.current.onQueryEvent(
                queryEvent({
                    id: 'q3',
                    status: 'running',
                    timestamp: NOON,
                    cacheUpdatedTime: new Date(NOON - HOUR).toISOString(),
                }),
            );
        });

        expect(result.current.dataFrom).toEqual(new Date(NOON - 2 * HOUR));
    });

    it('ignores events that do not mark a query starting', () => {
        const { result } = renderDataTime();

        act(() => {
            result.current.onQueryEvent(
                queryEvent({ id: 'q1', status: 'pending', timestamp: NOON }),
            );
            result.current.onQueryEvent(
                queryEvent({ id: 'q1', status: 'ready', timestamp: NOON }),
            );
            result.current.onQueryEvent(
                queryEvent({ id: 'q1', status: 'error', timestamp: NOON }),
            );
        });

        expect(result.current.dataFrom).toBeUndefined();
    });

    it('starts over when the app is refreshed or its version changes', () => {
        const { result, rerender } = renderDataTime('app:1:0');
        act(() =>
            result.current.onQueryEvent(
                queryEvent({
                    id: 'q1',
                    status: 'running',
                    timestamp: NOON,
                    cacheUpdatedTime: new Date(NOON - 3 * HOUR).toISOString(),
                }),
            ),
        );

        rerender({ key: 'app:1:1' });
        expect(result.current.dataFrom).toBeUndefined();

        act(() =>
            result.current.onQueryEvent(
                queryEvent({
                    id: 'q2',
                    status: 'running',
                    timestamp: NOON + HOUR,
                }),
            ),
        );
        expect(result.current.dataFrom).toEqual(new Date(NOON + HOUR));
    });
});
