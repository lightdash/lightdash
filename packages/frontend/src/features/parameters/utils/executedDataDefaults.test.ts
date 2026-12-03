import { describe, expect, it } from 'vitest';
import {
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
                    { references: [], usedValues: {} },
                    {
                        references: ['as_of'],
                        usedValues: { as_of: '2026-09-01' },
                    },
                    {
                        references: ['as_of'],
                        usedValues: { as_of: '2026-08-01' },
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
            [{ references: ['region'], usedValues: {} }],
        );
        expect(definition).toEqual(fromData);
        expect(isDataDefaultUnavailable(definition)).toBe(false);
    });

    it('is unavailable once a referencing run finished without a value, on copies too', () => {
        const { as_of: definition } = withExecutedDataDefaults(
            { as_of: { ...fromData, default: 'today' } },
            [{ references: ['as_of'], usedValues: {} }],
        );
        expect(definition.default).toBeUndefined();
        expect(isDataDefaultUnavailable({ ...definition, label: 'Copy' })).toBe(
            true,
        );
    });
});
