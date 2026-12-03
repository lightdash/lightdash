import { DimensionType, type ParameterDefinitions } from '@lightdash/common';
import { waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHookWithProviders } from '../../../testing/testUtils';
import { withParameterDataDefaults } from '../utils/parameterDataDefaults';
import { useParameterDataDefaults } from './useParameterDataDefaults';

const lookup = vi.hoisted(() => vi.fn());
vi.mock('../../../hooks/useFieldValues', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getFieldValueAggregateAsync: lookup,
}));
// undefined while the project loads
const timezone = vi.hoisted(() => ({
    value: 'UTC' as string | undefined,
    enabled: [] as boolean[],
}));
vi.mock('./useProjectQueryTimezone', () => ({
    useLoadedProjectQueryTimezone: (enabled: boolean) => {
        timezone.enabled.push(enabled);
        return timezone.value;
    },
}));
const embed = vi.hoisted(() => ({ value: {} as object }));
vi.mock('../../../ee/providers/Embed/useEmbed', () => ({
    default: () => embed.value,
}));

const definitions: ParameterDefinitions = {
    as_of: {
        label: 'As of',
        type: 'date',
        default_from_dimension: {
            model: 'orders',
            dimension: 'order_date',
            aggregate: 'max',
        },
    },
    region: { label: 'Region', type: 'string' },
};

const render = (
    values = {},
    skipValued = false,
    defs: ParameterDefinitions = definitions,
) =>
    renderHookWithProviders(() =>
        useParameterDataDefaults({
            projectUuid: 'project-uuid',
            definitions: defs,
            values,
            skipValued,
        }),
    );

