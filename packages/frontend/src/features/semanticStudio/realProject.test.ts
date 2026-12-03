import {
    DbtProjectType,
    ExploreType,
    ExternalSourceStatus,
    ExternalSourceType,
    TableSelectionType,
    WarehouseTypes,
    type ExternalConnectionListItem,
    type ExternalSource,
    type Project as LightdashProject,
    type SummaryExplore,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { buildRealProject } from './realProject';

const lightdashProject = {
    projectUuid: 'p',
    name: 'Jaffle shop',
    organizationUuid: 'org',
    warehouseConnection: { type: WarehouseTypes.POSTGRES },
    dbtConnection: {
        type: DbtProjectType.GITHUB,
        repository: 'acme/analytics',
        branch: 'main',
    },
} as unknown as LightdashProject;

const exposureSettings = {
    tablesConfiguration: {
        tableSelection: { type: TableSelectionType.ALL, value: null },
    },
    agents: [],
};

const summary = (
    name: string,
    overrides: Record<string, unknown> = {},
): SummaryExplore =>
    ({
        name,
        label: name,
        tags: [],
        groupLabel: undefined,
        groups: undefined,
        databaseName: 'db',
        schemaName: 'public',
        description: '',
        warehouseConnectionUuid: null,
        ...overrides,
    }) as unknown as SummaryExplore;

const csvRef = {
    sourceUuid: 'csv-1',
    tableUuid: 't-1',
    sourceType: ExternalSourceType.CSV,
};

const csvSource = {
    sourceUuid: 'csv-1',
    type: ExternalSourceType.CSV,
    name: 'sales_targets',
    connection: {
        type: ExternalSourceType.CSV,
        originalFilename: 'targets.csv',
    },
    status: ExternalSourceStatus.ERROR,
    errorMessage: 'Column count changed',
} as unknown as ExternalSource;

const connection = (
    uuid: string,
    name: string,
    liveSourceName: string | null,
): ExternalConnectionListItem =>
    ({
        externalConnectionUuid: uuid,
        name,
        liveSourceName,
        apiSource: { connector: 'posthog' },
    }) as unknown as ExternalConnectionListItem;

const explores: SummaryExplore[] = [
    summary('orders', { groups: ['sales', 'core'] }),
    summary('customers', {
        groupLabel: 'People',
        description: 'All customers',
    }),
    summary('broken', { errors: [{ message: 'Missing column id' }] }),
    summary('big_orders', { type: ExploreType.VIRTUAL }),
    summary('sales_targets', {
        type: ExploreType.EXTERNAL_SOURCE,
        externalSource: csvRef,
    }),
    summary('posthog_events', { type: ExploreType.API_SOURCE }),
    summary('posthog_2_events', { type: ExploreType.API_SOURCE }),
    summary('shopify_orders', {
        type: ExploreType.API_SOURCE,
        label: 'Shopify orders',
    }),
    summary('orders_rollup', { type: ExploreType.PRE_AGGREGATE }),
];

describe('buildRealProject', () => {
    const everything = buildRealProject({
        ...exposureSettings,
        project: lightdashProject,
        explores,
        externalSources: [csvSource],
        liveConnections: [
            connection('c-1', 'PostHog', 'posthog'),
            connection('c-2', 'PostHog EU', 'posthog_2'),
        ],
    });
    const sourceOf = (exploreName: string) => {
        const explore = everything.explores.find(
            ({ name }) => name === exploreName,
        );
        return everything.sources.find(({ id }) => id === explore?.sourceId);
    };

    it('names the warehouse and where the dbt project lives', () => {
        expect(everything.warehouse).toEqual({
            type: 'postgres',
            label: 'PostgreSQL',
        });
        expect(sourceOf('orders')).toMatchObject({
            kind: 'modelled',
            origin: 'acme/analytics @ main',
        });
    });

    it('keeps groups, falling back to the group label', () => {
        const byName = new Map(
            everything.explores.map((explore) => [explore.name, explore]),
        );
        expect(byName.get('orders')?.groupPath).toEqual(['sales', 'core']);
        expect(byName.get('customers')?.groupPath).toEqual(['People']);
        expect(byName.get('customers')?.description).toBe('All customers');
    });

    it('shows explores that failed to compile, with their errors', () => {
        expect(
            everything.explores.find(({ name }) => name === 'broken')?.warnings,
        ).toEqual(['Missing column id']);
    });

    it('sorts virtual views, external sources and live sources into their kinds', () => {
        expect(sourceOf('big_orders')?.kind).toBe('sqlViews');
        expect(sourceOf('sales_targets')).toMatchObject({
            kind: 'files',
            type: 'csv',
            name: 'targets.csv',
            status: 'Column count changed',
        });
        expect(sourceOf('posthog_events')).toMatchObject({
            kind: 'live',
            name: 'PostHog',
            connectionUuid: 'c-1',
        });
    });

    it('matches the longest live source name first', () => {
        expect(sourceOf('posthog_2_events')?.name).toBe('PostHog EU');
    });

    it('gives an unlisted live explore its own source, named after it', () => {
        expect(sourceOf('shopify_orders')).toMatchObject({
            id: 'live:shopify_orders',
            kind: 'live',
            name: 'Shopify orders',
        });
        expect(sourceOf('shopify_orders')?.connectionUuid).toBeUndefined();
    });

    it('gives a live source without explores its own page', () => {
        const project = buildRealProject({
            ...exposureSettings,
            project: lightdashProject,
            explores,
            externalSources: [],
            liveConnections: [
                connection('c-1', 'PostHog', 'posthog'),
                connection('c-3', 'Fresh PostHog', 'posthog_3'),
            ],
        });
        expect(project.sources.find(({ id }) => id === 'c-3')).toMatchObject({
            kind: 'live',
            name: 'Fresh PostHog',
            connectionUuid: 'c-3',
            settingsPath: null,
        });
        expect(
            project.explores.some(({ sourceId }) => sourceId === 'c-3'),
        ).toBe(false);
    });

    it('gives an external source without explores its own page', () => {
        const project = buildRealProject({
            ...exposureSettings,
            project: lightdashProject,
            explores: [],
            externalSources: [csvSource],
            liveConnections: [],
        });
        expect(project.sources).toEqual([
            expect.objectContaining({
                id: 'csv-1',
                kind: 'files',
                type: 'csv',
                settingsPath: null,
            }),
        ]);
    });

    it.each([
        ['model_sources', 'From its model sources'],
        ['cli_only', 'Deployed from the CLI'],
    ] as const)(
        'names where the models of a project with no dbt connection come from (%s)',
        (compileState, origin) => {
            const project = buildRealProject({
                project: {
                    ...lightdashProject,
                    dbtConnection: { type: DbtProjectType.NONE },
                } as LightdashProject,
                explores: [summary('orders')],
                externalSources: [],
                liveConnections: [],
                compileState,
                ...exposureSettings,
            });
            expect(project.sources[0]).toMatchObject({
                kind: 'modelled',
                origin,
            });
        },
    );

    it('leaves out pre-aggregates', () => {
        expect(
            everything.explores.some(({ name }) => name === 'orders_rollup'),
        ).toBe(false);
    });

    it('registers each source once', () => {
        const ids = everything.sources.map(({ id }) => id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('still shows external and live explores to people who cannot list their sources', () => {
        const limited = buildRealProject({
            ...exposureSettings,
            project: lightdashProject,
            explores,
            externalSources: [],
            liveConnections: [],
        });
        const names = limited.explores.map(({ name }) => name);
        expect(names).toEqual(
            expect.arrayContaining([
                'sales_targets',
                'posthog_events',
                'shopify_orders',
            ]),
        );
        const csv = limited.sources.find(({ id }) => id === 'csv-1');
        expect(csv).toMatchObject({
            kind: 'files',
            type: 'csv',
            name: 'sales_targets',
            status: null,
        });
        const live = limited.sources.filter(({ kind }) => kind === 'live');
        expect(live).toHaveLength(3);
        // The integration, and so its logo, still comes from the name.
        expect(live.map(({ integration }) => integration)).toEqual([
            'posthog',
            'posthog',
            // Not an available integration: the generic icon.
            undefined,
        ]);
    });
});
