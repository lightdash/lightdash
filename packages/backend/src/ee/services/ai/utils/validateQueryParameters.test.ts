import {
    AiAgentValidatorError,
    FilterOperator,
    UnitOfTime,
    type DateRangeParameterValue,
    type Explore,
    type ParametersValuesMap,
} from '@lightdash/common';
import { validateQueryParameters } from './validators';

const explore = {
    name: 'orders',
    label: 'Orders',
    baseTable: 'orders',
    joinedTables: [],
    tables: {
        orders: {
            name: 'orders',
            label: 'Orders',
            parameters: {
                period: { label: 'Period', type: 'date_range' },
                region: { label: 'Region', options: ['EU', 'US'] },
            },
            dimensions: {
                in_period: {
                    name: 'in_period',
                    table: 'orders',
                    parameterReferences: [
                        'orders.period.start',
                        'orders.period.end',
                        'orders.region',
                    ],
                },
            },
            metrics: {},
            lineageGraph: {},
        },
    },
} as unknown as Explore;

const pastTwoWeeks: DateRangeParameterValue = {
    operator: FilterOperator.IN_THE_PAST,
    values: [2],
    settings: { unitOfTime: UnitOfTime.weeks, completed: true },
};

const validate = (parameters: ParametersValuesMap) => () =>
    validateQueryParameters(parameters, explore, {});

describe('validateQueryParameters with date ranges', () => {
    it('accepts a range for a range parameter referenced by its parts', () => {
        expect(validate({ 'orders.period': pastTwoWeeks })).not.toThrow();
    });

    it.each([
        [
            'a count of zero',
            { ...pastTwoWeeks, values: [0] },
            'the count must be a whole number',
        ],
        ['a string', 'last 2 weeks', 'expected a date range'],
    ])('rejects %s for a range parameter', (_label, value, message) => {
        expect(validate({ 'orders.period': value })).toThrow(
            AiAgentValidatorError,
        );
        expect(validate({ 'orders.period': value })).toThrow(message);
    });

    it('rejects a range for a parameter of another type', () => {
        expect(validate({ 'orders.region': pastTwoWeeks })).toThrow(
            'only date range parameters take a date range',
        );
    });

    it('still checks options on other parameters', () => {
        expect(validate({ 'orders.region': 'APAC' })).toThrow(
            'Allowed options: EU, US',
        );
    });
});
