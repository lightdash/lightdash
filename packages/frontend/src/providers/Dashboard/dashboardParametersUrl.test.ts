import { type DashboardParameterControl } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    getDashboardParameterOverrides,
    getParameterControlPickOverrides,
    getParameterControlPickParams,
    getPickedParameterOverrides,
    isParameterControlPickParam,
    parseDashboardParametersUrl,
    parseParameterControlPicksUrl,
    reconcileDashboardParameters,
    toDashboardParameters,
} from './dashboardParametersUrl';

describe('dashboard parameter URL helpers', () => {
    it('parses supported parameter values', () => {
        expect(
            parseDashboardParametersUrl(
                JSON.stringify({
                    metric: 'revenue',
                    limit: 10,
                    regions: ['EU', 'US'],
                    limits: [10, 20],
                }),
            ),
        ).toEqual({
            metric: 'revenue',
            limit: 10,
            regions: ['EU', 'US'],
            limits: [10, 20],
        });
    });

    it('parses a date range value and rejects a malformed one', () => {
        const range = {
            operator: 'inThePast',
            values: [14],
            settings: { unitOfTime: 'days', completed: false },
        };
        expect(
            parseDashboardParametersUrl(JSON.stringify({ period: range })),
        ).toEqual({ period: range });
        expect(() =>
            parseDashboardParametersUrl(
                JSON.stringify({ period: { ...range, values: [] } }),
            ),
        ).toThrow();
        expect(
            parseParameterControlPicksUrl(
                new URLSearchParams({
                    'parameter.c-period': JSON.stringify(range),
                }),
            ),
        ).toEqual({ 'c-period': range });
    });

    it.each([
        'null',
        '[]',
        '{"metric":true}',
        '{"metric":{"value":"revenue"}}',
        '{"metric":["revenue",10]}',
        '{"metric":1e309}',
    ])('rejects an invalid parameters value: %s', (value) => {
        expect(() => parseDashboardParametersUrl(value)).toThrow();
    });

    it('converts URL values to dashboard parameter state', () => {
        expect(toDashboardParameters({ metric: 'revenue' })).toEqual({
            metric: { parameterName: 'metric', value: 'revenue' },
        });
    });

    it('only serializes values that differ from saved defaults', () => {
        expect(
            getDashboardParameterOverrides(
                { metric: 'revenue', region: 'EU' },
                {
                    metric: { parameterName: 'metric', value: 'revenue' },
                    region: { parameterName: 'region', value: 'US' },
                },
            ),
        ).toEqual({ region: 'EU' });
    });

    it('serializes a pick equal to the saved mirror when controls are active', () => {
        const picks = { week_start: 'monday', region: null };
        expect(getPickedParameterOverrides(picks)).toEqual({
            week_start: 'monday',
        });
        expect(
            getDashboardParameterOverrides(
                { week_start: 'monday' },
                {
                    week_start: {
                        parameterName: 'week_start',
                        value: 'monday',
                    },
                },
            ),
        ).toEqual({});
    });

    it('preserves runtime overrides in view mode', () => {
        expect(
            reconcileDashboardParameters(
                {
                    metric: { parameterName: 'metric', value: 'profit' },
                },
                {
                    metric: { parameterName: 'metric', value: 'revenue' },
                    region: { parameterName: 'region', value: 'EU' },
                },
                false,
            ),
        ).toEqual({
            metric: { parameterName: 'metric', value: 'profit' },
            region: { parameterName: 'region', value: 'EU' },
        });
    });

    it('drops runtime overrides in edit mode', () => {
        const savedParameters = {
            metric: { parameterName: 'metric', value: 'revenue' },
        };

        expect(
            reconcileDashboardParameters(
                {
                    metric: { parameterName: 'metric', value: 'profit' },
                },
                savedParameters,
                true,
            ),
        ).toEqual(savedParameters);
    });
});

