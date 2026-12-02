import { TableSelectionType, type TablesConfiguration } from '../types/api';
import { ExploreType } from '../types/explore';
import {
    getExploreExposure,
    getModelExposure,
    getModelExposureFromSummary,
} from './modelExposure';

const selection = (
    type: TableSelectionType,
    value: string[] | null = null,
): TablesConfiguration => ({ tableSelection: { type, value } });

const ALL = selection(TableSelectionType.ALL);
const sales = { uuid: 'a1', name: 'Sales', tags: ['sales'] };
const anything = { uuid: 'a2', name: 'Anything', tags: null };

describe('getExploreExposure', () => {
    it.each([
        [
            'all models',
            ALL,
            { name: 'orders' },
            { shown: true, reason: 'allModels' },
        ],
        [
            'a tagged model',
            selection(TableSelectionType.WITH_TAGS, ['finance', 'core']),
            { name: 'orders', tags: ['finance'] },
            { shown: true, reason: 'tagged', tags: ['finance'] },
        ],
        [
            'an untagged model',
            selection(TableSelectionType.WITH_TAGS, ['finance']),
            { name: 'orders', tags: ['staging'] },
            { shown: false, reason: 'notTagged', tags: ['finance'] },
        ],
        [
            'a named model',
            selection(TableSelectionType.WITH_NAMES, ['orders']),
            { name: 'orders' },
            { shown: true, reason: 'named' },
        ],
        [
            'an unlisted model',
            selection(TableSelectionType.WITH_NAMES, ['orders']),
            { name: 'customers' },
            { shown: false, reason: 'notNamed' },
        ],
        [
            'a live source explore under a name selection',
            selection(TableSelectionType.WITH_NAMES, ['orders']),
            { name: 'posthog_events', type: ExploreType.API_SOURCE },
            { shown: true, reason: 'userManaged' },
        ],
        [
            'an upload under a tag selection',
            selection(TableSelectionType.WITH_TAGS, ['finance']),
            { name: 'upload', type: ExploreType.EXTERNAL_SOURCE },
            { shown: true, reason: 'userManaged' },
        ],
    ])('reads %s', (_, config, explore, expected) => {
        expect(getExploreExposure(explore, config)).toEqual(expected);
    });
});

describe('getModelExposureFromSummary', () => {
    it.each([
        [
            'a matching explore tag',
            { tags: ['sales'] },
            { access: 'explore', tags: ['sales'] },
        ],
        [
            'only base table fields tagged for the agent',
            { tags: [], baseTableFieldTags: ['sales', 'pii'] },
            { access: 'fields', tags: ['sales'] },
        ],
        [
            'no matching tag anywhere',
            { tags: ['finance'], baseTableFieldTags: ['pii'] },
            { access: 'none', reason: 'noMatch' },
        ],
    ])('reads %s', (_, explore, expected) => {
        expect(
            getModelExposureFromSummary({ name: 'orders', ...explore }, ALL, [
                sales,
            ]).agents[0],
        ).toMatchObject(expected);
    });

    it('lets an agent with no tags use every model', () => {
        expect(
            getModelExposureFromSummary({ name: 'orders', tags: [] }, ALL, [
                anything,
            ]).agents[0],
        ).toMatchObject({ access: 'full', reason: 'agentUntagged' });
    });

    it('gives no agent a model that fails to compile', () => {
        const { agents } = getModelExposureFromSummary(
            { name: 'orders', tags: ['sales'], errors: [{}] },
            ALL,
            [sales, anything],
        );
        expect(agents).toMatchObject([
            { access: 'none', reason: 'compileError' },
            { access: 'none', reason: 'compileError' },
        ]);
    });

    it('gives no agent a model the table selection hides', () => {
        const { explore, agents } = getModelExposureFromSummary(
            { name: 'orders', tags: ['sales'] },
            selection(TableSelectionType.WITH_NAMES, ['customers']),
            [sales, anything],
        );
        expect(explore.shown).toBe(false);
        expect(agents.map(({ access }) => access)).toEqual(['none', 'none']);
    });
});

type TestField = { tags?: string[]; timeIntervalBaseDimensionName?: string };

const table = (
    dimensions: Record<string, TestField>,
    metrics: Record<string, TestField> = {},
) => ({ dimensions, metrics });

describe('getModelExposure', () => {
    const exposureFor = (explore: Parameters<typeof getModelExposure>[0]) =>
        getModelExposure(explore, ALL, [sales]).agents[0] as unknown as Record<
            string,
            unknown
        >;

    it.each([
        [
            'explore tagged, no field tags',
            {
                tags: ['sales'],
                tables: { orders: table({ id: {} }, { total: {} }) },
            },
            { access: 'full', reason: 'tagged', tags: ['sales'] },
        ],
        [
            'explore tagged, some fields tagged',
            {
                tags: ['sales'],
                tables: {
                    orders: table({ id: { tags: ['sales'] }, note: {} }),
                },
            },
            { access: 'partial', visibleFields: 1, totalFields: 2 },
        ],
        [
            'no explore tag, base table fields tagged',
            {
                tags: [],
                tables: {
                    orders: table(
                        { id: { tags: ['sales'] }, note: { tags: [] } },
                        { total: { tags: ['sales'] } },
                    ),
                },
            },
            { access: 'partial', visibleFields: 2, totalFields: 3 },
        ],
        [
            'no explore tag, only joined table fields tagged',
            {
                tags: [],
                tables: {
                    orders: table({ id: {} }),
                    customers: table({ name: { tags: ['sales'] } }),
                },
            },
            { access: 'none', reason: 'joinedTablesOnly' },
        ],
        [
            'no matching tags anywhere',
            {
                tags: ['finance'],
                tables: { orders: table({ id: { tags: ['finance'] } }) },
            },
            { access: 'none', reason: 'noMatch' },
        ],
        [
            'a live source explore carrying its source tags',
            {
                tags: ['sales'],
                type: ExploreType.API_SOURCE,
                tables: { orders: table({ id: {} }) },
            },
            { access: 'full', reason: 'tagged', tags: ['sales'] },
        ],
    ])('reads %s', (_, explore, expected) => {
        expect(
            exposureFor({ name: 'orders', baseTable: 'orders', ...explore }),
        ).toMatchObject(expected);
    });

    it('counts a time interval as its base field', () => {
        expect(
            exposureFor({
                name: 'orders',
                baseTable: 'orders',
                tags: [],
                tables: {
                    orders: table({
                        created: { tags: ['sales'] },
                        created_month: {
                            tags: ['sales'],
                            timeIntervalBaseDimensionName: 'created',
                        },
                        note: {},
                    }),
                },
            }),
        ).toMatchObject({
            access: 'partial',
            visibleFields: 1,
            totalFields: 2,
        });
    });

    it('lets an agent with no tags see every model', () => {
        const [untagged] = getModelExposure(
            {
                name: 'orders',
                tags: [],
                baseTable: 'orders',
                tables: { orders: table({ id: { tags: ['pii'] } }) },
            },
            ALL,
            [anything],
        ).agents;
        expect(untagged).toMatchObject({
            access: 'full',
            reason: 'agentUntagged',
        });
    });
});
