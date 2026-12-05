import { ParameterError } from './errors';
import {
    getMergeNodeParameters,
    QuerySourceType,
    type MergeSourceQuery,
    type SourceQuery,
} from './querySources';

const leg = (
    nodeId: string,
    parameters: Record<string, unknown>,
): SourceQuery =>
    ({
        sourceType: QuerySourceType.SEMANTIC_LAYER,
        nodeId,
        exploreName: 'orders',
        dimensions: [],
        metrics: [],
        parameters,
    }) as SourceQuery;

const merge = {
    sourceType: QuerySourceType.MERGE,
    nodeId: 'm',
    sources: [{ nodeId: 'a' }, { nodeId: 'b' }],
    joinKey: [],
    joinType: 'inner',
} as unknown as MergeSourceQuery;

describe('getMergeNodeParameters', () => {
    test('accepts the same range rule written in another key order', () => {
        const nodes = [
            leg('a', {
                period: {
                    operator: 'inThePast',
                    values: [7],
                    settings: { unitOfTime: 'days', completed: true },
                },
            }),
            leg('b', {
                period: {
                    settings: { completed: true, unitOfTime: 'days' },
                    values: [7],
                    operator: 'inThePast',
                },
            }),
        ];
        expect(getMergeNodeParameters(merge, nodes)).toEqual({
            period: {
                operator: 'inThePast',
                values: [7],
                settings: { unitOfTime: 'days', completed: true },
            },
        });
    });

    test('still refuses sources that set different values', () => {
        const nodes = [leg('a', { region: 'EU' }), leg('b', { region: 'US' })];
        expect(() => getMergeNodeParameters(merge, nodes)).toThrow(
            ParameterError,
        );
    });
});