describe('parameter control pick URL helpers', () => {
    const control = (
        id: string,
        key: string,
        value: DashboardParameterControl['value'],
    ): DashboardParameterControl => ({
        id,
        label: null,
        value,
        valueType: { type: 'string', multiple: false },
        parameters: { [key]: 'all' },
    });
    const controls = [
        control('c-region', 'region', 'EU'),
        control('c-status', 'status', null),
    ];

    it('reads each `parameter.<controlId>` key as that control pick', () => {
        expect(
            parseParameterControlPicksUrl(
                new URLSearchParams({
                    'parameter.c-region': '"US"',
                    'parameter.c-status': '["Shipped","Cancelled"]',
                    'parameter.c-cleared': 'null',
                    parameters: '{"metric":"revenue"}',
                    'dateZoom.zoom-1': 'week',
                }),
            ),
        ).toEqual({
            'c-region': 'US',
            'c-status': ['Shipped', 'Cancelled'],
            'c-cleared': null,
        });
    });

    it('ignores a value that is not JSON or not a parameter value', () => {
        expect(
            parseParameterControlPicksUrl(
                new URLSearchParams({
                    'parameter.c-region': 'US',
                    'parameter.c-status': '{"a":1}',
                    'parameter.c-mixed': '["a",1]',
                }),
            ),
        ).toEqual({});
    });

    it('reads a `parameter.__proto__` key as a plain pick, never the prototype', () => {
        const picks = parseParameterControlPicksUrl(
            new URLSearchParams({ 'parameter.__proto__': '["x"]' }),
        );
        expect(Object.getPrototypeOf(picks)).toBe(Object.prototype);
        expect(Object.hasOwn(picks, '__proto__')).toBe(true);
    });

    it('tells a control pick key from the by-name key', () => {
        expect(isParameterControlPickParam('parameter.c-region')).toBe(true);
        expect(isParameterControlPickParam('parameters')).toBe(false);
    });

    it('writes a key per pick that differs from the saved value', () => {
        expect(
            getParameterControlPickParams(controls, {
                'c-region': 'US',
                'c-status': ['Shipped'],
            }),
        ).toEqual({
            'parameter.c-region': '"US"',
            'parameter.c-status': '["Shipped"]',
        });
    });

    it('writes no key for a pick equal to the saved value or for an unknown control', () => {
        expect(
            getParameterControlPickParams(controls, {
                'c-region': 'EU',
                'c-status': null,
                'c-gone': 'x',
            }),
        ).toEqual({});
    });

    it('keeps a cleared pick, as it differs from the saved value', () => {
        expect(
            getParameterControlPickParams(controls, { 'c-region': null }),
        ).toEqual({ 'parameter.c-region': 'null' });
    });

    it('writes a pick that a value by name shows on only some of its keys', () => {
        const twoKeys = {
            ...control('c-both', 'region', 'EU'),
            parameters: { region: 'all' as const, comparison: 'all' as const },
        };
        expect(
            getParameterControlPickParams(
                [twoKeys],
                { 'c-both': 'US' },
                { region: 'US' },
            ),
        ).toEqual({ 'parameter.c-both': '"US"' });
        expect(
            getParameterControlPickParams(
                [twoKeys],
                { 'c-both': 'US' },
                { region: 'US', comparison: 'US' },
            ),
        ).toEqual({});
    });

    it('names picks by parameter for controls without a stable id', () => {
        expect(
            getParameterControlPickOverrides(controls, {
                'c-region': 'US',
                'c-status': 'Shipped',
            }),
        ).toEqual({ region: 'US', status: 'Shipped' });
    });

    it('leaves out by-name picks that are cleared or equal the saved value', () => {
        expect(
            getParameterControlPickOverrides(
                [...controls, control('c-metric', 'metric', 'revenue')],
                { 'c-region': 'EU', 'c-metric': null, 'c-gone': 'x' },
            ),
        ).toEqual({});
    });
});
