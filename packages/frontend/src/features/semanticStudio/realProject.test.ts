import {
    DbtProjectType,
    ExploreType,
    ExternalSourceStatus,
    ExternalSourceType,
    WarehouseTypes,
    type ExternalConnectionListItem,
    type ExternalSource,
    type Project as LightdashProject,
    type ProjectDbtSourceSummary,
    type SummaryExplore,
    type WarehouseConnection,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { buildProjectTree, sourceDetails } from './model';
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
        project: lightdashProject,
        explores,
        externalSources: [csvSource],
        liveConnections: [
            connection('c-1', 'PostHog', 'posthog'),
            connection('c-2', 'PostHog EU', 'posthog_2'),
        ],
        dbtSources: [],
        warehouseConnections: [],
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
            name: null,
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
            project: lightdashProject,
            explores,
            externalSources: [],
            liveConnections: [
                connection('c-1', 'PostHog', 'posthog'),
                connection('c-3', 'Fresh PostHog', 'posthog_3'),
            ],
            dbtSources: [],
            warehouseConnections: [],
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
            project: lightdashProject,
            explores: [],
            externalSources: [csvSource],
            liveConnections: [],
            dbtSources: [],
            warehouseConnections: [],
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
            project: lightdashProject,
            explores,
            externalSources: [],
            liveConnections: [],
            dbtSources: [],
            warehouseConnections: [],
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

describe('buildRealProject with several semantic layer sources', () => {
    const dbtSource = (
        projectDbtSourceUuid: string,
        name: string,
        overrides: Partial<ProjectDbtSourceSummary> = {},
    ): ProjectDbtSourceSummary => ({
        projectDbtSourceUuid,
        name,
        isPrimary: false,
        precedence: 1,
        type: DbtProjectType.GITHUB,
        repository: null,
        branch: null,
        projectSubPath: null,
        warehouseLocation: { database: null, schema: null },
        hasCredentialError: false,
        ...overrides,
    });
    const warehouseConnection = (
        warehouseConnectionUuid: string,
        name: string,
        isOriginal: boolean,
        warehouseType: WarehouseTypes,
    ) =>
        ({
            warehouseConnectionUuid,
            name,
            isOriginal,
            warehouseType,
        }) as unknown as WarehouseConnection;
    const project = buildRealProject({
        project: lightdashProject,
        explores: [
            summary('orders', { dbtSourceUuid: 's-core' }),
            summary('customers', { dbtSourceUuid: 's-core' }),
            summary('ad_spend', { dbtSourceUuid: 's-marketing' }),
            summary('invoices', {
                dbtSourceUuid: 's-finance',
                warehouseConnectionUuid: 'w-finance',
            }),
            summary('drafted'),
            summary('saved_view', { type: ExploreType.VIRTUAL }),
        ],
        externalSources: [],
        liveConnections: [],
        dbtSources: [
            dbtSource('s-core', 'core', { isPrimary: true, precedence: 0 }),
            dbtSource('s-marketing', 'marketing', {
                type: DbtProjectType.MANIFEST,
            }),
            dbtSource('s-finance', 'finance', {
                repository: 'acme/finance',
                branch: 'main',
            }),
        ],
        warehouseConnections: [
            warehouseConnection(
                'w-core',
                'Core',
                true,
                WarehouseTypes.POSTGRES,
            ),
            warehouseConnection(
                'w-finance',
                'Finance',
                false,
                WarehouseTypes.SNOWFLAKE,
            ),
        ],
    });
    const sourceOf = (exploreName: string) => {
        const explore = project.explores.find(
            ({ name }) => name === exploreName,
        );
        return project.sources.find(({ id }) => id === explore?.sourceId);
    };

    it('puts each model under the source that compiled it', () => {
        expect(sourceOf('orders')).toMatchObject({
            id: 'warehouse',
            name: 'core',
            origin: 'acme/analytics @ main',
        });
        expect(sourceOf('ad_spend')).toMatchObject({
            id: 's-marketing',
            name: 'marketing',
            origin: 'Uploaded dbt manifest',
        });
        expect(sourceOf('invoices')).toMatchObject({
            id: 's-finance',
            name: 'finance',
            origin: 'acme/finance @ main',
        });
    });

    it('keeps a model with no known source under the primary one', () => {
        expect(sourceOf('drafted')?.id).toBe('warehouse');
    });

    it('says which connection each source runs on', () => {
        expect(sourceOf('ad_spend')?.warehouse).toEqual({
            type: WarehouseTypes.POSTGRES,
            label: 'PostgreSQL',
            name: 'Core',
        });
        const finance = sourceOf('invoices');
        expect(finance?.warehouse).toEqual({
            type: WarehouseTypes.SNOWFLAKE,
            label: 'Snowflake',
            name: 'Finance',
        });
        expect(finance ? sourceDetails(project, finance) : []).toEqual([
            'acme/finance @ main',
            'Runs on Finance',
        ]);
    });

    it('lists the sources by name under one group, single-model ones too', () => {
        const { nodes } = buildProjectTree(project);
        const group = nodes.find(({ key }) => key === 'kind:modelled');
        expect(group?.label).toBe('Semantic layer sources');
        expect(group?.children.map(({ label }) => label)).toEqual([
            'core',
            'finance',
            'marketing',
        ]);
    });

    it('leaves virtual views on the project warehouse', () => {
        expect(sourceOf('saved_view')).toMatchObject({
            id: 'virtual-views',
            onWarehouse: true,
        });
        expect(sourceOf('saved_view')?.warehouse).toBeUndefined();
    });
});
