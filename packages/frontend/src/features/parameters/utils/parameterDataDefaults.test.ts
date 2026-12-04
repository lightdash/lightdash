import { type LightdashProjectParameter } from '@lightdash/common';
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

describe('getParameterDataDefaults', () => {
    it('keeps only what the server resolved: keys it was sent no value for and not excluded', () => {
        expect(
            getParameterDataDefaults(
                { as_of: '2024-05-01', status: 'Shipped', region: 'EU' },
                { status: 'Shipped' },
                null,
                ['region'],
            ),
        ).toEqual({ as_of: '2024-05-01' });
    });

    it('marks the parameter of a failed lookup', () => {
        expect(
            getParameterDataDefaults(
                undefined,
                {},
                {
                    status: 'error',
                    error: {
                        name: 'ParameterError',
                        statusCode: 400,
                        message: "Couldn't load the default value",
                        data: { parameter: 'as_of', source: {} },
                    },
                },
            ),
        ).toEqual({ as_of: null });
    });

    it('ignores other errors', () => {
        expect(
            getParameterDataDefaults(
                undefined,
                {},
                {
                    status: 'error',
                    error: {
                        name: 'ParameterError',
                        statusCode: 400,
                        message: 'Missing parameters',
                        data: {},
                    },
                },
            ),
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
    it('leaves looked-up values out of what Explore receives and keeps the rest', () => {
        expect(
            withoutDataDefaults(
                { as_of: '2026-03-03', region: 'EU', plain: 'x' },
                { as_of: '2026-03-03', status: null },
            ),
        ).toEqual({ region: 'EU', plain: 'x' });
        expect(withoutDataDefaults(undefined, { as_of: '2026-03-03' })).toBe(
            undefined,
        );
    });
});
