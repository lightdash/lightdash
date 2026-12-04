import {
    type LightdashProjectParameter,
    type ParameterDefinitions,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    getParameterDataDefaults,
    isDataDefaultUnavailable,
    withDataDefault,
    withoutDataDefaults,
} from './parameterDataDefaults';

const dataDefault: LightdashProjectParameter = {
    label: 'As of',
    type: 'date',
    default_from_dimension: {
        model: 'orders',
        dimension: 'order_date',
        aggregate: 'max',
    },
};

const definitions: ParameterDefinitions = {
    as_of: dataDefault,
    cutoff: dataDefault,
    status: { label: 'Status', type: 'string' },
    region: { label: 'Region', type: 'string' },
    currency: { label: 'Currency', type: 'string', default: 'USD' },
};

describe('getParameterDataDefaults', () => {
    it('keeps only looked-up defaults: data-default keys sent no value and not excluded', () => {
        expect(
            getParameterDataDefaults({
                usedValues: {
                    as_of: '2024-05-01',
                    cutoff: '2024-04-01',
                    status: 'Shipped',
                },
                sentValues: { status: 'Shipped' },
                excludedKeys: ['cutoff'],
                definitions,
                error: null,
            }),
        ).toEqual({ as_of: '2024-05-01' });
    });

    it('leaves out a chart-saved or static default value of a parameter without a data default', () => {
        expect(
            getParameterDataDefaults({
                usedValues: {
                    as_of: '2024-05-01',
                    region: 'EU',
                    currency: 'USD',
                    unknown: 'x',
                },
                sentValues: {},
                excludedKeys: [],
                definitions,
                error: null,
            }),
        ).toEqual({ as_of: '2024-05-01' });
    });

    it('marks the parameter of a failed lookup', () => {
        expect(
            getParameterDataDefaults({
                usedValues: undefined,
                sentValues: {},
                excludedKeys: [],
                definitions,
                error: {
                    status: 'error',
                    error: {
                        name: 'ParameterError',
                        statusCode: 400,
                        message: "Couldn't load the default value",
                        data: { parameter: 'as_of', source: {} },
                    },
                },
            }),
        ).toEqual({ as_of: null });
    });

    it('ignores other errors', () => {
        expect(
            getParameterDataDefaults({
                usedValues: undefined,
                sentValues: {},
                excludedKeys: [],
                definitions,
                error: {
                    status: 'error',
                    error: {
                        name: 'ParameterError',
                        statusCode: 400,
                        message: 'Missing parameters',
                        data: {},
                    },
                },
            }),
        ).toEqual({});
    });
});

describe('withDataDefault', () => {
    it('shows a resolved data default as the default', () => {
        expect(withDataDefault(dataDefault, '2024-05-01')).toEqual({
            ...dataDefault,
            default: '2024-05-01',
        });
    });

    it('leaves other definitions and unresolved defaults as they are', () => {
        const plain: LightdashProjectParameter = {
            label: 'Status',
            type: 'string',
        };
        expect(withDataDefault(plain, 'x')).toBe(plain);
        expect(withDataDefault(dataDefault, undefined)).toBe(dataDefault);
        expect(withDataDefault(dataDefault, null)).toBe(dataDefault);
    });
});

describe('isDataDefaultUnavailable', () => {
    it('is true only for a data default whose lookup failed', () => {
        expect(isDataDefaultUnavailable(dataDefault, null)).toBe(true);
        expect(isDataDefaultUnavailable(dataDefault, undefined)).toBe(false);
        expect(
            isDataDefaultUnavailable({ label: 'Status', type: 'string' }, null),
        ).toBe(false);
    });
});

describe('withoutDataDefaults', () => {
    const tile = {
        sentValues: {},
        excludedKeys: [],
        chartSavedValues: {},
        definitions,
    };

    it("leaves the tile's looked-up default out of what Explore receives", () => {
        expect(
            withoutDataDefaults({
                ...tile,
                usedValues: { as_of: '2026-03-03', status: 'Shipped' },
            }),
        ).toEqual({ status: 'Shipped' });
        expect(withoutDataDefaults({ ...tile, usedValues: undefined })).toBe(
            undefined,
        );
    });

    it('keeps the value the viewer picked for a data-default parameter', () => {
        expect(
            withoutDataDefaults({
                ...tile,
                usedValues: { as_of: '2026-01-15' },
                sentValues: { as_of: '2026-01-15' },
            }),
        ).toEqual({ as_of: '2026-01-15' });
    });

    it('keeps chart-saved and static default values the dashboard did not send', () => {
        expect(
            withoutDataDefaults({
                ...tile,
                usedValues: {
                    as_of: '2026-03-03',
                    region: 'EU',
                    currency: 'USD',
                },
            }),
        ).toEqual({ region: 'EU', currency: 'USD' });
    });

    it('treats an excluded key as looked up unless the chart saved a value for it', () => {
        const excluded = {
            ...tile,
            excludedKeys: ['as_of'],
            usedValues: { as_of: '2026-03-03' },
        };
        expect(withoutDataDefaults(excluded)).toEqual({});
        expect(
            withoutDataDefaults({
                ...excluded,
                chartSavedValues: { as_of: '2026-03-03' },
            }),
        ).toEqual({ as_of: '2026-03-03' });
    });
});
