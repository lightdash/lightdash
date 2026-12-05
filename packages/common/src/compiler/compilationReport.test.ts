import { type Explore, type ExploreError } from '../types/explore';
import {
    COMPILATION_REPORT_LIST_LIMIT,
    compilationSourceStatuses,
    getExploreSourceUuid,
    limitCompilationList,
} from './compilationReport';

const exploreOf = (overrides: Partial<Explore>): Explore =>
    ({
        name: 'orders',
        label: 'Orders',
        tags: [],
        baseTable: 'orders',
        joinedTables: [],
        tables: {},
        targetDatabase: 'postgres',
        ...overrides,
    }) as Explore;

describe('getExploreSourceUuid', () => {
    it('reads the source of the base table', () => {
        expect(
            getExploreSourceUuid(
                exploreOf({
                    tables: {
                        orders: {
                            dbtSourceUuid: 'source-a',
                        } as Explore['tables'][string],
                        customers: {
                            dbtSourceUuid: 'source-b',
                        } as Explore['tables'][string],
                    },
                }),
            ),
        ).toBe('source-a');
    });

    it('reads the source stamped on an error explore without tables', () => {
        const error = {
            name: 'broken',
            label: 'broken',
            errors: [],
            dbtSourceUuid: 'source-c',
        } as ExploreError & { dbtSourceUuid: string };

        expect(getExploreSourceUuid(error)).toBe('source-c');
    });

    it('returns null when the explore has no source', () => {
        expect(getExploreSourceUuid(exploreOf({}))).toBeNull();
    });
});

describe('compilationSourceStatuses', () => {
    it('gives each source one status in the order of the sources', () => {
        expect(
            compilationSourceStatuses({
                sources: [
                    { sourceUuid: 'a', sourceName: 'Core' },
                    { sourceUuid: 'b', sourceName: 'Finance' },
                    { sourceUuid: 'c', sourceName: 'Deployed' },
                    { sourceUuid: 'a', sourceName: 'Core' },
                ],
                compiledSourceUuids: ['a'],
                skippedSourceUuids: ['b'],
            }),
        ).toEqual([
            { sourceUuid: 'a', sourceName: 'Core', status: 'compiled' },
            { sourceUuid: 'b', sourceName: 'Finance', status: 'skipped' },
            { sourceUuid: 'c', sourceName: 'Deployed', status: 'not_read' },
        ]);
    });

    it('marks a source skipped when it is also listed as compiled', () => {
        expect(
            compilationSourceStatuses({
                sources: [{ sourceUuid: 'a', sourceName: 'Core' }],
                compiledSourceUuids: ['a'],
                skippedSourceUuids: ['a'],
            }),
        ).toEqual([{ sourceUuid: 'a', sourceName: 'Core', status: 'skipped' }]);
    });
});

describe('limitCompilationList', () => {
    it('keeps at most the list limit', () => {
        const items = Array.from(
            { length: COMPILATION_REPORT_LIST_LIMIT + 5 },
            (_, index) => index,
        );

        expect(limitCompilationList(items)).toHaveLength(
            COMPILATION_REPORT_LIST_LIMIT,
        );
        expect(limitCompilationList([1, 2])).toEqual([1, 2]);
    });
});
