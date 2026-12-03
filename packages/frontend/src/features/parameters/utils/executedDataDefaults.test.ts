import { describe, expect, it } from 'vitest';
import {
    getFailedDataDefault,
    getMissingParameterReferences,
    isDataDefaultUnavailable,
    withExecutedDataDefaults,
} from './executedDataDefaults';

const fromData = {
    label: 'As of',
    type: 'date' as const,
    default_from_dimension: {
        model: 'orders',
        dimension: 'order_date',
        aggregate: 'max' as const,
    },
};

describe('withExecutedDataDefaults', () => {
    it('takes the value the first run that used it ran with, over a static default', () => {
        expect(
            withExecutedDataDefaults(
                {
                    as_of: { ...fromData, default: 'today' },
                    region: { label: 'Region', default: 'EU' },
                },
                [
                    {
                        references: [],
                        usedValues: {},
                        ignoredKeys: [],
                        failedDataDefaults: [],
                    },
                    {
                        references: ['as_of'],
                        usedValues: { as_of: '2026-09-01' },
                        ignoredKeys: [],
                        failedDataDefaults: [],
                    },
                    {
                        references: ['as_of'],
                        usedValues: { as_of: '2026-08-01' },
                        ignoredKeys: [],
                        failedDataDefaults: [],
                    },
                ],
            ),
        ).toEqual({
            as_of: { ...fromData, default: '2026-09-01' },
            region: { label: 'Region', default: 'EU' },
        });
    });

    it('has no default and no error before a referencing run finished', () => {
        const { as_of: definition } = withExecutedDataDefaults(
            { as_of: fromData },
            [
                {
                    references: ['region'],
                    usedValues: {},
                    ignoredKeys: [],
                    failedDataDefaults: [],
                },
            ],
        );
        expect(definition).toEqual(fromData);
        expect(isDataDefaultUnavailable(definition)).toBe(false);
    });

    it('is unavailable once a referencing run finished without a value, on copies too', () => {
        const { as_of: definition } = withExecutedDataDefaults(
            { as_of: { ...fromData, default: 'today' } },
            [
                {
                    references: ['as_of'],
                    usedValues: {},
                    ignoredKeys: [],
                    failedDataDefaults: [],
                },
            ],
        );
        expect(definition.default).toBeUndefined();
        expect(isDataDefaultUnavailable({ ...definition, label: 'Copy' })).toBe(
            true,
        );
    });

    it("ignores a run's value for a key its request sent, for the value and the error", () => {
        const { as_of: definition } = withExecutedDataDefaults(
            { as_of: fromData },
            [
                {
                    references: ['as_of'],
                    usedValues: { as_of: '2020-01-01' },
                    ignoredKeys: ['as_of'],
                    failedDataDefaults: [],
                },
                {
                    references: ['as_of'],
                    usedValues: {},
                    ignoredKeys: ['as_of'],
                    failedDataDefaults: [],
                },
            ],
        );
        expect(definition).toEqual(fromData);
        expect(isDataDefaultUnavailable(definition)).toBe(false);
    });

    const failed = {
        references: ['as_of', 'until'],
        usedValues: {},
        ignoredKeys: [],
        failedDataDefaults: ['as_of'],
    };
    const succeeded = {
        references: ['as_of'],
        usedValues: { as_of: '2026-09-01' },
        ignoredKeys: [],
        failedDataDefaults: [],
    };

    it('is unavailable when a run failed to look it up, and only that one', () => {
        const { as_of: asOf, until } = withExecutedDataDefaults(
            { as_of: { ...fromData, default: 'today' }, until: fromData },
            [failed],
        );
        expect(asOf.default).toBeUndefined();
        expect(isDataDefaultUnavailable(asOf)).toBe(true);
        expect(isDataDefaultUnavailable(until)).toBe(false);
    });

    it("takes another run's value over a failed lookup", () => {
        const { as_of: definition } = withExecutedDataDefaults(
            { as_of: fromData },
            [failed, succeeded],
        );
        expect(definition).toEqual({ ...fromData, default: '2026-09-01' });
        expect(isDataDefaultUnavailable(definition)).toBe(false);
    });

    it('clears the failure once a later run replaces the failed one', () => {
        const { as_of: definition } = withExecutedDataDefaults(
            { as_of: fromData },
            [succeeded],
        );
        expect(isDataDefaultUnavailable(definition)).toBe(false);
    });
});

describe('getFailedDataDefault', () => {
    const parameterError = (data: Record<string, unknown>) => ({
        status: 'error' as const,
        error: {
            name: 'ParameterError',
            statusCode: 400,
            message: 'Could not run',
            data,
        },
    });

    it('reads the parameter whose lookup failed', () => {
        expect(
            getFailedDataDefault(
                parameterError({
                    parameter: 'as_of',
                    source: 'max of orders.order_date',
                }),
            ),
        ).toBe('as_of');
    });

    it('is null for any other error', () => {
        expect(
            getFailedDataDefault(
                parameterError({ missingReferences: ['as_of'] }),
            ),
        ).toBeNull();
        expect(
            getFailedDataDefault(parameterError({ parameter: 'as_of' })),
        ).toBeNull();
        expect(
            getFailedDataDefault({
                status: 'error',
                error: {
                    name: 'ForbiddenError',
                    statusCode: 403,
                    message: 'No',
                    data: { parameter: 'as_of', source: 'x' },
                },
            }),
        ).toBeNull();
        expect(getFailedDataDefault(null)).toBeNull();
    });
});

describe('getMissingParameterReferences', () => {
    it('reads the keys a refused SQL query had no value for', () => {
        expect(
            getMissingParameterReferences({
                status: 'error',
                error: {
                    name: 'ParameterError',
                    statusCode: 400,
                    message: 'Missing values for SQL parameter(s): as_of',
                    data: { missingReferences: ['as_of'] },
                },
            }),
        ).toEqual(['as_of']);
        expect(
            getMissingParameterReferences({
                status: 'error',
                error: {
                    name: 'ForbiddenError',
                    statusCode: 403,
                    message: 'No',
                    data: {},
                },
            }),
        ).toBeNull();
        expect(getMissingParameterReferences(null)).toBeNull();
    });
});