describe('useParameterDataDefaults', () => {
    beforeEach(() => {
        lookup.mockReset();
        timezone.value = 'UTC';
        timezone.enabled = [];
        embed.value = {};
    });

    it('looks up a parameter with default_from_dimension, with the other parameters values', async () => {
        lookup.mockResolvedValue({
            value: '2026-03-04T00:00:00.000Z',
            type: DimensionType.DATE,
        });
        const { result } = render({ region: 'EMEA', as_of: '2020-01-01' });
        expect(result.current).toEqual({ as_of: { status: 'loading' } });
        await waitFor(() =>
            expect(result.current).toEqual({
                as_of: { status: 'ready', value: '2026-03-04' },
            }),
        );
        expect(lookup).toHaveBeenCalledTimes(1);
        expect(lookup.mock.calls[0].slice(1)).toEqual([
            'project-uuid',
            'orders',
            'orders_order_date',
            'max',
            { region: 'EMEA' },
        ]);
    });

    it('makes no request for a parameter without default_from_dimension', () => {
        const { result } = render({}, false, { region: definitions.region });
        expect(result.current).toEqual({});
        expect(lookup).not.toHaveBeenCalled();
    });

    it('skips a parameter that has a value when asked to', () => {
        const { result } = render({ as_of: '2020-01-01' }, true);
        expect(result.current).toEqual({});
        expect(lookup).not.toHaveBeenCalled();
        // Nothing to convert, so the project is not read
        expect(timezone.enabled).toEqual([false]);
    });

    it('looks up again for another embed token', async () => {
        lookup.mockResolvedValue({ value: 'a', type: DimensionType.STRING });
        embed.value = { embedToken: 'wide' };
        const { rerender } = render();
        await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
        embed.value = { embedToken: 'narrow' };
        rerender();
        await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
    });

    it('keeps a TIMESTAMP loading until the project timezone is known', async () => {
        timezone.value = undefined;
        lookup.mockResolvedValue({
            value: '2026-03-04T02:30:00.000Z',
            type: DimensionType.TIMESTAMP,
        });
        const { result, rerender } = render();
        await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(result.current.as_of).toEqual({ status: 'loading' });
        timezone.value = 'America/New_York';
        rerender();
        await waitFor(() =>
            expect(result.current.as_of).toEqual({
                status: 'ready',
                value: '2026-03-03',
            }),
        );
    });

    it('gives no data default to a parameter the embed viewer may not change', async () => {
        lookup.mockResolvedValue({ value: 'a', type: DimensionType.STRING });
        const source = definitions.as_of.default_from_dimension;
        embed.value = {
            embedToken: 'token',
            content: {
                type: 'dashboard',
                parameterInteractivity: {
                    enabled: true,
                    allowedParameters: ['open'],
                },
            },
        };
        const { result } = render({}, false, {
            open: { label: 'Open', default_from_dimension: source },
            fixed: { label: 'Fixed', default_from_dimension: source },
        });
        await waitFor(() =>
            expect(result.current).toEqual({
                open: { status: 'ready', value: 'a' },
            }),
        );
    });

    it('is unavailable when the value is not one of the fixed options', async () => {
        lookup.mockResolvedValue({ value: 'c', type: DimensionType.STRING });
        const source = definitions.as_of.default_from_dimension;
        const { result } = render({}, false, {
            fixed: {
                label: 'Fixed',
                options: ['a', 'b'],
                default_from_dimension: source,
            },
            open: {
                label: 'Open',
                options: ['a', 'b'],
                allow_custom_values: true,
                default_from_dimension: source,
            },
        });
        await waitFor(() =>
            expect(result.current).toEqual({
                fixed: { status: 'unavailable' },
                open: { status: 'ready', value: 'c' },
            }),
        );
    });

    it('dates a TIMESTAMP in the project timezone', async () => {
        timezone.value = 'America/New_York';
        lookup.mockResolvedValue({
            value: '2026-03-04T02:30:00.000Z',
            type: DimensionType.TIMESTAMP,
        });
        const { result } = render();
        await waitFor(() =>
            expect(result.current.as_of).toEqual({
                status: 'ready',
                value: '2026-03-03',
            }),
        );
    });

    it('turns a number parameter into a number and a string one into a string', async () => {
        lookup.mockResolvedValue({ value: '42', type: DimensionType.NUMBER });
        const source = definitions.as_of.default_from_dimension;
        const { result } = render({}, false, {
            n: { label: 'N', type: 'number', default_from_dimension: source },
            s: { label: 'S', default_from_dimension: source },
        });
        await waitFor(() =>
            expect(result.current).toEqual({
                n: { status: 'ready', value: 42 },
                s: { status: 'ready', value: '42' },
            }),
        );
        // Identical lookups share one request
        expect(lookup).toHaveBeenCalledTimes(1);
    });

    it('is unavailable when the lookup returns nothing or fails', async () => {
        lookup.mockResolvedValue(null);
        const empty = render();
        await waitFor(() =>
            expect(empty.result.current.as_of).toEqual({
                status: 'unavailable',
            }),
        );
        lookup.mockRejectedValue(new Error('Forbidden'));
        const failed = render({ region: 'APAC' });
        await waitFor(() =>
            expect(failed.result.current.as_of).toEqual({
                status: 'unavailable',
            }),
        );
    });
});

describe('withParameterDataDefaults', () => {
    it('fills only the parameters left without a value', () => {
        expect(
            withParameterDataDefaults(
                { picked: 'mine', cleared: null },
                {
                    picked: { status: 'ready', value: 'theirs' },
                    cleared: { status: 'ready', value: 'filled' },
                    loading: { status: 'loading' },
                    missing: { status: 'unavailable' },
                },
            ),
        ).toEqual({ picked: 'mine', cleared: 'filled' });
    });

    it('leaves an empty value, an empty list and zero alone, as the server does', () => {
        const ready = { status: 'ready' as const, value: 'filled' };
        const values = { text: '', list: [], zero: 0 };
        expect(
            withParameterDataDefaults(values, {
                text: ready,
                list: ready,
                zero: ready,
            }),
        ).toEqual(values);
    });
});
