import { Ability } from '@casl/ability';
import {
    AlreadyExistsError,
    ApiConnectorType,
    ConflictError,
    FeatureFlags,
    ForbiddenError,
    getHubspotSearchPath,
    getLiveSourceFeatureFlag,
    HUBSPOT_ORIGIN,
    HUBSPOT_OWNERS_PATH,
    HUBSPOT_PATH_PREFIXES,
    HUBSPOT_SCHEMAS_PATH,
    NotFoundError,
    ParameterError,
    POSTHOG_TEST_QUERY,
    PromotionAction,
    QueryExecutionContext,
    TimeoutError,
    type CreateExternalConnection,
    type Explore,
    type ExternalConnection,
    type LiveSourceAccessRule,
    type LiveSourceCatalogChange,
    type PossibleAbilities,
    type UpdateExternalConnection,
} from '@lightdash/common';
import { parse, stringify } from 'yaml';
import { buildAccount } from '../../../auth/account/account.mock';
import { getLiveSourceDefinitionHashes } from '../../../services/QuerySourceService/live/explores/build';
import { type LiveSourceFieldEdits } from '../../../services/QuerySourceService/live/explores/fields';
import {
    parseLiveSourceFieldState,
    type LiveSourceFieldState,
} from '../../../services/QuerySourceService/live/explores/source';
import {
    type LiveSourceStoredModel,
    type LiveSourceStoredModels,
} from '../../../services/QuerySourceService/live/explores/stored';
import { hubspotIntegration } from '../../../services/QuerySourceService/live/integrations/hubspot';
import {
    HUBSPOT_CUSTOM_OBJECT_SCHEMAS,
    hubspotSearchPage,
} from '../../../services/QuerySourceService/live/integrations/hubspot/hubspot.fixtures';
import { POSTHOG_EVENTS_EXPLORE } from '../../../services/QuerySourceService/live/integrations/postHog/models';
import { runLiveRequest } from '../../../services/QuerySourceService/live/query/run';
import { SecureFetchError } from '../../../utils/secureFetch/secureFetch';
import * as secureFetchModule from '../../../utils/secureFetch/secureFetch';
import {
    type DeletedLiveSource,
    type LiveSourceEdits,
} from '../../models/LiveSourceModel';
import {
    ModelDocumentsChangedError,
    type ProjectModelDocumentModel,
} from '../../models/ProjectModelDocumentModel';
import { ExternalConnectionService } from '../ExternalConnectionService/ExternalConnectionService';
import { LiveSourceService } from './LiveSourceService';

// The tests declare a flag for every integration but Statsig, which stands in
// for an integration that declares none.
vi.mock('@lightdash/common', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@lightdash/common')>();
    return {
        ...actual,
        getLiveSourceFeatureFlag: (connector: string) =>
            connector === actual.ApiConnectorType.STATSIG
                ? undefined
                : `live-source-${connector}`,
    };
});

vi.mock('../../../utils/secureFetch/secureFetch', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('../../../utils/secureFetch/secureFetch')
        >();
    return { ...actual, secureFetch: vi.fn() };
});

const mockSecureFetch = vi.mocked(secureFetchModule.secureFetch);

const posthogConnection = (
    overrides: Partial<ExternalConnection> = {},
): ExternalConnection => ({
    externalConnectionUuid: 'conn-1',
    projectUuid: 'proj-1',
    organizationUuid: 'org-1',
    name: 'Product analytics',
    slug: 'product-analytics',
    type: 'bearer_token',
    origin: 'https://eu.posthog.com',
    instructions: null,
    allowedPathPrefixes: ['/api/projects/303731/query/'],
    allowedMethods: ['POST'],
    allowedContentTypes: ['application/json'],
    responseMaxBytes: 25 * 1024 * 1024,
    requestMaxBytes: 262_144,
    timeoutMs: 45_000,
    rateLimitPerMinute: null,
    apiKeyName: null,
    apiKeyLocation: null,
    oauthScopes: null,
    customHeaders: null,
    kind: 'live_source',
    apiSource: { connector: ApiConnectorType.POSTHOG, projectId: '303731' },
    hasSecret: true,
    createdByUserUuid: 'user-1',
    updatedByUserUuid: 'user-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
});

const account = buildAccount();

/** Stores a model's YAML generated from the source's settings, or removes it when its explore is off, as a reset does */
const resetModels = async (service: LiveSourceService, models: string[]) => {
    for (const model of models) {
        // oxlint-disable-next-line no-await-in-loop -- one change set at a time, as the document store requires
        await service.resetLiveSourceModelFile(
            account,
            'proj-1',
            'conn-1',
            model,
        );
    }
};

const buildService = ({
    connections = [posthogConnection()],
    canView = true,
    canManage = canView,
    deletedSources = [],
    takenExploreNames = [],
    namesHeldAtClaim = [],
    hasExplores = false,
    chartCount = 0,
    userAttributes = {},
    orgAttributeNames = [],
    disabledIntegrations = [],
}: {
    connections?: ExternalConnection[];
    canView?: boolean;
    canManage?: boolean;
    deletedSources?: DeletedLiveSource[];
    takenExploreNames?: string[];
    /** Names other sources store between the list and the claim. */
    namesHeldAtClaim?: string[];
    hasExplores?: boolean;
    chartCount?: number;
    /** The querying user's attribute values. */
    userAttributes?: Record<string, string[]>;
    /** Attribute names that exist in the organization. */
    orgAttributeNames?: string[];
    /** Integrations whose feature flag is off for the organization. */
    disabledIntegrations?: ApiConnectorType[];
} = {}) => {
    let storedModels: LiveSourceStoredModels = {};
    const modelChanges: {
        source: string;
        model: string;
        contentBefore: string | null;
        contentAfter: string | null;
    }[] = [];
    const refreshes: {
        refreshUuid: string;
        changes: LiveSourceCatalogChange[];
    }[] = [];
    let fieldState: LiveSourceFieldState = {
        scan: null,
        legacy: null,
        fields: {},
        explores: {},
        aiHint: null,
        targetLabel: null,
        tags: [],
    };
    const externalConnectionModel = {
        findByUuid: vi
            .fn()
            .mockImplementation(async (uuid: string) =>
                connections.find(
                    (connection) => connection.externalConnectionUuid === uuid,
                ),
            ),
        list: vi.fn().mockResolvedValue(connections),
        getProjectOrganizationUuid: vi.fn().mockResolvedValue('org-1'),
        findProjectAbilityContext: vi.fn().mockResolvedValue({
            organizationUuid: 'org-1',
            projectType: 'DEFAULT',
            projectCreatedByUserUuid: null,
            upstreamProjectUuid: null,
        }),
        getDecryptedSecret: vi.fn().mockResolvedValue('phx_secret'),
        create: vi.fn().mockResolvedValue(connections[0]),
        update: vi.fn().mockResolvedValue(connections[0]),
        softDelete: vi.fn().mockResolvedValue(undefined),
        rotateSecret: vi.fn().mockResolvedValue(undefined),
    };
    const liveSourceModel = {
        chargeApiSourceRateBuckets: vi.fn().mockResolvedValue({
            charged: true,
            now: new Date(),
            windows: [],
        }),
        refundApiSourceRateBuckets: vi.fn().mockResolvedValue(undefined),
        holdApiSourceRateBuckets: vi.fn().mockResolvedValue(undefined),
        bookApiSourceRateTurn: vi.fn().mockImplementation(async () => ({
            booked: true,
            turnAt: new Date(),
            now: new Date(),
        })),
        tryTakeApiSourceRateSlot: vi.fn().mockResolvedValue(true),
        releaseApiSourceRateSlot: vi.fn().mockResolvedValue(undefined),
        insertApiSourceCall: vi.fn().mockResolvedValue(undefined),
        setLiveSourceCacheTtl: vi.fn().mockResolvedValue(undefined),
        setLiveSourceRateLimits: vi.fn().mockResolvedValue(undefined),
        deleteApiSourceRateBucket: vi.fn().mockResolvedValue(undefined),
        purgeLiveSourceCache: vi.fn().mockResolvedValue(undefined),
        getApiSourceUsage: vi.fn().mockResolvedValue([]),
        getApiSourceRateUsage: vi.fn().mockResolvedValue({
            now: new Date('2026-11-23T14:00:00.000Z'),
            buckets: [],
        }),
        setApiSourceSchema: vi.fn().mockResolvedValue(undefined),
        getApiSourceSchemas: vi.fn().mockResolvedValue(new Map()),
        listDeletedLiveSources: vi.fn().mockResolvedValue(deletedSources),
        listHeldLiveSourceNames: vi
            .fn()
            .mockImplementation(
                async (_project: string, exceptUuid: string | null) =>
                    new Set([
                        ...deletedSources.flatMap(({ sourceName }) =>
                            sourceName ? [sourceName] : [],
                        ),
                        ...connections.flatMap((connection) =>
                            connection.externalConnectionUuid !== exceptUuid &&
                            connection.liveSourceName
                                ? [connection.liveSourceName]
                                : [],
                        ),
                    ]),
            ),
        reattachLiveSourceName: vi
            .fn()
            .mockImplementation(
                async (
                    _project: string,
                    _uuid: string,
                    _name: string,
                    fields: LiveSourceFieldEdits,
                    explores: LiveSourceFieldState['explores'] = {},
                ) => {
                    fieldState = {
                        ...fieldState,
                        fields,
                        explores,
                    };
                    return true;
                },
            ),
        claimLiveSourceName: vi
            .fn()
            .mockImplementation(
                async (
                    _project: string,
                    uuid: string,
                    candidates: string[],
                ) => {
                    const held = new Set([
                        ...namesHeldAtClaim,
                        ...connections.flatMap((connection) =>
                            connection.externalConnectionUuid !== uuid &&
                            connection.liveSourceName
                                ? [connection.liveSourceName]
                                : [],
                        ),
                    ]);
                    return (
                        candidates.find((candidate) => !held.has(candidate)) ??
                        null
                    );
                },
            ),
        restoreLiveSourceDetails: vi.fn().mockResolvedValue(undefined),
        setLiveSourceAccessRule: vi
            .fn()
            .mockImplementation(
                async (
                    uuid: string,
                    accessRule: LiveSourceAccessRule | null,
                ) => {
                    connections.forEach((connection, index) => {
                        if (connection.externalConnectionUuid === uuid) {
                            connections.splice(index, 1, {
                                ...connection,
                                accessRule,
                            });
                        }
                    });
                },
            ),
        saveLiveSourceTargetLabel: vi.fn().mockResolvedValue(undefined),
        withLiveSourceBuildLock: vi.fn(
            async (
                _uuid: string,
                rebuild: (trx: unknown) => Promise<unknown>,
                trx?: unknown,
            ) => rebuild(trx ?? { id: 'build-trx' }),
        ),
        listLiveSourceRefs: vi.fn().mockResolvedValue([]),
        getLiveSourceFieldState: vi
            .fn()
            .mockImplementation(async () => fieldState),
        getLiveSourceStoredModels: vi
            .fn()
            .mockImplementation(async () => storedModels),
        saveLiveSourceStoredModel: vi
            .fn()
            .mockImplementation(
                async (
                    _uuid: string,
                    model: string,
                    stored: LiveSourceStoredModel | null,
                ) => {
                    const { [model]: _replaced, ...others } = storedModels;
                    storedModels = stored
                        ? { ...others, [model]: stored }
                        : others;
                },
            ),
        recordLiveSourceModelChanges: vi.fn().mockImplementation(
            async ({
                source,
                changes,
            }: {
                source: string;
                changes: {
                    model: string;
                    contentBefore: string | null;
                    contentAfter: string | null;
                }[];
            }) => {
                const written = changes.filter(
                    ({ contentBefore, contentAfter }) =>
                        contentBefore !== contentAfter,
                );
                modelChanges.push(
                    ...written.map(
                        ({ model, contentBefore, contentAfter }) => ({
                            source,
                            model,
                            contentBefore,
                            contentAfter,
                        }),
                    ),
                );
                return written.length > 0 ? 'change-set-1' : null;
            },
        ),
        recordLiveSourceRefresh: vi
            .fn()
            .mockImplementation(
                async ({ changes }: { changes: LiveSourceCatalogChange[] }) => {
                    const refreshUuid = `refresh-${refreshes.length + 1}`;
                    refreshes.push({ refreshUuid, changes });
                    return refreshUuid;
                },
            ),
        getLiveSourceRefreshes: vi
            .fn()
            .mockImplementation(async () => [...refreshes].reverse()),
        getLiveSourceModelHistory: vi
            .fn()
            .mockImplementation(async (_uuid: string, model: string) =>
                modelChanges
                    .filter((change) => change.model === model)
                    .reverse(),
            ),
        updateLiveSourceEdits: vi
            .fn()
            .mockImplementation(
                async (
                    _uuid: string,
                    update: (current: LiveSourceEdits) => LiveSourceEdits,
                ) => {
                    const next = update({
                        scan: fieldState.scan,
                        fields: fieldState.fields,
                        explores: fieldState.explores,
                    });
                    fieldState = { ...fieldState, ...next };
                    return next;
                },
            ),
    };
    const savedChartModel = {
        getChartCountPerField: vi.fn().mockResolvedValue([]),
        getChartCountForExplores: vi.fn().mockResolvedValue(chartCount),
        getContentOnExplore: vi
            .fn()
            .mockResolvedValue({ charts: [], dashboards: [] }),
    };
    const spacePermissionService = {
        getAccessibleSpaceUuids: vi
            .fn()
            .mockImplementation(async (_action, _user, spaceUuids: string[]) =>
                spaceUuids.filter((uuid) => uuid !== 'private-space'),
            ),
    };
    const analytics = { track: vi.fn(), trackAccount: vi.fn() };
    const schedulerClient = {
        scanApiSourceSchema: vi.fn().mockResolvedValue({ jobId: 'job-1' }),
    };
    const projectModel = {
        replaceApiSourceExplores: vi.fn().mockResolvedValue(undefined),
        deleteApiSourceExplores: vi.fn().mockResolvedValue(undefined),
        findExploreNamesTakenByOthers: vi
            .fn()
            .mockImplementation(
                async (_project, _connection, names: string[]) =>
                    names.filter((name) => takenExploreNames.includes(name)),
            ),
        hasApiSourceExplores: vi.fn().mockResolvedValue(hasExplores),
        getApiSourceExploreNames: vi.fn().mockResolvedValue(['posthog_events']),
        listApiSourceExploreHashes: vi.fn().mockResolvedValue([]),
        getApiSourceFieldIds: vi.fn().mockResolvedValue([]),
    };
    const userAttributesModel = {
        getAttributeValuesForOrgMember: vi
            .fn()
            .mockResolvedValue(userAttributes),
        find: vi
            .fn()
            .mockResolvedValue(orgAttributeNames.map((name) => ({ name }))),
    };
    const featureFlagModel = {
        get: vi.fn(async ({ featureFlagId }: { featureFlagId: string }) => ({
            id: featureFlagId,
            enabled: !disabledIntegrations.some(
                (connector) =>
                    getLiveSourceFeatureFlag(connector) === featureFlagId,
            ),
        })),
        getDisabledLiveIntegrations: vi.fn(
            async () =>
                new Set(
                    disabledIntegrations.filter(
                        (connector) => !!getLiveSourceFeatureFlag(connector),
                    ),
                ),
        ),
    };
    const modelDocuments: { name: string; content: string; version: number }[] =
        [];
    const changeSets: (Parameters<
        ProjectModelDocumentModel['createChangeSet']
    >[0] & {
        revisions: Record<
            string,
            { before: string | null; after: string | null }
        >;
        trx: unknown;
    })[] = [];
    const changeSetTrx = { id: 'change-set-trx' };
    // Stands in for the document store: versions count up, a stale read is refused
    const projectModelDocumentModel = {
        findDocumentsForLiveSource: vi.fn(
            async (_uuid: string, _trx?: unknown) =>
                modelDocuments.map((document) => ({ ...document })),
        ),
        findLiveDocument: vi.fn(async (_uuid: string, name: string) =>
            modelDocuments.find((document) => document.name === name),
        ),
        findModelHistory: vi.fn(async (_projectUuid: string, name: string) =>
            changeSets
                .filter(({ documents }) =>
                    documents.some((document) => document.name === name),
                )
                .reverse()
                .map(({ source, revisions }, index) => ({
                    changeSetUuid: `change-set-${index}`,
                    source: source.kind,
                    question: null,
                    reverted: false,
                    createdAt: new Date(0),
                    contentBefore: revisions[name]?.before ?? null,
                    contentAfter: revisions[name]?.after ?? null,
                    otherModels: [],
                    by: 'Ada Lovelace',
                    byUserUuid: 'user-1',
                })),
        ),
        createChangeSet: vi.fn(
            async <T>(
                args: Parameters<
                    ProjectModelDocumentModel['createChangeSet']
                >[0],
                deploy: (trx: never) => Promise<T>,
            ) => {
                const unchanged =
                    modelDocuments.length === args.readVersions.size &&
                    modelDocuments.every(
                        ({ name, version }) =>
                            args.readVersions.get(name) === version,
                    );
                if (!unchanged) throw new ModelDocumentsChangedError();
                const revisions: Record<
                    string,
                    { before: string | null; after: string | null }
                > = {};
                args.documents.forEach(({ name, content }) => {
                    const index = modelDocuments.findIndex(
                        (document) => document.name === name,
                    );
                    revisions[name] = {
                        before: modelDocuments[index]?.content ?? null,
                        after: content,
                    };
                    const version = (modelDocuments[index]?.version ?? 0) + 1;
                    if (index >= 0) modelDocuments.splice(index, 1);
                    if (content !== null) {
                        modelDocuments.push({ name, content, version });
                    }
                });
                changeSets.push({ ...args, revisions, trx: changeSetTrx });
                return {
                    changeSetUuid: `change-set-${changeSets.length}`,
                    deployed: await deploy(changeSetTrx as never),
                };
            },
        ),
    };
    const serviceArgs = {
        featureFlagModel,
        projectModelDocumentModel,
        projectModel,
        savedChartModel,
        spacePermissionService,
        allowedPrivateHostCidrs: {},
        externalConnectionModel,
        liveSourceModel,
        analytics,
        schedulerClient,
        userAttributesModel,
    };
    const service = new LiveSourceService(serviceArgs as never);
    const connectionService = new ExternalConnectionService({
        ...serviceArgs,
        liveSourceService: service,
    } as never);
    vi.spyOn(
        connectionService as unknown as { createAuditedAbility: () => unknown },
        'createAuditedAbility',
    ).mockImplementation(() =>
        (
            service as unknown as { createAuditedAbility: () => unknown }
        ).createAuditedAbility(),
    );

    vi.spyOn(
        service as unknown as { createAuditedAbility: () => unknown },
        'createAuditedAbility',
    ).mockReturnValue({
        can: (action: string) => (action === 'view' ? canView : canManage),
        cannot: (action: string) => !(action === 'view' ? canView : canManage),
    });
    /** Stores each explore's generated YAML as its model document, as a source's first Refresh does */
    const storeStartingModels = async (connectionUuid = 'conn-1') => {
        const files = await service.getLiveSourceModelFiles(
            account,
            'proj-1',
            connectionUuid,
        );
        modelDocuments.push(
            ...files.map(({ exploreName, yaml }) => ({
                name: exploreName,
                content: yaml,
                version: 1,
            })),
        );
    };
    return {
        service,
        connectionService,
        storeStartingModels,
        externalConnectionModel,
        liveSourceModel,
        analytics,
        schedulerClient,
        projectModel,
        savedChartModel,
        userAttributesModel,
        featureFlagModel,
        projectModelDocumentModel,
        modelDocuments,
        changeSets,
        changeSetTrx,
    };
};

const postHogQueryResponse = (
    columns: [string, string][],
    results: unknown[][],
) => ({
    status: 200,
    contentType: 'application/json',
    headers: {},
    bodyText: JSON.stringify({
        columns: columns.map(([name]) => name),
        types: columns,
        results,
        error: null,
    }),
});

beforeEach(() => {
    mockSecureFetch.mockReset();
    mockSecureFetch.mockResolvedValue({
        status: 200,
        contentType: 'application/json',
        headers: {},
        bodyText: JSON.stringify({
            columns: ['week', 'wau'],
            types: [
                ['week', 'Date'],
                ['wau', 'UInt64'],
            ],
            results: [['2026-10-19', 31]],
            error: null,
        }),
    });
});

describe('LiveSourceService api sources', () => {
    it('runs a PostHog query through the guarded fetch with the stored key', async () => {
        const { service } = buildService();
        const source = await service.getLiveSource(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );

        const result = await runLiveRequest(source, {
            query: 'SELECT 1 AS a',
            limit: 10,
        });

        expect(result.rows).toEqual([{ week: '2026-10-19', wau: 31 }]);
        const [url, init] = mockSecureFetch.mock.calls[0];
        expect(url).toBe('https://eu.posthog.com/api/projects/303731/query/');
        expect(init.method).toBe('POST');
        expect(init.headers?.Authorization).toBe('Bearer phx_secret');
        expect(init.timeoutMs).toBe(45_000);
        // Integration calls may wait past secureFetch's usual 30 s
        expect(init.maxTimeoutMs).toBe(60_000);
    });

    it('refuses a connection that is not a live source', async () => {
        const { service } = buildService({
            connections: [posthogConnection({ apiSource: null })],
        });
        await expect(
            service.getLiveSource(account, 'proj-1', 'conn-1', 60_000),
        ).rejects.toThrow(ParameterError);
    });

    it('refuses a data app connection', async () => {
        const { service } = buildService({
            connections: [posthogConnection({ kind: 'data_app' })],
        });
        await expect(
            service.getLiveSource(account, 'proj-1', 'conn-1', 60_000),
        ).rejects.toThrow(ParameterError);
    });

    it('refuses an account that cannot query the source explores', async () => {
        const { service } = buildService({ canView: false });
        await expect(
            service.getLiveSource(account, 'proj-1', 'conn-1', 60_000),
        ).rejects.toThrow(ForbiddenError);
    });

    it.each([
        ['a viewer of its explores without the SQL runner', 'Explore', false],
        ['a SQL runner user who views its explores', 'Explore', true],
        [
            'a data app builder the source was linked for',
            'ExternalConnection',
            false,
        ],
    ] as const)(
        'lets %s query the source directly: %s',
        async (who, subject, allowed) => {
            const { service } = buildService({
                connections: [
                    posthogConnection({ allowDataAppBuilderLinking: true }),
                ],
            });
            vi.spyOn(
                service as unknown as { createAuditedAbility: () => unknown },
                'createAuditedAbility',
            ).mockReturnValue(
                new Ability<PossibleAbilities>([
                    {
                        action: 'view',
                        subject,
                        conditions: { projectUuid: 'proj-1' },
                    },
                    ...(who.startsWith('a SQL runner') ||
                    subject === 'ExternalConnection'
                        ? [
                              {
                                  action: 'manage' as const,
                                  subject: 'SqlRunner' as const,
                                  conditions: { projectUuid: 'proj-1' },
                              },
                          ]
                        : []),
                ]),
            );
            const query = service.getLiveSource(
                account,
                'proj-1',
                'conn-1',
                60_000,
            );
            if (allowed) {
                await expect(query).resolves.toBeDefined();
            } else {
                await expect(query).rejects.toThrow(ForbiddenError);
            }
        },
    );

    it('reports a timeout as a timeout', async () => {
        mockSecureFetch.mockRejectedValue(
            new SecureFetchError('timeout', 'timed out'),
        );
        const { service } = buildService();
        const source = await service.getLiveSource(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );
        const error = await runLiveRequest(source, {
            query: 'SELECT 1 AS a',
            limit: 10,
        }).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(TimeoutError);
        expect((error as Error).message).toBe(
            'Live source "Product analytics" did not respond within 45 seconds',
        );
    });

    it('tracks the hourly limit as a query fills it', async () => {
        const { service, externalConnectionModel, liveSourceModel, analytics } =
            buildService();
        liveSourceModel.chargeApiSourceRateBuckets.mockResolvedValue({
            charged: true,
            now: new Date(),
            windows: [
                { bucketId: 'hour', windowStartedAt: new Date(), used: 2_400 },
            ],
        });
        const source = await service.getLiveSource(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );

        await runLiveRequest(source, { query: 'SELECT 1 AS a', limit: 10 });

        expect(analytics.trackAccount).toHaveBeenCalledExactlyOnceWith(
            account,
            {
                event: 'live_source.rate_limit_reached',
                properties: {
                    organizationId: 'org-1',
                    projectId: 'proj-1',
                    externalConnectionUuid: 'conn-1',
                    integration: ApiConnectorType.POSTHOG,
                    bucket: 'hour',
                    windowMs: 3_600_000,
                    limit: 2_400,
                    isSetByAdmin: false,
                },
            },
        );
    });

    it('logs a finished query with what its calls cost', async () => {
        const { service, externalConnectionModel, liveSourceModel, analytics } =
            buildService();
        const source = await service.getLiveSource(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );
        await runLiveRequest(source, { query: 'SELECT 1 AS a', limit: 10 });
        const { bodyText } = await mockSecureFetch.mock.results[0].value;

        await source.logCall({
            queryUuid: 'query-1',
            context: QueryExecutionContext.AI,
            query: 'SELECT 1 AS a',
            rowLimit: 10,
            outcome: 'ok',
            errorCode: null,
            errorMessage: null,
            durationMs: 120,
            rowCount: 1,
            columnCount: 2,
            truncated: false,
            cacheHit: false,
        });

        expect(
            liveSourceModel.insertApiSourceCall,
        ).toHaveBeenCalledExactlyOnceWith({
            external_connection_uuid: 'conn-1',
            project_uuid: 'proj-1',
            user_uuid: account.user.id,
            context: QueryExecutionContext.AI,
            query_uuid: 'query-1',
            query: 'SELECT 1 AS a',
            row_limit: 10,
            outcome: 'ok',
            error_message: null,
            provider_status: 200,
            api_calls: 1,
            duration_ms: 120,
            row_count: 1,
            column_count: 2,
            truncated: false,
            response_bytes: Buffer.byteLength(bodyText, 'utf8'),
            cache_hit: false,
        });
        const [, trackedEvent] = analytics.trackAccount.mock.calls[0];
        expect(trackedEvent).toMatchObject({
            event: 'live_source.query_finished',
            properties: {
                externalConnectionUuid: 'conn-1',
                projectId: 'proj-1',
                context: QueryExecutionContext.AI,
                outcome: 'ok',
                errorOrigin: null,
                errorCode: null,
                cacheHit: false,
                apiCalls: 1,
                providerStatus: 200,
                durationMs: 120,
                rowCount: 1,
                truncated: false,
                responseBytes: Buffer.byteLength(bodyText, 'utf8'),
            },
        });
        // The query text can hold filter values, so it stays out of analytics.
        expect(JSON.stringify(trackedEvent)).not.toContain('SELECT 1 AS a');
    });

    it('counts a call that never got a response, and never fails on logging', async () => {
        mockSecureFetch.mockRejectedValue(
            new SecureFetchError('timeout', 'timed out'),
        );
        const { service, externalConnectionModel, liveSourceModel } =
            buildService();
        liveSourceModel.insertApiSourceCall.mockRejectedValue(
            new Error('database is down'),
        );
        const source = await service.getLiveSource(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );
        await expect(
            runLiveRequest(source, { query: 'SELECT 1 AS a', limit: 10 }),
        ).rejects.toThrow(TimeoutError);

        expect(source.usage()).toEqual({
            apiCalls: 1,
            responseBytes: 0,
            providerStatus: null,
        });
        await expect(
            source.logCall({
                queryUuid: 'query-1',
                context: QueryExecutionContext.AI,
                query: 'SELECT 1 AS a',
                rowLimit: 10,
                outcome: 'timeout',
                errorCode: 'live_source.upstream.timeout',
                errorMessage: 'timed out',
                durationMs: 45_000,
                rowCount: null,
                columnCount: null,
                truncated: null,
                cacheHit: false,
            }),
        ).resolves.toBeUndefined();
    });

    it('tells a refusal and a failure of ours from the integration failing', async () => {
        const { service, analytics } = buildService();
        const source = await service.getLiveSource(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );
        const call = {
            queryUuid: 'query-3',
            context: QueryExecutionContext.AI,
            query: 'SELECT 1 AS a',
            rowLimit: 10,
            errorMessage: 'failed',
            durationMs: 10,
            rowCount: null,
            columnCount: null,
            truncated: null,
            cacheHit: false,
        };

        await source.logCall({
            ...call,
            outcome: 'timeout',
            errorCode: 'live_source.upstream.timeout',
        });
        await source.logCall({
            ...call,
            outcome: 'invalid_request',
            errorCode: 'live_source.internal.invalid_request',
        });
        await source.logCall({
            ...call,
            outcome: 'invalid_request',
            errorCode: 'live_source.refused.row_limit',
        });

        const tracked = analytics.trackAccount.mock.calls.map(
            ([, event]) => event.properties,
        );
        expect(tracked).toEqual([
            expect.objectContaining({
                errorOrigin: 'integration',
                errorCode: 'live_source.upstream.timeout',
            }),
            expect.objectContaining({
                errorOrigin: 'internal',
                errorCode: 'live_source.internal.invalid_request',
            }),
            expect.objectContaining({
                errorOrigin: 'refused',
                errorCode: 'live_source.refused.row_limit',
            }),
        ]);
    });

    it('logs a reused result as a cache hit that made no API calls', async () => {
        const { service, externalConnectionModel, liveSourceModel, analytics } =
            buildService();
        const source = await service.getLiveSource(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );

        await source.logCall({
            queryUuid: 'query-2',
            context: QueryExecutionContext.AI,
            query: 'SELECT 1 AS a',
            rowLimit: 10,
            outcome: 'ok',
            errorCode: null,
            errorMessage: null,
            durationMs: 8,
            rowCount: 1,
            columnCount: 2,
            truncated: null,
            cacheHit: true,
        });

        expect(
            liveSourceModel.insertApiSourceCall,
        ).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ cache_hit: true, api_calls: 0 }),
        );
        const [, trackedEvent] = analytics.trackAccount.mock.calls[0];
        expect(trackedEvent).toMatchObject({
            event: 'live_source.query_finished',
            properties: { cacheHit: true, apiCalls: 0 },
        });
    });

    it('shows usage only to accounts that manage connections', async () => {
        const { service } = buildService({ canView: false });
        await expect(
            service.getApiSourceUsage(account, 'proj-1'),
        ).rejects.toThrow(ForbiddenError);
    });

    it('lists only api source connections', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                connections: [
                    posthogConnection(),
                    posthogConnection({
                        externalConnectionUuid: 'conn-2',
                        apiSource: null,
                    }),
                ],
            });
        const connections = await service.listApiSourceConnections(
            account,
            'proj-1',
        );
        expect(connections.map((c) => c.externalConnectionUuid)).toEqual([
            'conn-1',
        ]);
        expect(externalConnectionModel.list).toHaveBeenCalledWith(
            'proj-1',
            'org-1',
            { kind: 'live_source' },
        );
    });

    describe('sources for explore queries', () => {
        it('lists a source to a viewer of its explores without the SQL runner', async () => {
            const { service } = buildService({
                canView: true,
                canManage: false,
            });
            const forExplores = await service.listLiveSourcesForExplores(
                account,
                'proj-1',
            );
            expect(forExplores.map((c) => c.externalConnectionUuid)).toEqual([
                'conn-1',
            ]);
            // A raw query still needs the SQL runner
            await expect(
                service.listApiSourceConnections(account, 'proj-1'),
            ).resolves.toEqual([]);
        });

        it('hides a source whose explores the account cannot view', async () => {
            const { service } = buildService({ canView: false });
            await expect(
                service.listLiveSourcesForExplores(account, 'proj-1'),
            ).resolves.toEqual([]);
        });

        it('hides a source the user fails the access rule for', async () => {
            const { service } = buildService({
                connections: [
                    posthogConnection({
                        accessRule: { required: { team: ['sales'] }, any: {} },
                    }),
                ],
                userAttributes: {},
            });
            await expect(
                service.listLiveSourcesForExplores(account, 'proj-1'),
            ).resolves.toEqual([]);
        });

        it('leaves a source with no explores yet to those who manage it', async () => {
            const { service, projectModel } = buildService({
                canView: true,
                canManage: false,
            });
            projectModel.getApiSourceExploreNames.mockResolvedValue([]);
            await expect(
                service.listLiveSourcesForExplores(account, 'proj-1'),
            ).resolves.toEqual([]);
        });
    });
});

describe('LiveSourceService rate-limit usage', () => {
    it('reads the shared buckets of the source under its integration limits', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService();
        const usage = await service.getApiSourceRateLimitUsage(
            account,
            'proj-1',
            'conn-1',
        );

        expect(liveSourceModel.getApiSourceRateUsage).toHaveBeenCalledWith(
            'conn-1',
        );
        expect(usage).toMatchObject({
            checkedAt: '2026-11-23T14:00:00.000Z',
            limitedUntil: null,
        });
    });

    it('refuses an account that cannot view the source', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                canView: false,
            });
        await expect(
            service.getApiSourceRateLimitUsage(account, 'proj-1', 'conn-1'),
        ).rejects.toThrow(ForbiddenError);
        expect(liveSourceModel.getApiSourceRateUsage).not.toHaveBeenCalled();
    });

    it('refuses a connection that is not a live source', async () => {
        const { service } = buildService({
            connections: [posthogConnection({ apiSource: null })],
        });
        await expect(
            service.getApiSourceRateLimitUsage(account, 'proj-1', 'conn-1'),
        ).rejects.toThrow(ParameterError);
    });
});

describe('LiveSourceService api source schema scans', () => {
    it('scans events and property keys in two calls and stores the result', async () => {
        mockSecureFetch
            .mockResolvedValueOnce(
                postHogQueryResponse(
                    [
                        ['event_name', 'String'],
                        ['event_count', 'UInt64'],
                    ],
                    [
                        ['$pageview', 1200],
                        ['signed_up', 40],
                    ],
                ),
            )
            .mockResolvedValueOnce(
                postHogQueryResponse(
                    [
                        ['property_key', 'String'],
                        ['occurrences', 'UInt64'],
                    ],
                    [['$browser', 900]],
                ),
            );
        const { service, externalConnectionModel, liveSourceModel } =
            buildService();

        const scan = await service.scanApiSourceSchema(
            account,
            'proj-1',
            'conn-1',
        );

        expect(scan).toMatchObject({
            status: 'ready',
            events: [
                { name: '$pageview', count: 1200 },
                { name: 'signed_up', count: 40 },
            ],
            eventsTruncated: false,
            propertyKeys: ['$browser'],
        });
        expect(mockSecureFetch).toHaveBeenCalledTimes(2);
        expect(liveSourceModel.chargeApiSourceRateBuckets).toHaveBeenCalled();
        expect(liveSourceModel.setApiSourceSchema).toHaveBeenCalledWith(
            'conn-1',
            scan,
        );
    });

    it('scans for someone who manages the source without viewing its explores', async () => {
        mockSecureFetch
            .mockResolvedValueOnce(
                postHogQueryResponse(
                    [
                        ['event', 'String'],
                        ['occurrences', 'UInt64'],
                    ],
                    [['$pageview', 1]],
                ),
            )
            .mockResolvedValueOnce(
                postHogQueryResponse(
                    [
                        ['property_key', 'String'],
                        ['occurrences', 'UInt64'],
                    ],
                    [],
                ),
            );
        const { service } = buildService();
        vi.spyOn(
            service as unknown as { createAuditedAbility: () => unknown },
            'createAuditedAbility',
        ).mockReturnValue(
            new Ability<PossibleAbilities>([
                {
                    action: 'manage',
                    subject: 'LiveSource',
                    conditions: { projectUuid: 'proj-1' },
                },
            ]),
        );

        const scan = await service.scanApiSourceSchema(
            account,
            'proj-1',
            'conn-1',
        );

        expect(scan).toMatchObject({ status: 'ready' });
    });

    it('waits out a 429 part-way through a scan and keeps what it read', async () => {
        mockSecureFetch
            .mockResolvedValueOnce(
                postHogQueryResponse(
                    [
                        ['event_name', 'String'],
                        ['event_count', 'UInt64'],
                    ],
                    [['$pageview', 1200]],
                ),
            )
            .mockResolvedValueOnce({
                status: 429,
                contentType: 'application/json',
                headers: { 'retry-after': '0' },
                bodyText: JSON.stringify({ detail: 'Slow down' }),
            })
            .mockResolvedValueOnce(
                postHogQueryResponse(
                    [
                        ['property_key', 'String'],
                        ['occurrences', 'UInt64'],
                    ],
                    [['$browser', 900]],
                ),
            );
        const { service, externalConnectionModel, liveSourceModel } =
            buildService();
        liveSourceModel.chargeApiSourceRateBuckets.mockResolvedValue({
            charged: true,
            now: new Date(),
            windows: [
                { bucketId: 'minute', windowStartedAt: new Date(), used: 1 },
            ],
        });

        const scan = await service.scanApiSourceSchema(
            account,
            'proj-1',
            'conn-1',
        );

        expect(scan).toMatchObject({
            status: 'ready',
            events: [{ name: '$pageview', count: 1200 }],
            propertyKeys: ['$browser'],
        });
        expect(mockSecureFetch).toHaveBeenCalledTimes(3);
        expect(liveSourceModel.holdApiSourceRateBuckets).toHaveBeenCalledOnce();
    });

    it('stores a failed scan when PostHog refuses the key', async () => {
        mockSecureFetch.mockResolvedValueOnce({
            status: 401,
            contentType: 'application/json',
            headers: {},
            bodyText: JSON.stringify({ detail: 'Invalid key' }),
        });
        const { service, externalConnectionModel, liveSourceModel } =
            buildService();

        const scan = await service.scanApiSourceSchema(
            account,
            'proj-1',
            'conn-1',
        );

        expect(scan).toMatchObject({ status: 'failed' });
        expect(liveSourceModel.setApiSourceSchema).toHaveBeenCalledWith(
            'conn-1',
            scan,
        );
    });

    it('lists ready scans as schema tables', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                connections: [
                    posthogConnection(),
                    posthogConnection({ externalConnectionUuid: 'conn-2' }),
                ],
            });
        liveSourceModel.getApiSourceSchemas.mockResolvedValue(
            new Map([
                [
                    'conn-1',
                    {
                        status: 'ready',
                        scannedAt: new Date(),
                        windowDays: 30,
                        events: [{ name: '$pageview', count: 3 }],
                        eventsTruncated: false,
                        propertyKeys: null,
                    },
                ],
                ['conn-2', { status: 'pending', requestedAt: new Date() }],
            ]),
        );

        const tables = await service.listApiSourceSchemaTables(
            account,
            'proj-1',
        );

        expect(tables.map(({ reference }) => reference)).toEqual(['conn-1']);
    });
});

describe('LiveSourceService live source writes', () => {
    const postHogCreate: CreateExternalConnection = {
        name: 'PostHog',
        type: 'bearer_token',
        origin: 'https://eu.posthog.com',
        secret: 'phx_secret',
        allowedPathPrefixes: ['/api/projects/303731/query/'],
        allowedMethods: ['POST'],
        allowedContentTypes: ['application/json'],
        apiSource: {
            connector: ApiConnectorType.POSTHOG,
            projectId: '303731',
        },
    };

    it('queues a schema scan when a PostHog source is created', async () => {
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
            schedulerClient,
        } = buildService();
        await connectionService.create(account, 'proj-1', postHogCreate);

        expect(liveSourceModel.setApiSourceSchema).toHaveBeenCalledWith(
            'conn-1',
            expect.objectContaining({ status: 'pending' }),
        );
        expect(schedulerClient.scanApiSourceSchema).toHaveBeenCalledWith({
            organizationUuid: 'org-1',
            projectUuid: 'proj-1',
            userUuid: account.user.id,
            externalConnectionUuid: 'conn-1',
        });
    });

    it('marks the scan failed when it cannot be queued', async () => {
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
            schedulerClient,
        } = buildService();
        schedulerClient.scanApiSourceSchema.mockRejectedValueOnce(
            new Error('queue down'),
        );
        await connectionService.create(account, 'proj-1', postHogCreate);

        expect(liveSourceModel.setApiSourceSchema).toHaveBeenLastCalledWith(
            'conn-1',
            expect.objectContaining({ status: 'failed' }),
        );
    });

    it('tracks a live source lifecycle under live_source events', async () => {
        const { connectionService, analytics } = buildService();
        await connectionService.create(account, 'proj-1', postHogCreate);
        await connectionService.update(account, 'proj-1', 'conn-1', {
            name: 'PostHog EU',
        });
        await connectionService.rotateSecret(
            account,
            'proj-1',
            'conn-1',
            'phx_rotated',
        );
        await connectionService.delete(account, 'proj-1', 'conn-1');

        const properties = {
            organizationId: 'org-1',
            projectId: 'proj-1',
            externalConnectionUuid: 'conn-1',
            integration: ApiConnectorType.POSTHOG,
        };
        const tracked = analytics.track.mock.calls.map(([event]) => event);
        expect(tracked).toEqual([
            {
                event: 'live_source.created',
                userId: account.user.id,
                properties: { ...properties, authType: 'bearer_token' },
            },
            {
                event: 'live_source.updated',
                userId: account.user.id,
                properties,
            },
            {
                event: 'live_source.secret_rotated',
                userId: account.user.id,
                properties,
            },
            {
                event: 'live_source.deleted',
                userId: account.user.id,
                properties,
            },
        ]);
    });

    it('lists only live sources, through the live source filter', async () => {
        const { service, externalConnectionModel } = buildService({
            connections: [
                posthogConnection(),
                posthogConnection({
                    externalConnectionUuid: 'conn-2',
                    kind: 'data_app',
                    apiSource: null,
                }),
            ],
        });
        const listed = await service.list(account, 'proj-1');
        expect(externalConnectionModel.list).toHaveBeenCalledWith(
            'proj-1',
            'org-1',
            { kind: 'live_source' },
        );
        expect(listed.map((source) => source.externalConnectionUuid)).toEqual([
            'conn-1',
        ]);
    });

    it('refuses to list live sources to someone who cannot manage them', async () => {
        const { service } = buildService({});
        vi.spyOn(
            service as unknown as { createAuditedAbility: () => unknown },
            'createAuditedAbility',
        ).mockReturnValue(new Ability<PossibleAbilities>([]));
        await expect(service.list(account, 'proj-1')).rejects.toThrow(
            ForbiddenError,
        );
    });

    it('gets a live source and refuses a data app connection', async () => {
        const { service } = buildService({
            connections: [
                posthogConnection(),
                posthogConnection({
                    externalConnectionUuid: 'conn-2',
                    kind: 'data_app',
                    apiSource: null,
                }),
            ],
        });
        await expect(
            service.get(account, 'proj-1', 'conn-1'),
        ).resolves.toMatchObject({ kind: 'live_source' });
        await expect(service.get(account, 'proj-1', 'conn-2')).rejects.toThrow(
            ParameterError,
        );
    });

    it('refuses to update, delete or rotate a data app connection directly', async () => {
        const { service } = buildService({
            connections: [
                posthogConnection({ kind: 'data_app', apiSource: null }),
            ],
        });
        await expect(
            service.update(account, 'proj-1', 'conn-1', { name: 'x' }),
        ).rejects.toThrow(ParameterError);
        await expect(
            service.delete(account, 'proj-1', 'conn-1'),
        ).rejects.toThrow(ParameterError);
        await expect(
            service.rotateSecret(account, 'proj-1', 'conn-1', 'new'),
        ).rejects.toThrow(ParameterError);
    });

    it('refuses to create a live source without integration settings', async () => {
        const { service } = buildService({ connections: [] });
        await expect(
            service.create(account, 'proj-1', {
                name: 'x',
                type: 'bearer_token',
                origin: 'https://api.example.com',
                secret: 's',
                allowedPathPrefixes: ['/'],
                allowedMethods: ['GET'],
                allowedContentTypes: ['application/json'],
            } as never),
        ).rejects.toThrow('A live source needs its integration settings');
    });

    it('refuses to turn a data app connection into a live source', async () => {
        const { service, connectionService } = buildService({
            connections: [
                posthogConnection({ kind: 'data_app', apiSource: null }),
            ],
        });
        await expect(
            connectionService.update(account, 'proj-1', 'conn-1', {
                apiSource: {
                    connector: ApiConnectorType.POSTHOG,
                    projectId: '303731',
                },
            }),
        ).rejects.toThrow(ParameterError);
    });

    it('refuses to drop the connector settings of a live source', async () => {
        const { service, connectionService } = buildService();
        await expect(
            connectionService.update(account, 'proj-1', 'conn-1', {
                apiSource: null,
            }),
        ).rejects.toThrow(ParameterError);
    });
});

describe('LiveSourceService live source rate limits', () => {
    const settings = {
        buckets: { hour: 100, day: 500 },
        callsPerSecond: null,
        concurrentCalls: 1,
    };

    it('saves the admin limits and starts counting a new daily one afresh', async () => {
        const { service, externalConnectionModel, liveSourceModel, analytics } =
            buildService();

        await service.updateLiveSourceRateLimits(
            account,
            'proj-1',
            'conn-1',
            settings,
        );

        expect(
            liveSourceModel.deleteApiSourceRateBucket,
        ).toHaveBeenCalledExactlyOnceWith('conn-1', 'day');
        expect(
            liveSourceModel.setLiveSourceRateLimits,
        ).toHaveBeenCalledExactlyOnceWith('conn-1', settings);
        expect(analytics.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'live_source.rate_limits_updated',
                properties: expect.objectContaining(settings),
            }),
        );
    });

    it('keeps counting a daily limit that only changes', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                connections: [posthogConnection({ adminRateLimits: settings })],
            });

        await service.updateLiveSourceRateLimits(account, 'proj-1', 'conn-1', {
            ...settings,
            buckets: { day: 400 },
        });

        expect(
            liveSourceModel.deleteApiSourceRateBucket,
        ).not.toHaveBeenCalled();
    });

    it('goes back to the integration limits when nothing is set', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                connections: [posthogConnection({ adminRateLimits: settings })],
            });

        await service.updateLiveSourceRateLimits(account, 'proj-1', 'conn-1', {
            buckets: {},
            callsPerSecond: null,
            concurrentCalls: null,
        });

        expect(
            liveSourceModel.setLiveSourceRateLimits,
        ).toHaveBeenCalledExactlyOnceWith('conn-1', null);
    });

    it('rejects a limit above the integration own', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService();

        await expect(
            service.updateLiveSourceRateLimits(account, 'proj-1', 'conn-1', {
                ...settings,
                concurrentCalls: 4,
            }),
        ).rejects.toThrow(ParameterError);
        expect(liveSourceModel.setLiveSourceRateLimits).not.toHaveBeenCalled();
    });

    it('only lets people who manage the source change its limits', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                canManage: false,
            });

        await expect(
            service.updateLiveSourceRateLimits(
                account,
                'proj-1',
                'conn-1',
                settings,
            ),
        ).rejects.toThrow(ForbiddenError);
        expect(liveSourceModel.setLiveSourceRateLimits).not.toHaveBeenCalled();
    });

    it('charges queries against the admin limits', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                connections: [posthogConnection({ adminRateLimits: settings })],
            });

        const source = await service.getLiveSource(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );
        await runLiveRequest(source, { query: 'SELECT 1 AS a', limit: 10 });

        const [[, buckets]] =
            liveSourceModel.chargeApiSourceRateBuckets.mock.calls;
        expect(buckets).toEqual([
            expect.objectContaining({ id: 'minute', capacity: 240 }),
            expect.objectContaining({ id: 'hour', capacity: 100 }),
            expect.objectContaining({ id: 'day', capacity: 500 }),
        ]);
        expect(liveSourceModel.tryTakeApiSourceRateSlot).toHaveBeenCalledWith(
            'conn-1',
            1,
            expect.any(String),
            expect.any(Number),
        );
    });

    it('shows managers the admin limits beside the integration own', async () => {
        const { service } = buildService({
            connections: [posthogConnection({ adminRateLimits: settings })],
        });

        const usage = await service.getApiSourceRateLimitUsage(
            account,
            'proj-1',
            'conn-1',
        );

        expect(usage).toMatchObject({
            adminRateLimits: settings,
            defaultConcurrentCalls: 3,
            defaultCallsPerSecond: null,
            buckets: [
                { id: 'minute', capacity: 240, defaultCapacity: 240 },
                { id: 'hour', capacity: 100, defaultCapacity: 2_400 },
                { id: 'day', capacity: 500, defaultCapacity: null },
            ],
        });
    });

    it('refuses rate limit usage to those who do not manage the source', async () => {
        const { service } = buildService({
            canManage: false,
            connections: [posthogConnection({ adminRateLimits: settings })],
        });

        await expect(
            service.getApiSourceRateLimitUsage(account, 'proj-1', 'conn-1'),
        ).rejects.toThrow(ForbiddenError);
    });
});

describe('LiveSourceService live source cache', () => {
    it('shares results across the source with its integration window by default', async () => {
        const { service } = buildService();
        const source = await service.getLiveSourceForExplore(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );
        expect(source.cache).toEqual({
            scope: { kind: 'source' },
            ttlSeconds: 3_600,
            purgedAt: null,
        });
    });

    it('uses the admin window and purge time when set', async () => {
        const purgedAt = new Date('2026-11-17T12:00:00Z');
        const { service } = buildService({
            connections: [
                posthogConnection({
                    cacheTtlSeconds: 900,
                    cachePurgedAt: purgedAt,
                }),
            ],
        });
        const source = await service.getLiveSourceForExplore(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );
        expect(source.cache).toMatchObject({ ttlSeconds: 900, purgedAt });
    });

    it.each([0, 900, 86_400, null])(
        'saves a window of %s',
        async (ttlSeconds) => {
            const { service, externalConnectionModel, liveSourceModel } =
                buildService();
            await service.updateLiveSourceCache(account, 'proj-1', 'conn-1', {
                ttlSeconds,
            });
            expect(
                liveSourceModel.setLiveSourceCacheTtl,
            ).toHaveBeenCalledExactlyOnceWith('conn-1', ttlSeconds);
        },
    );

    it.each([-1, 1.5, 86_401])('rejects a window of %s', async (ttlSeconds) => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService();
        await expect(
            service.updateLiveSourceCache(account, 'proj-1', 'conn-1', {
                ttlSeconds,
            }),
        ).rejects.toThrow(ParameterError);
        expect(liveSourceModel.setLiveSourceCacheTtl).not.toHaveBeenCalled();
    });

    it('purges the source cache from now', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService();
        const before = Date.now();
        await service.purgeLiveSourceCache(account, 'proj-1', 'conn-1');
        const [[uuid, at]] = liveSourceModel.purgeLiveSourceCache.mock.calls;
        expect(uuid).toBe('conn-1');
        expect(at.getTime()).toBeGreaterThanOrEqual(before);
    });

    it('only lets people who manage the source change its cache', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                canManage: false,
            });
        await expect(
            service.purgeLiveSourceCache(account, 'proj-1', 'conn-1'),
        ).rejects.toThrow();
        await expect(
            service.updateLiveSourceCache(account, 'proj-1', 'conn-1', {
                ttlSeconds: 60,
            }),
        ).rejects.toThrow();
        expect(liveSourceModel.purgeLiveSourceCache).not.toHaveBeenCalled();
        expect(liveSourceModel.setLiveSourceCacheTtl).not.toHaveBeenCalled();
    });

    it('refuses connections that are not live sources', async () => {
        const { service } = buildService({
            connections: [
                posthogConnection({ kind: 'data_app', apiSource: null }),
            ],
        });
        await expect(
            service.purgeLiveSourceCache(account, 'proj-1', 'conn-1'),
        ).rejects.toThrow('is not a live source');
    });
});

describe('LiveSourceService live source explores', () => {
    const PROPERTY_DEFINITIONS = '/api/projects/303731/property_definitions/';
    const postHogSource: CreateExternalConnection = {
        name: 'Product analytics',
        type: 'bearer_token',
        origin: 'https://eu.posthog.com',
        secret: 'phx_secret',
        allowedPathPrefixes: ['/api/projects/303731/query/'],
        allowedMethods: ['POST'],
        allowedContentTypes: ['application/json'],
        apiSource: { connector: ApiConnectorType.POSTHOG, projectId: '303731' },
    };

    const respondToScan = (scan: 'ok' | 'fail') => {
        mockSecureFetch.mockImplementation(async (url) => {
            if (!String(url).includes(PROPERTY_DEFINITIONS)) {
                throw new Error(`unexpected call to ${url}`);
            }
            if (scan === 'fail') {
                throw new SecureFetchError('timeout', 'timed out');
            }
            return {
                status: 200,
                contentType: 'application/json',
                headers: {},
                bodyText: JSON.stringify({
                    results: [{ name: 'plan', property_type: 'String' }],
                }),
            };
        });
    };

    const savedFieldIds = (
        projectModel: ReturnType<typeof buildService>['projectModel'],
    ) => {
        // The last build
        const [projectUuid, connectionUuid, explores] =
            projectModel.replaceApiSourceExplores.mock.calls.at(-1) ?? [];
        expect({ projectUuid, connectionUuid }).toEqual({
            projectUuid: 'proj-1',
            connectionUuid: 'conn-1',
        });
        return Object.keys(explores[0].apiSource.fields);
    };

    it('puts the properties it found in use when a source is created', async () => {
        respondToScan('ok');
        const { service, connectionService, projectModel } = buildService();
        await connectionService.create(account, 'proj-1', postHogSource);

        const fieldIds = savedFieldIds(projectModel);
        expect(fieldIds).toContain('product_analytics_events_event');
        expect(fieldIds).toContain('product_analytics_events_properties_plan');
        expect(mockSecureFetch.mock.calls.map(([url]) => url)).toEqual([
            `https://eu.posthog.com${PROPERTY_DEFINITIONS}?type=event&limit=500`,
            `https://eu.posthog.com${PROPERTY_DEFINITIONS}?type=person&limit=500`,
        ]);
        const { fields } = await service.getLiveSourceFields(
            account,
            'proj-1',
            'conn-1',
        );
        expect(
            fields.find((field) => field.name === 'properties_plan'),
        ).toMatchObject({ inUse: true, isBuiltIn: false });
    });

    it('keeps every property it found in use on a source built before fields could be curated', async () => {
        respondToScan('ok');
        const { service, projectModel } = buildService({ hasExplores: true });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

        expect(savedFieldIds(projectModel)).toContain(
            'posthog_conn1_events_properties_plan',
        );
    });

    it('stores no models and builds no explore when a new source cannot be scanned', async () => {
        respondToScan('fail');
        const { connectionService, projectModel, changeSets } = buildService();
        await connectionService.create(account, 'proj-1', postHogSource);

        // Its first Refresh that reads the integration stores them
        expect(changeSets).toEqual([]);
        expect(
            projectModel.replaceApiSourceExplores.mock.calls.at(-1)?.[2],
        ).toEqual([]);
    });

    it('keeps the current explores, and the edit, when a source that was never scanned cannot be scanned', async () => {
        respondToScan('fail');
        const { service, connectionService, projectModel } = buildService();
        await expect(
            connectionService.update(account, 'proj-1', 'conn-1', {
                name: 'Renamed',
            }),
        ).resolves.toMatchObject({ externalConnectionUuid: 'conn-1' });
        expect(projectModel.replaceApiSourceExplores).not.toHaveBeenCalled();
    });

    it('shows a rename from the last scan when the integration cannot be scanned', async () => {
        respondToScan('ok');
        const {
            service,
            connectionService,
            projectModel,
            externalConnectionModel,
            liveSourceModel,
        } = buildService();
        await connectionService.create(account, 'proj-1', postHogSource);
        respondToScan('fail');
        externalConnectionModel.update.mockResolvedValue(
            posthogConnection({
                name: 'Renamed',
                liveSourceName: 'product_analytics',
            }),
        );
        projectModel.replaceApiSourceExplores.mockClear();

        await connectionService.update(account, 'proj-1', 'conn-1', {
            name: 'Renamed',
        });

        const [explore] =
            projectModel.replaceApiSourceExplores.mock.calls[0][2];
        expect(explore.name).toBe('product_analytics_events');
        // The source's name labels the folder; the explore keeps its model's
        expect(explore.groupLabel).toContain('Renamed');
    });

    it("doesn't build a changed target from the old target's last scan", async () => {
        respondToScan('ok');
        const {
            service,
            connectionService,
            projectModel,
            externalConnectionModel,
            liveSourceModel,
        } = buildService();
        await connectionService.create(account, 'proj-1', postHogSource);
        respondToScan('fail');
        externalConnectionModel.update.mockResolvedValue(
            posthogConnection({
                apiSource: {
                    connector: ApiConnectorType.POSTHOG,
                    projectId: '999',
                },
            }),
        );
        projectModel.replaceApiSourceExplores.mockClear();

        await connectionService.update(account, 'proj-1', 'conn-1', {
            apiSource: {
                connector: ApiConnectorType.POSTHOG,
                projectId: '999',
            },
        });

        expect(projectModel.replaceApiSourceExplores).not.toHaveBeenCalled();
    });

    it("stops reusing the old target's results when the target changes", async () => {
        respondToScan('ok');
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService();
        const target = {
            connector: ApiConnectorType.POSTHOG,
            projectId: '999',
        } as const;
        externalConnectionModel.update.mockResolvedValue(
            posthogConnection({ apiSource: target }),
        );

        await connectionService.update(account, 'proj-1', 'conn-1', {
            apiSource: target,
        });

        expect(
            liveSourceModel.purgeLiveSourceCache,
        ).toHaveBeenCalledExactlyOnceWith('conn-1', expect.any(Date));
    });

    it("stops reusing the old key's results when the secret changes", async () => {
        respondToScan('ok');
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService();

        await connectionService.update(account, 'proj-1', 'conn-1', {
            secret: 'phx_new',
        });
        await connectionService.rotateSecret(
            account,
            'proj-1',
            'conn-1',
            'phx_newer',
        );

        expect(liveSourceModel.purgeLiveSourceCache).toHaveBeenCalledTimes(2);
    });

    it('moves a key source to another region and project with a new key', async () => {
        const target = {
            connector: ApiConnectorType.POSTHOG,
            projectId: '999',
        } as const;
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService();
        externalConnectionModel.update.mockResolvedValue(
            posthogConnection({
                origin: 'https://us.posthog.com',
                apiSource: target,
            }),
        );

        await connectionService.update(account, 'proj-1', 'conn-1', {
            origin: 'https://us.posthog.com',
            apiSource: target,
            secret: 'phx_us',
        });

        expect(externalConnectionModel.update).toHaveBeenCalledWith(
            'conn-1',
            expect.anything(),
            expect.objectContaining({
                origin: 'https://us.posthog.com',
                secret: 'phx_us',
                apiSource: target,
                allowedPathPrefixes: expect.arrayContaining([
                    '/api/projects/999/query/',
                ]),
            }),
        );
        expect(
            liveSourceModel.purgeLiveSourceCache,
        ).toHaveBeenCalledExactlyOnceWith('conn-1', expect.any(Date));
    });

    it('asks for the key again to move a key source to another region', async () => {
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService();

        await expect(
            connectionService.update(account, 'proj-1', 'conn-1', {
                origin: 'https://us.posthog.com',
            }),
        ).rejects.toThrow('Re-enter the secret to change the origin');
        expect(externalConnectionModel.update).not.toHaveBeenCalled();
        expect(liveSourceModel.purgeLiveSourceCache).not.toHaveBeenCalled();
    });

    it('keeps reusing results after a rename', async () => {
        respondToScan('ok');
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService();
        externalConnectionModel.update.mockResolvedValue(
            posthogConnection({ name: 'Renamed' }),
        );

        await connectionService.update(account, 'proj-1', 'conn-1', {
            name: 'Renamed',
        });

        expect(liveSourceModel.purgeLiveSourceCache).not.toHaveBeenCalled();
    });

    describe('AI hint', () => {
        it('rebuilds from the stored scan, without calling the integration', async () => {
            const {
                service,
                storeStartingModels,
                connectionService,
                projectModel,
                externalConnectionModel,
                liveSourceModel,
            } = buildService();
            liveSourceModel.getLiveSourceFieldState.mockResolvedValue({
                scan: null,
                explores: {},
                fields: {},
                aiHint: 'EU project',
                targetLabel: null,
            });
            await storeStartingModels();
            await connectionService.update(account, 'proj-1', 'conn-1', {
                aiHint: '  EU project  ',
            });

            expect(externalConnectionModel.update).toHaveBeenCalledWith(
                'conn-1',
                expect.anything(),
                expect.objectContaining({ aiHint: 'EU project' }),
            );
            expect(mockSecureFetch).not.toHaveBeenCalled();
            const [explore] =
                projectModel.replaceApiSourceExplores.mock.calls[0][2];
            expect(explore.aiHint).toEqual([
                'PostHog project 303731, EU region',
                'EU project',
                POSTHOG_EVENTS_EXPLORE.aiHint,
            ]);
        });

        it('clears an empty hint and keeps the target', async () => {
            const {
                service,
                connectionService,
                externalConnectionModel,
                liveSourceModel,
            } = buildService();
            await connectionService.update(account, 'proj-1', 'conn-1', {
                aiHint: '  ',
            });
            expect(externalConnectionModel.update).toHaveBeenCalledWith(
                'conn-1',
                expect.anything(),
                expect.objectContaining({ aiHint: null }),
            );
        });

        it('rejects a hint over the limit', async () => {
            const {
                service,
                connectionService,
                externalConnectionModel,
                liveSourceModel,
            } = buildService();
            await expect(
                connectionService.update(account, 'proj-1', 'conn-1', {
                    aiHint: 'x'.repeat(501),
                }),
            ).rejects.toThrow('at most 500');
            expect(externalConnectionModel.update).not.toHaveBeenCalled();
        });
    });

    describe('tags', () => {
        it('stores trimmed, unique tags and puts them on the explores', async () => {
            const {
                service,
                storeStartingModels,
                connectionService,
                projectModel,
                externalConnectionModel,
                liveSourceModel,
            } = buildService();
            liveSourceModel.getLiveSourceFieldState.mockResolvedValue({
                scan: null,
                explores: {},
                fields: {},
                aiHint: null,
                targetLabel: null,
                tags: ['marketing', 'web'],
            });
            await storeStartingModels();
            await connectionService.update(account, 'proj-1', 'conn-1', {
                tags: [' marketing ', 'web', 'marketing', '  '],
            });

            expect(externalConnectionModel.update).toHaveBeenCalledWith(
                'conn-1',
                expect.anything(),
                expect.objectContaining({ tags: ['marketing', 'web'] }),
            );
            expect(mockSecureFetch).not.toHaveBeenCalled();
            const [explore] =
                projectModel.replaceApiSourceExplores.mock.calls[0][2];
            expect(explore.tags).toEqual(['marketing', 'web']);
        });

        it('refuses tags on a connection that is not a live source', async () => {
            const {
                service,
                connectionService,
                externalConnectionModel,
                liveSourceModel,
            } = buildService({
                connections: [
                    {
                        ...posthogConnection(),
                        kind: 'data_app',
                        apiSource: null,
                    } as ExternalConnection,
                ],
            });
            await expect(
                connectionService.update(account, 'proj-1', 'conn-1', {
                    tags: ['a'],
                }),
            ).rejects.toThrow('Only live sources have tags');
            expect(externalConnectionModel.update).not.toHaveBeenCalled();
        });

        it.each([
            [
                'too many tags',
                Array.from({ length: 21 }, (_, i) => `t${i}`),
                'at most 20 tags',
            ],
            ['a tag that is too long', ['x'.repeat(101)], 'at most 100'],
        ])('rejects %s', async (_case, tags, message) => {
            const { connectionService, externalConnectionModel } =
                buildService();
            await expect(
                connectionService.update(account, 'proj-1', 'conn-1', { tags }),
            ).rejects.toThrow(message);
            expect(externalConnectionModel.update).not.toHaveBeenCalled();
        });

        it('puts the old tags back when the explores fail to rebuild', async () => {
            const {
                service,
                connectionService,
                projectModel,
                externalConnectionModel,
                liveSourceModel,
            } = buildService({
                connections: [
                    posthogConnection({
                        tags: ['finance'],
                        aiHint: 'EU project',
                    }),
                ],
            });
            projectModel.replaceApiSourceExplores.mockRejectedValue(
                new Error('db down'),
            );
            await expect(
                connectionService.update(account, 'proj-1', 'conn-1', {
                    tags: ['marketing'],
                }),
            ).rejects.toThrow('db down');

            expect(externalConnectionModel.update).toHaveBeenLastCalledWith(
                'conn-1',
                expect.anything(),
                { tags: ['finance'], aiHint: 'EU project' },
            );
        });

        it('refuses new tags saved with other settings', async () => {
            const {
                service,
                connectionService,
                externalConnectionModel,
                liveSourceModel,
            } = buildService({
                connections: [posthogConnection({ tags: ['finance'] })],
            });
            await expect(
                connectionService.update(account, 'proj-1', 'conn-1', {
                    name: 'Renamed',
                    tags: ['marketing'],
                }),
            ).rejects.toThrow('Save tags on their own');
            expect(externalConnectionModel.update).not.toHaveBeenCalled();
        });

        it('only logs a failed rebuild when the tags stay the same', async () => {
            const {
                service,
                connectionService,
                projectModel,
                externalConnectionModel,
                liveSourceModel,
            } = buildService({
                connections: [posthogConnection({ tags: ['finance'] })],
            });
            projectModel.replaceApiSourceExplores.mockRejectedValue(
                new Error('db down'),
            );
            await connectionService.update(account, 'proj-1', 'conn-1', {
                tags: ['finance'],
            });

            expect(externalConnectionModel.update).toHaveBeenCalledOnce();
        });
    });

    describe('rebuilding after a code change', () => {
        const neverCurated = parseLiveSourceFieldState({});
        const refs = [
            {
                externalConnectionUuid: 'conn-1',
                projectUuid: 'proj-1',
                connector: ApiConnectorType.POSTHOG,
                state: neverCurated,
            },
        ];
        const currentHashes = Object.values(
            getLiveSourceDefinitionHashes(
                ApiConnectorType.POSTHOG,
                neverCurated,
            ),
        ).map((definitionHash) => ({
            connectionUuid: 'conn-1',
            definitionHash,
        }));
        const setUp = (
            stored: {
                connectionUuid: string;
                definitionHash: string | null;
                object?: string;
            }[],
        ) => {
            const built = buildService();
            built.liveSourceModel.listLiveSourceRefs.mockResolvedValue(refs);
            built.projectModel.listApiSourceExploreHashes.mockResolvedValue(
                stored,
            );
            return built;
        };

        it('rebuilds a source with no hash, without calling the integration', async () => {
            const { service, projectModel } = setUp([
                { connectionUuid: 'conn-1', definitionHash: null },
            ]);
            await expect(
                service.rebuildOutdatedApiSourceExplores(),
            ).resolves.toEqual({ rebuilt: 1, failed: 0 });
            expect(projectModel.replaceApiSourceExplores).toHaveBeenCalledTimes(
                1,
            );
            expect(mockSecureFetch).not.toHaveBeenCalled();
        });

        it('leaves a source whose hash matches', async () => {
            const { service, projectModel } = setUp(currentHashes);
            await expect(
                service.rebuildOutdatedApiSourceExplores(),
            ).resolves.toEqual({ rebuilt: 0, failed: 0 });
            expect(
                projectModel.replaceApiSourceExplores,
            ).not.toHaveBeenCalled();
        });

        it('leaves a source whose other built explores carry no hash', async () => {
            const { service, projectModel } = setUp([
                ...currentHashes,
                {
                    connectionUuid: 'conn-1',
                    definitionHash: null,
                    object: 'Deals',
                },
            ]);
            await expect(
                service.rebuildOutdatedApiSourceExplores(),
            ).resolves.toEqual({ rebuilt: 0, failed: 0 });
            expect(
                projectModel.replaceApiSourceExplores,
            ).not.toHaveBeenCalled();
        });

        it('leaves a source whose only missing explore is switched off', async () => {
            const hashes = getLiveSourceDefinitionHashes(
                ApiConnectorType.SENTRY,
                neverCurated,
            );
            const {
                service,
                projectModel,
                externalConnectionModel,
                liveSourceModel,
            } = setUp([
                { connectionUuid: 'conn-1', definitionHash: hashes.errors },
            ]);
            liveSourceModel.listLiveSourceRefs.mockResolvedValue([
                {
                    ...refs[0],
                    connector: ApiConnectorType.SENTRY,
                    state: {
                        ...neverCurated,
                        explores: {
                            issues: { inUse: false },
                            sessions: { inUse: false },
                        },
                    },
                },
            ]);
            await expect(
                service.rebuildOutdatedApiSourceExplores(),
            ).resolves.toEqual({ rebuilt: 0, failed: 0 });
            expect(
                projectModel.replaceApiSourceExplores,
            ).not.toHaveBeenCalled();
        });

        it('leaves a source that was never built', async () => {
            const { service, projectModel } = setUp([]);
            await service.rebuildOutdatedApiSourceExplores();
            expect(
                projectModel.replaceApiSourceExplores,
            ).not.toHaveBeenCalled();
        });

        it('keeps a source whose rebuild would lose a field, and carries on', async () => {
            const { service, projectModel } = setUp([
                { connectionUuid: 'conn-1', definitionHash: 'old' },
            ]);
            projectModel.getApiSourceFieldIds.mockResolvedValue([
                'posthog_conn1_events_property_gone',
            ]);
            await expect(
                service.rebuildOutdatedApiSourceExplores(),
            ).resolves.toEqual({ rebuilt: 0, failed: 1 });
            expect(
                projectModel.replaceApiSourceExplores,
            ).not.toHaveBeenCalled();
        });

        it('counts a failed save for that source only', async () => {
            const { service, projectModel } = setUp([
                { connectionUuid: 'conn-1', definitionHash: 'old' },
            ]);
            projectModel.replaceApiSourceExplores.mockRejectedValueOnce(
                new Error('clash'),
            );
            await expect(
                service.rebuildOutdatedApiSourceExplores(),
            ).resolves.toEqual({ rebuilt: 0, failed: 1 });
        });
    });

    describe('field curation', () => {
        const lastSavedFields = (
            projectModel: ReturnType<typeof buildService>['projectModel'],
        ) => {
            const explores =
                projectModel.replaceApiSourceExplores.mock.calls.at(-1)?.[2];
            return explores?.[0].apiSource.fields ?? {};
        };

        /** Stores the model's YAML generated from the source's settings, as resetting it does */
        const resetModel = (service: LiveSourceService, model = 'events') =>
            service.resetLiveSourceModelFile(
                account,
                'proj-1',
                'conn-1',
                model,
            );

        const createScanned = async (options = {}) => {
            respondToScan('ok');
            const built = buildService(options);
            await built.connectionService.create(
                account,
                'proj-1',
                postHogSource,
            );
            return built;
        };

        describe('Refresh diff', () => {
            /** The event properties PostHog reports on the next Refresh; person properties stay as created. */
            const respondWithProperties = (
                properties: { name: string; property_type: string }[],
            ) => {
                mockSecureFetch.mockImplementation(async (url) => ({
                    status: 200,
                    contentType: 'application/json',
                    headers: {},
                    bodyText: JSON.stringify({
                        results: String(url).includes('type=event')
                            ? properties
                            : [{ name: 'plan', property_type: 'String' }],
                    }),
                }));
            };
            const refresh = (
                service: ReturnType<typeof buildService>['service'],
            ) => service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

            it('says nothing changed when a Refresh finds the same fields', async () => {
                const { service } = await createScanned();
                respondWithProperties([
                    { name: 'plan', property_type: 'String' },
                ]);

                const summary = await refresh(service);

                expect(summary.changes).toEqual([]);
                await expect(
                    service.getLiveSourceRefreshes(account, 'proj-1', 'conn-1'),
                ).resolves.toEqual([]);
                await expect(
                    service.getLiveSourceModelHistory(
                        account,
                        'proj-1',
                        'conn-1',
                        'events',
                    ),
                    // Only its starting models
                ).resolves.toEqual([
                    expect.objectContaining({
                        source: 'edit',
                        contentBefore: null,
                    }),
                ]);
            });

            it('leads with the column that changed upstream, and leaves the stored model as it is', async () => {
                const { service } = await createScanned();
                respondWithProperties([
                    { name: 'plan', property_type: 'Numeric' },
                ]);

                const { changes } = await refresh(service);

                expect(changes).toHaveLength(1);
                const [change] = changes;
                expect(change).toMatchObject({
                    table: 'events',
                    kind: 'changed',
                    columns: [
                        {
                            key: 'properties_plan',
                            kind: 'changed',
                            details: ['type: string → number'],
                        },
                    ],
                });
                // The model keeps its stored YAML
                expect(change.models).toEqual([]);
                const { models: _models, ...recorded } = change;
                await expect(
                    service.getLiveSourceRefreshes(account, 'proj-1', 'conn-1'),
                ).resolves.toEqual([
                    { refreshUuid: 'refresh-1', changes: [recorded] },
                ]);
                await expect(
                    service.getLiveSourceModelHistory(
                        account,
                        'proj-1',
                        'conn-1',
                        'events',
                    ),
                    // A Refresh changes no model document, so model history leaves it to the Refresh list
                ).resolves.toEqual([
                    expect.objectContaining({
                        source: 'edit',
                        contentBefore: null,
                    }),
                ]);
            });

            it('removes a column charts use and lists those charts under it', async () => {
                const { service, savedChartModel } = await createScanned();
                savedChartModel.getContentOnExplore.mockImplementation(
                    async (_project: string, _explore: string, fieldId) =>
                        fieldId === 'product_analytics_events_properties_plan'
                            ? {
                                  charts: [
                                      {
                                          uuid: 'chart-1',
                                          name: 'Plans',
                                          spaceUuid: 'space-1',
                                      },
                                      {
                                          uuid: 'chart-2',
                                          name: 'Private plans',
                                          spaceUuid: 'private-space',
                                      },
                                  ],
                                  dashboards: [],
                              }
                            : { charts: [], dashboards: [] },
                );
                respondWithProperties([]);

                const { changes, removedFields } = await refresh(service);

                expect(removedFields).toEqual({
                    product_analytics_events: ['properties_plan'],
                });
                expect(changes[0].columns).toEqual([
                    {
                        key: 'properties_plan',
                        label: expect.any(String),
                        kind: 'removed',
                        details: [],
                    },
                ]);
                const [model] = changes[0].models;
                // The stored YAML keeps the field, which no longer finds its column
                expect(model).toMatchObject({
                    saved: true,
                    contentBefore: null,
                    contentAfter: null,
                });
                expect(model.fields).toEqual([
                    {
                        fieldId: 'product_analytics_events_properties_plan',
                        name: 'properties_plan',
                        label: expect.any(String),
                        column: 'properties_plan',
                        kind: 'missing_upstream',
                        usage: {
                            charts: [{ uuid: 'chart-1', name: 'Plans' }],
                            hiddenChartCount: 1,
                            dashboards: [],
                            hiddenDashboardCount: 0,
                        },
                    },
                ]);
            });

            it('keeps saved YAML and lists the field whose column a Refresh no longer finds', async () => {
                const { service } = await createScanned();
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                await service.saveLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                    stringify({
                        ...parse(generated.yaml),
                        label: 'Product events',
                    }),
                );
                respondWithProperties([]);

                const { changes } = await refresh(service);

                expect(changes).toHaveLength(1);
                expect(changes[0].columns).toEqual([
                    expect.objectContaining({
                        key: 'properties_plan',
                        kind: 'removed',
                    }),
                ]);
                expect(changes[0].models).toEqual([
                    expect.objectContaining({
                        saved: true,
                        contentBefore: null,
                        contentAfter: null,
                        fields: [
                            expect.objectContaining({
                                name: 'properties_plan',
                                column: 'properties_plan',
                                kind: 'missing_upstream',
                            }),
                        ],
                    }),
                ]);
                const history = await service.getLiveSourceModelHistory(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                );
                // The edit, then the starting models
                expect(history.map(({ source }) => source)).toEqual([
                    'edit',
                    'edit',
                ]);
            });

            it('still refreshes when the diff of its models fails', async () => {
                const {
                    service,
                    externalConnectionModel,
                    projectModelDocumentModel,
                    projectModel,
                } = await createScanned();
                // The diff's read fails; the starting models' check, and the rebuild's in its transaction, don't
                const read =
                    projectModelDocumentModel.findDocumentsForLiveSource.getMockImplementation();
                let reads = 0;
                projectModelDocumentModel.findDocumentsForLiveSource.mockImplementation(
                    (uuid: string, trx?: unknown) => {
                        reads += trx ? 0 : 1;
                        return trx || reads === 1
                            ? (read?.(uuid, trx) ?? Promise.resolve([]))
                            : Promise.reject(new Error('no YAML'));
                    },
                );
                respondWithProperties([]);
                projectModel.replaceApiSourceExplores.mockClear();

                const summary = await refresh(service);

                expect(summary).toMatchObject({
                    removedFields: {
                        product_analytics_events: ['properties_plan'],
                    },
                    changes: [],
                });
                expect(
                    projectModel.replaceApiSourceExplores,
                ).toHaveBeenCalled();
            });

            it('shows a model history and past Refreshes only to people who manage the source', async () => {
                const { service } = buildService({ canManage: false });
                await expect(
                    service.getLiveSourceRefreshes(account, 'proj-1', 'conn-1'),
                ).rejects.toThrow(ForbiddenError);
                await expect(
                    service.getLiveSourceModelHistory(
                        account,
                        'proj-1',
                        'conn-1',
                        'events',
                    ),
                ).rejects.toThrow(ForbiddenError);
            });

            it('keeps edits and resets in the history, newest first', async () => {
                const { service } = await createScanned();
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                const edited = stringify({
                    ...parse(generated.yaml),
                    label: 'Product events',
                });
                await service.saveLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                    edited,
                );
                await service.resetLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                );

                await expect(
                    service.getLiveSourceModelHistory(
                        account,
                        'proj-1',
                        'conn-1',
                        generated.model,
                    ),
                ).resolves.toEqual([
                    // A reset stores the generated YAML again
                    expect.objectContaining({
                        source: 'reset',
                        contentBefore: edited,
                        contentAfter: generated.yaml,
                    }),
                    expect.objectContaining({
                        source: 'edit',
                        contentBefore: generated.yaml,
                        contentAfter: edited,
                    }),
                    // The starting models
                    expect.objectContaining({
                        source: 'edit',
                        contentBefore: null,
                        contentAfter: generated.yaml,
                    }),
                ]);
            });

            it('records the removal of its models when the source is deleted', async () => {
                const {
                    service,
                    modelDocuments,
                    changeSets,
                    externalConnectionModel,
                } = await createScanned();
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                const edited = stringify({
                    ...parse(generated.yaml),
                    label: 'Product events',
                });
                await service.saveLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                    edited,
                );

                await service.delete(account, 'proj-1', 'conn-1');

                expect(modelDocuments).toEqual([]);
                expect(changeSets.at(-1)).toMatchObject({
                    userUuid: account.user.id,
                    source: { kind: 'edit' },
                    documents: [{ name: generated.exploreName, content: null }],
                    revisions: {
                        [generated.exploreName]: {
                            before: edited,
                            after: null,
                        },
                    },
                });
                expect(externalConnectionModel.softDelete).toHaveBeenCalledWith(
                    'conn-1',
                );
            });
        });

        it('puts a field in use with its edits and rebuilds the explore', async () => {
            const { service, projectModel } = await createScanned();
            const { fields } = await service.updateLiveSourceFields(
                account,
                'proj-1',
                'conn-1',
                [
                    {
                        name: 'properties_plan',
                        inUse: true,
                        label: '  Plan  ',
                        aiHint: 'Billing plan at event time',
                    },
                ],
            );

            expect(
                fields.find((field) => field.name === 'properties_plan'),
            ).toMatchObject({
                inUse: true,
                label: 'Plan',
                aiHint: 'Billing plan at event time',
                lastEdit: { userUuid: expect.any(String) },
            });
            expect(
                lastSavedFields(projectModel)
                    .product_analytics_events_properties_plan,
            ).toBeDefined();
        });

        it('saves field edits and rebuilds the explores in one transaction', async () => {
            const {
                service,
                projectModel,
                externalConnectionModel,
                liveSourceModel,
            } = await createScanned();
            projectModel.replaceApiSourceExplores.mockClear();
            await service.updateLiveSourceFields(account, 'proj-1', 'conn-1', [
                { name: 'properties_plan', inUse: true },
            ]);

            const editTrx =
                liveSourceModel.updateLiveSourceEdits.mock.calls.at(-1)?.[2];
            expect(editTrx).toBeDefined();
            expect(projectModel.replaceApiSourceExplores.mock.calls[0][3]).toBe(
                editTrx,
            );
        });

        it('fails the edit when the rebuild fails, so nothing is saved', async () => {
            const { service, projectModel } = await createScanned();
            projectModel.replaceApiSourceExplores.mockRejectedValueOnce(
                new Error('rebuild failed'),
            );
            await expect(
                service.updateLiveSourceFields(account, 'proj-1', 'conn-1', [
                    { name: 'properties_plan', inUse: true },
                ]),
            ).rejects.toThrow('rebuild failed');
        });

        describe('explores', () => {
            const savedExploreNames = (
                projectModel: ReturnType<typeof buildService>['projectModel'],
            ) =>
                (
                    projectModel.replaceApiSourceExplores.mock.calls.at(
                        -1,
                    )?.[2] ?? []
                ).map(({ name }: { name: string }) => name);

            it('lists each explore as on, with its own chart count', async () => {
                const { service, savedChartModel } = await createScanned();
                savedChartModel.getChartCountForExplores.mockResolvedValue(5);
                const { explores } = await service.getLiveSourceFields(
                    account,
                    'proj-1',
                    'conn-1',
                );
                expect(explores).toEqual([
                    expect.objectContaining({
                        exploreName: 'product_analytics_events',
                        inUse: true,
                        canEditFields: true,
                        usedByChartCount: 5,
                        aiHint: POSTHOG_EVENTS_EXPLORE.aiHint,
                        lastEdit: null,
                    }),
                ]);
            });

            it('switches an explore off so it is no longer built, and back on with its field choices', async () => {
                const { service, projectModel } = await createScanned();
                await service.updateLiveSourceFields(
                    account,
                    'proj-1',
                    'conn-1',
                    [{ name: 'properties_plan', inUse: true }],
                );
                const off = await service.updateLiveSourceFields(
                    account,
                    'proj-1',
                    'conn-1',
                    [],
                    [
                        {
                            exploreName: 'product_analytics_events',
                            inUse: false,
                        },
                    ],
                );
                // The settings change only the generated YAML, which a reset stores
                await resetModel(service);
                // Every explore off is allowed
                expect(savedExploreNames(projectModel)).toEqual([]);
                expect(off.explores[0]).toMatchObject({
                    inUse: false,
                    lastEdit: { userUuid: expect.any(String) },
                });

                await service.updateLiveSourceFields(
                    account,
                    'proj-1',
                    'conn-1',
                    [],
                    [{ exploreName: 'product_analytics_events', inUse: true }],
                );
                await resetModel(service);
                expect(savedExploreNames(projectModel)).toEqual([
                    'product_analytics_events',
                ]);
                expect(
                    lastSavedFields(projectModel)
                        .product_analytics_events_properties_plan,
                ).toBeDefined();
            });

            it('renames, describes and hints an explore, after the source hint', async () => {
                const { service, projectModel } = await createScanned();
                const { explores } = await service.updateLiveSourceFields(
                    account,
                    'proj-1',
                    'conn-1',
                    [],
                    [
                        {
                            exploreName: 'product_analytics_events',
                            label: ' Product events ',
                            description: 'Every tracked event',
                            aiHint: 'Use for funnels',
                        },
                    ],
                );
                expect(explores[0]).toMatchObject({
                    label: 'Product events',
                    description: 'Every tracked event',
                    aiHint: 'Use for funnels',
                });
                await resetModel(service);
                const [saved] =
                    projectModel.replaceApiSourceExplores.mock.calls.at(
                        -1,
                    )?.[2];
                expect(saved.label).toBe('Product events');
                expect(saved.aiHint.at(-1)).toBe('Use for funnels');

                const cleared = await service.updateLiveSourceFields(
                    account,
                    'proj-1',
                    'conn-1',
                    [],
                    [
                        {
                            exploreName: 'product_analytics_events',
                            label: null,
                            aiHint: null,
                        },
                    ],
                );
                // Clearing the admin's hint brings back the built-in one
                expect(cleared.explores[0]).toMatchObject({
                    label: 'Events',
                    description: 'Every tracked event',
                    aiHint: POSTHOG_EVENTS_EXPLORE.aiHint,
                });
            });

            it('lists the content on an explore or one of its fields', async () => {
                const { service, savedChartModel } = await createScanned();
                savedChartModel.getContentOnExplore.mockResolvedValueOnce({
                    charts: [
                        { uuid: 'c1', name: 'Open', spaceUuid: 'team-space' },
                        {
                            uuid: 'c2',
                            name: 'Private',
                            spaceUuid: 'private-space',
                        },
                    ],
                    dashboards: [
                        { uuid: 'd1', name: 'Board', spaceUuid: 'team-space' },
                    ],
                });
                const usage = await service.getLiveSourceContentUsage(
                    account,
                    'proj-1',
                    'conn-1',
                    'product_analytics_events',
                    'event',
                );
                expect(
                    savedChartModel.getContentOnExplore,
                ).toHaveBeenCalledWith(
                    'proj-1',
                    'product_analytics_events',
                    'product_analytics_events_event',
                );
                // Content in spaces the editor can't open is counted, not named
                expect(usage).toEqual({
                    charts: [{ uuid: 'c1', name: 'Open' }],
                    hiddenChartCount: 1,
                    dashboards: [{ uuid: 'd1', name: 'Board' }],
                    hiddenDashboardCount: 0,
                });
                await expect(
                    service.getLiveSourceContentUsage(
                        account,
                        'proj-1',
                        'conn-1',
                        'orders',
                        null,
                    ),
                ).rejects.toThrow(ParameterError);
            });

            it('refuses an explore the source does not have, or an empty label', async () => {
                const { service } = await createScanned();
                await expect(
                    service.updateLiveSourceFields(
                        account,
                        'proj-1',
                        'conn-1',
                        [],
                        [
                            {
                                exploreName: 'product_analytics_other',
                                inUse: false,
                            },
                        ],
                    ),
                ).rejects.toThrow(ParameterError);
                await expect(
                    service.updateLiveSourceFields(
                        account,
                        'proj-1',
                        'conn-1',
                        [],
                        [
                            {
                                exploreName: 'product_analytics_events',
                                label: ' ',
                            },
                        ],
                    ),
                ).rejects.toThrow('needs a label');
            });

            it('lets only people who manage the source switch explores', async () => {
                const { service } = buildService({ canView: false });
                await expect(
                    service.updateLiveSourceFields(
                        account,
                        'proj-1',
                        'conn-1',
                        [],
                        [
                            {
                                exploreName: 'product_analytics_events',
                                inUse: false,
                            },
                        ],
                    ),
                ).rejects.toThrow(ForbiddenError);
            });
        });

        it('stops using a field so charts and agents no longer see it', async () => {
            const { service, projectModel } = await createScanned();
            await service.updateLiveSourceFields(account, 'proj-1', 'conn-1', [
                { name: 'event', inUse: false },
            ]);
            await resetModel(service);

            expect(Object.keys(lastSavedFields(projectModel))).not.toContain(
                'product_analytics_events_event',
            );
        });

        it('refuses to stop using the date every query filters by', async () => {
            const { service } = await createScanned();
            await expect(
                service.updateLiveSourceFields(account, 'proj-1', 'conn-1', [
                    { name: 'date', inUse: false },
                ]),
            ).rejects.toThrow(ParameterError);
        });

        it('refuses a field the source does not have', async () => {
            const { service } = await createScanned();
            await expect(
                service.updateLiveSourceFields(account, 'proj-1', 'conn-1', [
                    { name: 'property_missing', inUse: true },
                ]),
            ).rejects.toThrow(ParameterError);
        });

        it('refuses a group longer than the text limit', async () => {
            const { service } = await createScanned();
            await expect(
                service.updateLiveSourceFields(account, 'proj-1', 'conn-1', [
                    { name: 'properties_plan', group: 'g'.repeat(2001) },
                ]),
            ).rejects.toThrow('over 2000 characters');
        });

        it('lets only people who manage the source edit its fields', async () => {
            const { service } = buildService({ canView: false });
            await expect(
                service.updateLiveSourceFields(account, 'proj-1', 'conn-1', [
                    { name: 'properties_plan', inUse: true },
                ]),
            ).rejects.toThrow(ForbiddenError);
        });

        it('shows the field list only to people who manage the source', async () => {
            const { service } = buildService({ canManage: false });
            await expect(
                service.getLiveSourceFields(account, 'proj-1', 'conn-1'),
            ).rejects.toThrow(ForbiddenError);
        });

        it('renders the explores in use as model YAML with their edits', async () => {
            const { service } = await createScanned();
            await service.updateLiveSourceFields(account, 'proj-1', 'conn-1', [
                { name: 'properties_plan', inUse: true, label: 'Plan' },
            ]);
            await resetModel(service);
            const files = await service.getLiveSourceModelFiles(
                account,
                'proj-1',
                'conn-1',
            );

            expect(files.map(({ exploreName }) => exploreName)).toEqual([
                'product_analytics_events',
            ]);
            const model = parse(files[0].yaml);
            expect(model).toMatchObject({
                type: 'model',
                name: 'product_analytics_events',
                live_source: 'product_analytics',
            });
            expect(
                model.dimensions.find(
                    ({ name }: { name: string }) => name === 'properties_plan',
                ),
            ).toMatchObject({ label: 'Plan' });
        });

        it('shows the model YAML only to people who manage the source', async () => {
            const { service } = buildService({ canManage: false });
            await expect(
                service.getLiveSourceModelFiles(account, 'proj-1', 'conn-1'),
            ).rejects.toThrow(ForbiddenError);
        });

        it("saves an explore's YAML, keeps it through a Refresh, and resets it", async () => {
            const { service } = await createScanned();
            const [generated] = await service.getLiveSourceModelFiles(
                account,
                'proj-1',
                'conn-1',
            );
            // Its starting model
            expect(generated).toMatchObject({ stored: true, version: 1 });
            const yaml = stringify({
                ...parse(generated.yaml),
                label: 'Product events',
            });

            const saved = await service.saveLiveSourceModelFile(
                account,
                'proj-1',
                'conn-1',
                generated.model,
                yaml,
            );
            expect(saved).toMatchObject({
                yaml,
                stored: true,
                lastEdit: { userUuid: account.user.id },
                missingUpstream: [],
            });
            await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');
            const [afterRefresh] = await service.getLiveSourceModelFiles(
                account,
                'proj-1',
                'conn-1',
            );
            expect(afterRefresh).toMatchObject({ yaml, stored: true });

            await service.resetLiveSourceModelFile(
                account,
                'proj-1',
                'conn-1',
                generated.model,
            );
            const [reset] = await service.getLiveSourceModelFiles(
                account,
                'proj-1',
                'conn-1',
            );
            expect(reset).toMatchObject({
                yaml: generated.yaml,
                stored: true,
            });
        });

        it('rebuilds the explores from saved YAML, with the save, and from the generated YAML on reset', async () => {
            const {
                service,
                projectModel,
                externalConnectionModel,
                changeSets,
            } = await createScanned();
            const [generated] = await service.getLiveSourceModelFiles(
                account,
                'proj-1',
                'conn-1',
            );
            const builtLabel = () =>
                (
                    projectModel.replaceApiSourceExplores.mock.calls.at(
                        -1,
                    )?.[2] as Explore[]
                ).find(({ name }) => name === generated.exploreName)?.label;
            projectModel.replaceApiSourceExplores.mockClear();

            await service.saveLiveSourceModelFile(
                account,
                'proj-1',
                'conn-1',
                generated.model,
                stringify({
                    ...parse(generated.yaml),
                    label: 'Product events',
                }),
            );
            expect(builtLabel()).toBe('Product events');
            // The rebuild runs in the change set's transaction
            expect(projectModel.replaceApiSourceExplores.mock.calls[0][3]).toBe(
                changeSets.at(-1)?.trx,
            );

            await service.resetLiveSourceModelFile(
                account,
                'proj-1',
                'conn-1',
                generated.model,
            );
            expect(builtLabel()).toBe(parse(generated.yaml).label);
        });

        describe('as model documents', () => {
            it('builds an explore from its model document, read in the build lock', async () => {
                const {
                    service,
                    projectModel,
                    modelDocuments,
                    projectModelDocumentModel,
                } = await createScanned({});
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                // The source stored its starting model when it was created
                expect(modelDocuments).toMatchObject([
                    { name: generated.exploreName, version: 1 },
                ]);
                modelDocuments[0].content = stringify({
                    ...parse(generated.yaml),
                    label: 'Product events',
                });

                // Any rebuild reads the documents; an AI hint edit is one
                await service.updateLiveSourceFields(
                    account,
                    'proj-1',
                    'conn-1',
                    [],
                    [
                        {
                            exploreName: generated.exploreName,
                            aiHint: 'Use for funnels',
                        },
                    ],
                );
                const built =
                    projectModel.replaceApiSourceExplores.mock.calls.at(
                        -1,
                    )?.[2] as Explore[];
                expect(
                    built.find(({ name }) => name === generated.exploreName)
                        ?.label,
                ).toBe('Product events');
                const trx =
                    projectModel.replaceApiSourceExplores.mock.calls.at(
                        -1,
                    )?.[3];
                expect(
                    projectModelDocumentModel.findDocumentsForLiveSource.mock.calls.at(
                        -1,
                    ),
                ).toEqual(['conn-1', trx]);
                await expect(
                    service.getLiveSourceModelFiles(
                        account,
                        'proj-1',
                        'conn-1',
                    ),
                ).resolves.toEqual(
                    expect.arrayContaining([
                        expect.objectContaining({
                            model: generated.model,
                            stored: true,
                        }),
                    ]),
                );
            });

            it('applies an explore edit to its saved YAML as an edit, keeping what was saved by hand', async () => {
                const { service, projectModel, modelDocuments, changeSets } =
                    await createScanned({});
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                modelDocuments[0].content = stringify({
                    ...parse(generated.yaml),
                    description: 'Saved by hand',
                });

                await service.updateLiveSourceFields(
                    account,
                    'proj-1',
                    'conn-1',
                    [],
                    [{ exploreName: generated.exploreName, label: 'Tracked' }],
                );

                expect(parse(modelDocuments[0].content)).toMatchObject({
                    label: 'Tracked',
                    description: 'Saved by hand',
                });
                expect(changeSets.at(-1)).toMatchObject({
                    source: { kind: 'edit' },
                    userUuid: account.user.id,
                });
                const built =
                    projectModel.replaceApiSourceExplores.mock.calls.at(
                        -1,
                    )?.[2] as Explore[];
                expect(
                    built.find(({ name }) => name === generated.exploreName)
                        ?.label,
                ).toBe('Tracked');
            });

            it('saves, uploads and resets a model as change sets on its document, rebuilt in their transaction', async () => {
                const {
                    service,
                    projectModel,
                    liveSourceModel,
                    changeSets,
                    changeSetTrx,
                } = await createScanned({});
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                expect(generated.version).toBe(1);
                const labelled = (label: string) =>
                    stringify({ ...parse(generated.yaml), label });
                const builtLabel = () =>
                    (
                        projectModel.replaceApiSourceExplores.mock.calls.at(
                            -1,
                        )?.[2] as Explore[]
                    ).find(({ name }) => name === generated.exploreName)?.label;

                const saved = await service.saveLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                    labelled('Product events'),
                    1,
                );
                expect(saved).toMatchObject({ stored: true, version: 2 });
                expect(builtLabel()).toBe('Product events');
                expect(
                    projectModel.replaceApiSourceExplores.mock.calls.at(
                        -1,
                    )?.[3],
                ).toBe(changeSetTrx);

                await service.upsertLiveSourceModelAsCode(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                    labelled('Uploaded events'),
                );
                expect(builtLabel()).toBe('Uploaded events');

                await service.resetLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                );
                expect(builtLabel()).toBe(parse(generated.yaml).label);

                expect(
                    changeSets.map(
                        ({ source, documents, externalConnectionUuid }) => [
                            source.kind,
                            documents.map(({ content }) => content !== null),
                            externalConnectionUuid,
                        ],
                    ),
                ).toEqual([
                    ['backfill', [true], 'conn-1'],
                    ['edit', [true], 'conn-1'],
                    ['as_code', [true], 'conn-1'],
                    // The generated YAML, so the explore stays
                    ['reset', [true], 'conn-1'],
                ]);
                // Credited to the account that created the source
                expect(changeSets[0].userUuid).toBe(account.user.id);
                // The settings keep no copy and no history of their own
                expect(
                    liveSourceModel.saveLiveSourceStoredModel,
                ).not.toHaveBeenCalled();
                expect(
                    liveSourceModel.recordLiveSourceModelChanges,
                ).not.toHaveBeenCalled();
                await expect(
                    service.getLiveSourceModelHistory(
                        account,
                        'proj-1',
                        'conn-1',
                        generated.model,
                    ),
                ).resolves.toMatchObject([
                    { source: 'reset' },
                    { source: 'as_code' },
                    { source: 'edit' },
                    { source: 'edit' },
                ]);
            });

            it('refuses a save over a version newer than the one read', async () => {
                const { service, changeSets } = await createScanned({});
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                const labelled = (label: string) =>
                    stringify({ ...parse(generated.yaml), label });
                await service.saveLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                    labelled('First'),
                    1,
                );

                await expect(
                    service.saveLiveSourceModelFile(
                        account,
                        'proj-1',
                        'conn-1',
                        generated.model,
                        labelled('Second'),
                        1,
                    ),
                ).rejects.toThrow(ConflictError);
                expect(changeSets).toHaveLength(2);
            });
        });

        describe('a new source', () => {
            it('stores its starting models once, and builds only from documents', async () => {
                const { service, projectModel, modelDocuments, changeSets } =
                    await createScanned();
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                expect(changeSets).toMatchObject([
                    {
                        source: { kind: 'backfill' },
                        userUuid: account.user.id,
                        documents: [
                            {
                                name: generated.exploreName,
                                content: generated.yaml,
                            },
                        ],
                    },
                ]);

                await service.refreshApiSourceExplores(
                    account,
                    'proj-1',
                    'conn-1',
                );
                expect(changeSets).toHaveLength(1);

                // A model with no document shows no explore
                modelDocuments.splice(0, 1, {
                    name: `${generated.exploreName}_gone`,
                    content: generated.yaml,
                    version: 1,
                });
                await service.refreshApiSourceExplores(
                    account,
                    'proj-1',
                    'conn-1',
                );
                expect(changeSets).toHaveLength(1);
                expect(
                    projectModel.replaceApiSourceExplores.mock.calls.at(
                        -1,
                    )?.[2],
                ).toEqual([]);
            });
        });

        it('still lists and saves an explore whose saved YAML no longer parses', async () => {
            const { service, modelDocuments } = await createScanned();
            const [generated] = await service.getLiveSourceModelFiles(
                account,
                'proj-1',
                'conn-1',
            );
            modelDocuments[0].content = 'type: model\nname: [';

            const [broken] = await service.getLiveSourceModelFiles(
                account,
                'proj-1',
                'conn-1',
            );
            expect(broken).toMatchObject({ stored: true, missingUpstream: [] });
            await expect(
                service.saveLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                    generated.yaml,
                    1,
                ),
            ).resolves.toMatchObject({ stored: true });
        });

        it('refuses YAML that renames the explore, and an explore not in use', async () => {
            const { service } = await createScanned();
            const [generated] = await service.getLiveSourceModelFiles(
                account,
                'proj-1',
                'conn-1',
            );
            await expect(
                service.saveLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    generated.model,
                    stringify({ ...parse(generated.yaml), name: 'events' }),
                ),
            ).rejects.toThrow(/it must stay "product_analytics_events"/);
            await expect(
                service.saveLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    'no_such_model',
                    generated.yaml,
                ),
            ).rejects.toThrow(NotFoundError);
        });

        it('saves model YAML only for people who manage the source', async () => {
            const { service } = buildService({ canManage: false });
            await expect(
                service.saveLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    'events',
                    'type: model',
                ),
            ).rejects.toThrow(ForbiddenError);
            await expect(
                service.resetLiveSourceModelFile(
                    account,
                    'proj-1',
                    'conn-1',
                    'events',
                ),
            ).rejects.toThrow(ForbiddenError);
        });

        describe('model YAML as code', () => {
            const upload = (
                service: ReturnType<typeof buildService>['service'],
                yaml: string,
            ) =>
                service.upsertLiveSourceModelAsCode(
                    account,
                    'proj-1',
                    'conn-1',
                    'events',
                    yaml,
                );

            it('changes nothing when the downloaded YAML comes back unedited', async () => {
                const { service } = await createScanned();
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );

                await expect(
                    upload(service, `${generated.yaml}\n`),
                ).resolves.toEqual({
                    action: PromotionAction.NO_CHANGES,
                    warnings: [],
                    // Its starting model
                    version: 1,
                });
                const [after] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                expect(after).toMatchObject({ stored: true, version: 1 });
                await expect(
                    service.getLiveSourceModelHistory(
                        account,
                        'proj-1',
                        'conn-1',
                        'events',
                    ),
                    // Only its starting models
                ).resolves.toEqual([
                    expect.objectContaining({
                        source: 'edit',
                        contentBefore: null,
                    }),
                ]);
            });

            it('stores edited YAML as code and warns about the charts a removed field breaks', async () => {
                const { service, savedChartModel } = await createScanned();
                savedChartModel.getContentOnExplore.mockImplementation(
                    async (_project: string, _explore: string, fieldId) =>
                        fieldId === 'product_analytics_events_properties_plan'
                            ? {
                                  charts: [
                                      {
                                          uuid: 'chart-1',
                                          name: 'Plans',
                                          spaceUuid: 'space-1',
                                      },
                                      {
                                          uuid: 'chart-2',
                                          name: 'Private plans',
                                          spaceUuid: 'private-space',
                                      },
                                  ],
                                  dashboards: [],
                              }
                            : { charts: [], dashboards: [] },
                );
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                const model = parse(generated.yaml);
                const yaml = stringify({
                    ...model,
                    dimensions: model.dimensions.filter(
                        ({ name }: { name: string }) =>
                            name !== 'properties_plan',
                    ),
                });

                await expect(upload(service, yaml)).resolves.toEqual({
                    action: PromotionAction.UPDATE,
                    warnings: [
                        'events.yml: "properties_plan" is removed, and 2 saved charts use it',
                    ],
                    version: 2,
                });
                const [stored] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                expect(stored).toMatchObject({ yaml, stored: true });
                await expect(
                    service.getLiveSourceModelHistory(
                        account,
                        'proj-1',
                        'conn-1',
                        'events',
                    ),
                ).resolves.toEqual([
                    expect.objectContaining({
                        source: 'as_code',
                        contentBefore: generated.yaml,
                        contentAfter: yaml,
                    }),
                    // The starting models
                    expect.objectContaining({
                        source: 'edit',
                        contentBefore: null,
                        contentAfter: generated.yaml,
                    }),
                ]);
                await expect(upload(service, yaml)).resolves.toMatchObject({
                    action: PromotionAction.NO_CHANGES,
                });
            });

            it('checks uploaded YAML against the catalog as a save does', async () => {
                const { service } = await createScanned();
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );

                await expect(
                    upload(
                        service,
                        stringify({ ...parse(generated.yaml), name: 'events' }),
                    ),
                ).rejects.toThrow(/it must stay "product_analytics_events"/);
            });

            it('stores a model on a source not yet connected without building its explores', async () => {
                const { service, projectModel } = buildService({
                    connections: [posthogConnection({ hasSecret: false })],
                });
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                const yaml = stringify({
                    ...parse(generated.yaml),
                    label: 'Product events',
                });

                await expect(upload(service, yaml)).resolves.toMatchObject({
                    action: PromotionAction.UPDATE,
                });
                const [stored] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                expect(stored).toMatchObject({ yaml, stored: true });
                expect(
                    projectModel.replaceApiSourceExplores,
                ).not.toHaveBeenCalled();
            });

            it('stores a model read from a Refresh elsewhere before this source is refreshed', async () => {
                const { service } = buildService({
                    connections: [posthogConnection({ hasSecret: false })],
                });
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                const model = parse(generated.yaml);
                const yaml = stringify({
                    ...model,
                    dimensions: [
                        ...model.dimensions,
                        {
                            name: 'browser',
                            type: 'string',
                            sql: '${TABLE}.browser',
                        },
                    ],
                });

                await expect(upload(service, yaml)).resolves.toMatchObject({
                    action: PromotionAction.UPDATE,
                    warnings: [expect.stringMatching(/first Refresh/)],
                });
                await expect(
                    upload(service, stringify({ ...model, sql_from: 'other' })),
                ).rejects.toThrow(/sql_from must be "events"/);
            });

            it('builds a model stored while the source was not connected once it connects', async () => {
                const {
                    service,
                    connectionService,
                    externalConnectionModel,
                    projectModel,
                } = buildService({
                    connections: [posthogConnection({ hasSecret: false })],
                });
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                await upload(
                    service,
                    stringify({
                        ...parse(generated.yaml),
                        label: 'Product events',
                    }),
                );
                expect(
                    projectModel.replaceApiSourceExplores,
                ).not.toHaveBeenCalled();
                respondToScan('ok');
                externalConnectionModel.update.mockResolvedValue(
                    posthogConnection(),
                );

                await connectionService.update(account, 'proj-1', 'conn-1', {
                    secret: 'phx_token',
                });

                const { calls } = projectModel.replaceApiSourceExplores.mock;
                const explores = calls[calls.length - 1][2];
                expect(
                    explores.find(
                        ({ name }: { name: string }) =>
                            name === 'product_analytics_events',
                    ),
                ).toMatchObject({ label: 'Product events' });
            });

            describe('a model before the first Refresh finds its table', () => {
                const personsYaml = (overrides: object = {}) =>
                    stringify({
                        type: 'model',
                        name: 'product_analytics_persons',
                        live_source: 'product_analytics',
                        sql_from: 'persons',
                        dimensions: [
                            { name: 'id', type: 'string', sql: '${TABLE}.id' },
                        ],
                        ...overrides,
                    });
                const uploadPersons = (
                    service: ReturnType<typeof buildService>['service'],
                    yaml: string,
                ) =>
                    service.upsertLiveSourceModelAsCode(
                        account,
                        'proj-1',
                        'conn-1',
                        'persons',
                        yaml,
                    );

                it('stores it switched on, with a warning, so a restored project keeps it', async () => {
                    const {
                        service,
                        liveSourceModel,
                        projectModel,
                        projectModelDocumentModel,
                    } = buildService({
                        connections: [posthogConnection({ hasSecret: false })],
                    });
                    const yaml = personsYaml();

                    await expect(uploadPersons(service, yaml)).resolves.toEqual(
                        {
                            action: PromotionAction.UPDATE,
                            version: 1,
                            warnings: [
                                `persons.yml: saved before the live source's first Refresh; it's built from table "persons" once a Refresh finds it, and checked in full the next time it's uploaded`,
                            ],
                        },
                    );
                    await expect(
                        projectModelDocumentModel.findLiveDocument(
                            'conn-1',
                            'product_analytics_persons',
                        ),
                    ).resolves.toMatchObject({ content: yaml });
                    await expect(
                        liveSourceModel.getLiveSourceFieldState('conn-1'),
                    ).resolves.toMatchObject({
                        explores: { persons: { inUse: true } },
                    });
                    await expect(
                        service.getLiveSourceModelHistory(
                            account,
                            'proj-1',
                            'conn-1',
                            'persons',
                        ),
                    ).resolves.toEqual([
                        expect.objectContaining({
                            source: 'as_code',
                            contentBefore: null,
                            contentAfter: yaml,
                        }),
                    ]);
                    expect(
                        projectModel.replaceApiSourceExplores,
                    ).not.toHaveBeenCalled();
                    await expect(
                        uploadPersons(service, `${yaml}\n`),
                    ).resolves.toEqual({
                        action: PromotionAction.NO_CHANGES,
                        warnings: [],
                        version: 1,
                    });
                });

                it('refuses what it can check without the table', async () => {
                    const { service } = buildService({
                        connections: [posthogConnection({ hasSecret: false })],
                    });

                    await expect(
                        uploadPersons(
                            service,
                            personsYaml({
                                name: 'persons',
                                live_source: 'other',
                            }),
                        ),
                    ).rejects.toThrow(
                        /it must stay "product_analytics_persons".*live_source must be "product_analytics"/,
                    );
                });

                it('refuses it once a Refresh ran and found no such table', async () => {
                    const { service } = await createScanned();

                    await expect(
                        uploadPersons(service, personsYaml()),
                    ).rejects.toThrow(
                        /catalog has no table for "persons"; Refresh it/,
                    );
                });
            });

            it('checks YAML stored before the first Refresh when it is uploaded again', async () => {
                const { service, liveSourceModel } = await createScanned();
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                const yaml = stringify({
                    ...parse(generated.yaml),
                    sql_from: 'not_events',
                });
                await liveSourceModel.saveLiveSourceStoredModel(
                    'conn-1',
                    'events',
                    { yaml, lastEdit: null },
                );

                await expect(upload(service, yaml)).rejects.toThrow(
                    /sql_from must be/,
                );
            });

            it('switches on an explore that was off when its model is uploaded', async () => {
                const {
                    service,
                    liveSourceModel,
                    projectModel,
                    modelDocuments,
                } = await createScanned();
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                await liveSourceModel.updateLiveSourceEdits(
                    'conn-1',
                    (current: LiveSourceFieldState) => ({
                        scan: current.scan,
                        fields: current.fields,
                        explores: { events: { inUse: false } },
                    }),
                );
                projectModel.replaceApiSourceExplores.mockClear();
                const before = modelDocuments.map((document) => ({
                    ...document,
                }));

                await expect(upload(service, generated.yaml)).resolves.toEqual({
                    action: PromotionAction.UPDATE,
                    version: 1,
                    warnings: [],
                });
                await expect(
                    liveSourceModel.getLiveSourceFieldState('conn-1'),
                ).resolves.toMatchObject({
                    explores: { events: { inUse: true } },
                });
                expect(modelDocuments).toEqual(before);
                expect(
                    projectModel.replaceApiSourceExplores,
                ).toHaveBeenCalledTimes(1);
            });

            it('stores the YAML of an explore switched on by an upload when it has no document, so it builds', async () => {
                const {
                    service,
                    liveSourceModel,
                    projectModel,
                    modelDocuments,
                } = await createScanned();
                const [generated] = await service.getLiveSourceModelFiles(
                    account,
                    'proj-1',
                    'conn-1',
                );
                await liveSourceModel.updateLiveSourceEdits(
                    'conn-1',
                    (current: LiveSourceFieldState) => ({
                        scan: current.scan,
                        fields: current.fields,
                        explores: { events: { inUse: false } },
                    }),
                );
                modelDocuments.splice(0, modelDocuments.length);
                projectModel.replaceApiSourceExplores.mockClear();

                await expect(upload(service, generated.yaml)).resolves.toEqual({
                    action: PromotionAction.UPDATE,
                    version: 1,
                    warnings: [],
                });
                await expect(
                    liveSourceModel.getLiveSourceFieldState('conn-1'),
                ).resolves.toMatchObject({
                    explores: { events: { inUse: true } },
                });
                expect(modelDocuments).toEqual([
                    {
                        name: 'product_analytics_events',
                        content: generated.yaml,
                        version: 1,
                    },
                ]);
                const explores =
                    projectModel.replaceApiSourceExplores.mock.calls.at(
                        -1,
                    )?.[2];
                expect(
                    explores?.map(({ name }: { name: string }) => name),
                ).toContain('product_analytics_events');
            });

            it('uploads model YAML only for people who manage the source', async () => {
                const { service } = buildService({ canManage: false });
                await expect(upload(service, 'type: model')).rejects.toThrow(
                    ForbiddenError,
                );
            });
        });

        it('lists the first explore under `explores` too, for integrations scanning one explore', async () => {
            const { service } = await createScanned();
            const { fields, explores } = await service.getLiveSourceFields(
                account,
                'proj-1',
                'conn-1',
            );

            expect(explores).toEqual([
                expect.objectContaining({
                    exploreName: 'product_analytics_events',
                    label: expect.any(String),
                    fields,
                }),
            ]);
        });

        it('edits the named explore, and refuses one without fields to edit', async () => {
            const { service } = await createScanned();
            const { fields } = await service.updateLiveSourceFields(
                account,
                'proj-1',
                'conn-1',
                [
                    {
                        name: 'properties_plan',
                        exploreName: 'product_analytics_events',
                        inUse: true,
                    },
                ],
            );
            expect(
                fields.find((field) => field.name === 'properties_plan')?.inUse,
            ).toBe(true);
            await expect(
                service.updateLiveSourceFields(account, 'proj-1', 'conn-1', [
                    {
                        name: 'properties_plan',
                        exploreName: 'product_analytics_persons',
                        inUse: true,
                    },
                ]),
            ).rejects.toThrow(ParameterError);
        });

        it('counts the charts using each field', async () => {
            const { service, savedChartModel } = await createScanned();
            savedChartModel.getChartCountPerField.mockResolvedValue([
                { fieldId: 'product_analytics_events_event', count: 3 },
            ]);
            const { fields, exploreName } = await service.getLiveSourceFields(
                account,
                'proj-1',
                'conn-1',
            );

            expect(exploreName).toBe('product_analytics_events');
            expect(
                fields.find((field) => field.name === 'event')
                    ?.usedByChartCount,
            ).toBe(3);
        });
    });

    const savedExploreName = (
        projectModel: ReturnType<typeof buildService>['projectModel'],
    ) => projectModel.replaceApiSourceExplores.mock.calls[0][2][0].name;

    it('stores the name a new source gets, so later builds reuse it', async () => {
        respondToScan('ok');
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService();
        await connectionService.create(account, 'proj-1', postHogSource);

        const [[projectUuid, uuid, candidates]] =
            liveSourceModel.claimLiveSourceName.mock.calls;
        expect({ projectUuid, uuid, first: candidates[0] }).toEqual({
            projectUuid: 'proj-1',
            uuid: 'conn-1',
            first: 'product_analytics',
        });
    });

    const deletedSource = (
        overrides: Partial<DeletedLiveSource> = {},
    ): DeletedLiveSource => ({
        externalConnectionUuid: 'old-conn',
        name: 'Old PostHog',
        deletedAt: new Date('2026-11-01'),
        origin: 'https://eu.posthog.com',
        apiSource: { connector: ApiConnectorType.POSTHOG, projectId: '303731' },
        sourceName: 'posthog',
        fieldEdits: {},
        exploreEdits: {},
        scan: null,
        legacy: null,
        tags: [],
        aiHint: null,
        targetLabel: null,
        accessRule: null,
        ...overrides,
    });

    it('uses the id-based name when another source claims the same one first', async () => {
        respondToScan('ok');
        const { service, projectModel } = buildService({
            namesHeldAtClaim: ['product_analytics'],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

        expect(savedExploreName(projectModel)).toBe('posthog_conn1_events');
    });

    it("doesn't give an unbuilt source the prefix of a deleted one", async () => {
        respondToScan('ok');
        const { service, projectModel } = buildService({
            connections: [posthogConnection({ name: 'PostHog' })],
            deletedSources: [deletedSource()],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

        expect(savedExploreName(projectModel)).toBe('posthog_conn1_events');
    });

    it('creates a source with the explore prefix the admin typed', async () => {
        respondToScan('ok');
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService();
        await connectionService.create(account, 'proj-1', {
            ...postHogSource,
            explorePrefix: 'web_events',
        });

        expect(liveSourceModel.claimLiveSourceName.mock.calls[0][2]).toEqual([
            'web_events',
        ]);
    });

    it("refuses a deleted source's prefix and suggests a free one", async () => {
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService({
            deletedSources: [deletedSource()],
        });
        await expect(
            connectionService.create(account, 'proj-1', {
                ...postHogSource,
                explorePrefix: 'posthog',
            }),
        ).rejects.toThrow(
            new AlreadyExistsError(
                '"posthog" is already used by another source or explore in this project. Try "posthog_2".',
            ),
        );
        expect(externalConnectionModel.create).not.toHaveBeenCalled();
    });

    it('takes the next free prefix when no form asked the admin for one', async () => {
        respondToScan('ok');
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService({
            connections: [
                posthogConnection({ liveSourceName: 'product_analytics' }),
            ],
        });
        await connectionService.create(account, 'proj-1', postHogSource);

        expect(liveSourceModel.claimLiveSourceName.mock.calls[0][2]).toEqual([
            'product_analytics_2',
        ]);
    });

    it('undoes a create that loses its prefix to one started at the same time', async () => {
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService({
            namesHeldAtClaim: ['web_events'],
        });
        await expect(
            connectionService.create(account, 'proj-1', {
                ...postHogSource,
                explorePrefix: 'web_events',
            }),
        ).rejects.toThrow(AlreadyExistsError);
        expect(externalConnectionModel.softDelete).toHaveBeenCalledWith(
            'conn-1',
        );
    });

    it('refuses a badly formatted prefix', async () => {
        const { service, connectionService } = buildService();
        await expect(
            connectionService.create(account, 'proj-1', {
                ...postHogSource,
                explorePrefix: 'Web Events',
            }),
        ).rejects.toThrow(ParameterError);
    });

    it('reports a taken prefix with the explore names it would give', async () => {
        const { service } = buildService({
            deletedSources: [deletedSource()],
            takenExploreNames: ['posthog_2_events'],
        });

        await expect(
            service.checkExplorePrefix(
                account,
                'proj-1',
                ApiConnectorType.POSTHOG,
                'posthog',
            ),
        ).resolves.toMatchObject({
            error: expect.stringContaining('already used'),
            suggestion: 'posthog_3',
        });
        await expect(
            service.checkExplorePrefix(
                account,
                'proj-1',
                ApiConnectorType.POSTHOG,
                'free_name',
            ),
        ).resolves.toMatchObject({
            error: null,
            suggestion: null,
            exploreNames: expect.arrayContaining(['free_name_events']),
        });
    });

    it('lists deleted sources of the integration, the same target first', async () => {
        const { service } = buildService({
            connections: [
                posthogConnection(),
                posthogConnection({
                    externalConnectionUuid: 'conn-2',
                    liveSourceName: 'active',
                }),
            ],
            deletedSources: [
                deletedSource({
                    externalConnectionUuid: 'other-target',
                    sourceName: 'other',
                    apiSource: {
                        connector: ApiConnectorType.POSTHOG,
                        projectId: '999',
                    },
                }),
                deletedSource(),
                deletedSource({
                    externalConnectionUuid: 'older-copy',
                }),
                deletedSource({
                    externalConnectionUuid: 'held-again',
                    sourceName: 'active',
                }),
                deletedSource({
                    externalConnectionUuid: 'google',
                    sourceName: 'google',
                    apiSource: {
                        connector: ApiConnectorType.SEARCH_CONSOLE,
                        siteUrl: 'https://example.com/',
                    },
                }),
            ],
            chartCount: 12,
        });

        const sources = await service.listReattachableLiveSources(
            account,
            'proj-1',
            'conn-1',
        );

        expect(
            sources.map(
                ({
                    externalConnectionUuid,
                    isSameTarget,
                    usedByChartCount,
                }) => [externalConnectionUuid, isSameTarget, usedByChartCount],
            ),
        ).toEqual([
            ['old-conn', true, 12],
            ['other-target', false, 12],
        ]);
    });

    it('hides a deleted source that was never named and has no charts', async () => {
        const { service } = buildService({
            deletedSources: [deletedSource({ sourceName: null })],
        });

        await expect(
            service.listReattachableLiveSources(account, 'proj-1', 'conn-1'),
        ).resolves.toEqual([]);
    });

    it('shortens a long prefix so a suggestion still fits', async () => {
        const longPrefix = 'a'.repeat(40);
        const { service } = buildService({
            deletedSources: [deletedSource({ sourceName: longPrefix })],
        });

        await expect(
            service.checkExplorePrefix(
                account,
                'proj-1',
                ApiConnectorType.POSTHOG,
                longPrefix,
            ),
        ).resolves.toMatchObject({ suggestion: `${'a'.repeat(38)}_2` });
    });

    it("reattaches a deleted source's prefix and field edits, then rebuilds", async () => {
        respondToScan('ok');
        const fieldEdits = {
            properties_plan: { inUse: true, label: 'Plan', lastEdit: null },
        };
        const {
            service,
            projectModel,
            externalConnectionModel,
            liveSourceModel,
        } = buildService({ deletedSources: [deletedSource({ fieldEdits })] });

        const reattached = await service.reattachLiveSource(
            account,
            'proj-1',
            'conn-1',
            'old-conn',
        );

        expect(reattached.liveSourceName).toBe('posthog');
        expect(liveSourceModel.reattachLiveSourceName).toHaveBeenCalledWith(
            'proj-1',
            'conn-1',
            'posthog',
            fieldEdits,
            {},
        );
        expect(savedExploreName(projectModel)).toBe('posthog_events');
    });

    it("keeps a deleted source's hint and target label when reattaching", async () => {
        respondToScan('ok');
        const {
            service,
            projectModel,
            externalConnectionModel,
            liveSourceModel,
        } = buildService({
            deletedSources: [
                deletedSource({
                    aiHint: 'EU project',
                    targetLabel: 'Default project',
                }),
            ],
        });
        liveSourceModel.restoreLiveSourceDetails.mockImplementation(
            async () => {
                liveSourceModel.getLiveSourceFieldState.mockResolvedValue({
                    scan: null,
                    explores: {},
                    fields: {},
                    aiHint: 'EU project',
                    targetLabel: 'Default project',
                });
            },
        );

        await service.reattachLiveSource(
            account,
            'proj-1',
            'conn-1',
            'old-conn',
        );

        expect(liveSourceModel.restoreLiveSourceDetails).toHaveBeenCalledWith(
            'conn-1',
            expect.objectContaining({
                aiHint: 'EU project',
                targetLabel: 'Default project',
            }),
        );
        const [explore] =
            projectModel.replaceApiSourceExplores.mock.calls[0][2];
        expect(explore.aiHint).toEqual([
            expect.stringContaining('Default project'),
            'EU project',
            POSTHOG_EVENTS_EXPLORE.aiHint,
        ]);
    });

    it('reattaches the id-based prefix of a source from before prefixes were stored', async () => {
        respondToScan('ok');
        const { service, projectModel } = buildService({
            deletedSources: [
                deletedSource({
                    externalConnectionUuid:
                        'd85fea83-0000-0000-0000-000000000000',
                    sourceName: null,
                }),
            ],
        });

        await service.reattachLiveSource(
            account,
            'proj-1',
            'conn-1',
            'd85fea83-0000-0000-0000-000000000000',
        );

        expect(savedExploreName(projectModel)).toBe('posthog_d85fea83_events');
    });

    it('refuses to reattach a source that already has saved charts', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                connections: [posthogConnection({ liveSourceName: 'current' })],
                deletedSources: [deletedSource()],
                chartCount: 1,
            });

        await expect(
            service.reattachLiveSource(account, 'proj-1', 'conn-1', 'old-conn'),
        ).rejects.toThrow(ParameterError);
        expect(liveSourceModel.reattachLiveSourceName).not.toHaveBeenCalled();
    });

    it('brings field edits back when reattaching', async () => {
        respondToScan('ok');
        const { service, connectionService, projectModel } = buildService({
            deletedSources: [
                deletedSource({
                    fieldEdits: {
                        properties_plan: {
                            inUse: true,
                            label: 'Plan',
                            lastEdit: null,
                        },
                    },
                }),
            ],
        });
        await connectionService.create(account, 'proj-1', postHogSource);
        projectModel.replaceApiSourceExplores.mockClear();

        await service.reattachLiveSource(
            account,
            'proj-1',
            'conn-1',
            'old-conn',
        );

        expect(savedFieldIds(projectModel)).toContain(
            'posthog_events_properties_plan',
        );
    });

    it('keeps every field in use when reattaching a source deleted before fields were curated', async () => {
        respondToScan('ok');
        const { service, connectionService, projectModel } = buildService({
            deletedSources: [deletedSource()],
        });
        await connectionService.create(account, 'proj-1', postHogSource);
        projectModel.replaceApiSourceExplores.mockClear();

        await service.reattachLiveSource(
            account,
            'proj-1',
            'conn-1',
            'old-conn',
        );

        expect(savedFieldIds(projectModel)).toContain(
            'posthog_events_properties_plan',
        );
    });

    it("counts the new source's own charts when refusing a reattach", async () => {
        const { service, savedChartModel } = buildService({
            connections: [posthogConnection({ liveSourceName: 'current' })],
            deletedSources: [deletedSource()],
            chartCount: 1,
        });

        await expect(
            service.reattachLiveSource(account, 'proj-1', 'conn-1', 'old-conn'),
        ).rejects.toThrow(ParameterError);
        expect(savedChartModel.getChartCountForExplores).toHaveBeenCalledWith(
            'proj-1',
            expect.arrayContaining(['current_events']),
        );
    });

    it("refuses a reattach when an explore already has the deleted source's name", async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                deletedSources: [deletedSource()],
                takenExploreNames: ['posthog_events'],
            });

        await expect(
            service.reattachLiveSource(account, 'proj-1', 'conn-1', 'old-conn'),
        ).rejects.toThrow(AlreadyExistsError);
        expect(liveSourceModel.reattachLiveSourceName).not.toHaveBeenCalled();
    });

    it('refuses a reattach when another source takes the prefix first', async () => {
        const {
            service,
            externalConnectionModel,
            liveSourceModel,
            projectModel,
        } = buildService({ deletedSources: [deletedSource()] });
        liveSourceModel.reattachLiveSourceName.mockResolvedValue(false);

        await expect(
            service.reattachLiveSource(account, 'proj-1', 'conn-1', 'old-conn'),
        ).rejects.toThrow(AlreadyExistsError);
        expect(projectModel.replaceApiSourceExplores).not.toHaveBeenCalled();
    });

    it.each([['without manage access', { canManage: false }, ForbiddenError]])(
        'refuses reattach routes %s',
        async (_name, options, error) => {
            const { service } = buildService({
                deletedSources: [deletedSource()],
                ...options,
            });

            await expect(
                service.checkExplorePrefix(
                    account,
                    'proj-1',
                    ApiConnectorType.POSTHOG,
                    'free_name',
                ),
            ).rejects.toThrow(error);
            await expect(
                service.listReattachableLiveSources(
                    account,
                    'proj-1',
                    'conn-1',
                ),
            ).rejects.toThrow(error);
            await expect(
                service.reattachLiveSource(
                    account,
                    'proj-1',
                    'conn-1',
                    'old-conn',
                ),
            ).rejects.toThrow(error);
        },
    );

    it('refuses to reattach something that is not a deleted source of the integration', async () => {
        const { service } = buildService({ deletedSources: [] });

        await expect(
            service.reattachLiveSource(account, 'proj-1', 'conn-1', 'unknown'),
        ).rejects.toThrow(NotFoundError);
    });

    it('keeps the stored name of a source', async () => {
        respondToScan('ok');
        const { service, projectModel } = buildService({
            connections: [posthogConnection({ liveSourceName: 'analytics' })],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

        expect(savedExploreName(projectModel)).toBe('analytics_events');
    });

    it('keeps the id-based name of a source built before names were stored', async () => {
        respondToScan('ok');
        const { service, projectModel } = buildService({ hasExplores: true });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

        expect(savedExploreName(projectModel)).toBe('posthog_conn1_events');
    });

    it.each([
        [
            'a stored name',
            {
                connections: [
                    posthogConnection({ liveSourceName: 'analytics' }),
                ],
                takenExploreNames: ['analytics_persons'],
            },
            'analytics_events',
        ],
        [
            'an id-based name',
            {
                hasExplores: true,
                takenExploreNames: ['posthog_conn1_sessions'],
            },
            'posthog_conn1_events',
        ],
    ])(
        'keeps building an existing source with %s when a dbt explore has its planned model name',
        async (_name, options, exploreName) => {
            respondToScan('ok');
            const { service, projectModel } = buildService(options);
            await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

            expect(savedExploreName(projectModel)).toBe(exploreName);
        },
    );

    it('reports a failed scan when an admin refreshes the explores', async () => {
        respondToScan('fail');
        const { service, projectModel } = buildService();
        await expect(
            service.refreshApiSourceExplores(account, 'proj-1', 'conn-1'),
        ).rejects.toThrow(TimeoutError);
        expect(projectModel.replaceApiSourceExplores).not.toHaveBeenCalled();
    });

    it('removes the explores of a deleted source', async () => {
        const { service, connectionService, projectModel } = buildService();
        await connectionService.delete(account, 'proj-1', 'conn-1');
        expect(
            projectModel.deleteApiSourceExplores,
        ).toHaveBeenCalledExactlyOnceWith('proj-1', 'conn-1');
    });

    it('answers explore queries for accounts that cannot view the connection', async () => {
        const { service } = buildService({ canView: false });
        const source = await service.getLiveSourceForExplore(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );
        expect(source.integration.connector).toBe(ApiConnectorType.POSTHOG);
    });

    describe('disconnected live sources', () => {
        const { secret, ...disconnectedSource } = postHogSource;
        const disconnected = {
            ...disconnectedSource,
            apiSource: {
                connector: ApiConnectorType.POSTHOG as const,
                projectId: '303731',
            },
            explorePrefix: 'web_events',
        };

        it('creates one with no credential and no explores', async () => {
            const {
                service,
                externalConnectionModel,
                liveSourceModel,
                projectModel,
            } = buildService();
            externalConnectionModel.create.mockResolvedValue(
                posthogConnection({ hasSecret: false }),
            );

            await service.createDisconnectedLiveSource(
                account,
                'proj-1',
                disconnected,
            );

            const [, , , config] = externalConnectionModel.create.mock.calls[0];
            expect(config).not.toHaveProperty('secret');
            expect(
                liveSourceModel.claimLiveSourceName.mock.calls[0][2],
            ).toEqual(['web_events']);
            expect(mockSecureFetch).not.toHaveBeenCalled();
            expect(
                projectModel.replaceApiSourceExplores,
            ).not.toHaveBeenCalled();
        });

        it('saves a hint and tags on one without building its explores', async () => {
            const { connectionService, externalConnectionModel, projectModel } =
                buildService({
                    connections: [posthogConnection({ hasSecret: false })],
                });
            externalConnectionModel.update.mockResolvedValue(
                posthogConnection({
                    hasSecret: false,
                    aiHint: 'EU project',
                    tags: ['product'],
                }),
            );

            await connectionService.update(account, 'proj-1', 'conn-1', {
                aiHint: 'EU project',
                tags: ['product'],
            });

            expect(externalConnectionModel.update).toHaveBeenCalledWith(
                'conn-1',
                expect.anything(),
                expect.objectContaining({
                    aiHint: 'EU project',
                    tags: ['product'],
                }),
            );
            expect(
                projectModel.replaceApiSourceExplores,
            ).not.toHaveBeenCalled();
        });

        it('saves an access rule on one without building its explores', async () => {
            const { service, liveSourceModel, projectModel } = buildService({
                connections: [posthogConnection({ hasSecret: false })],
                orgAttributeNames: ['team'],
            });

            await service.updateLiveSourceAccess(account, 'proj-1', 'conn-1', {
                required: { team: ['sales'] },
                any: {},
            });

            expect(
                liveSourceModel.setLiveSourceAccessRule,
            ).toHaveBeenCalledWith('conn-1', {
                required: { team: ['sales'] },
                any: {},
            });
            expect(
                projectModel.replaceApiSourceExplores,
            ).not.toHaveBeenCalled();
        });

        it('refuses settings the integration rejects', async () => {
            const { service, externalConnectionModel, liveSourceModel } =
                buildService();

            await expect(
                service.createDisconnectedLiveSource(account, 'proj-1', {
                    ...disconnected,
                    origin: 'https://example.com',
                }),
            ).rejects.toThrow(ParameterError);
            expect(externalConnectionModel.create).not.toHaveBeenCalled();
        });

        it('renames one and keeps it without explores', async () => {
            const {
                service,
                connectionService,
                externalConnectionModel,
                liveSourceModel,
                projectModel,
            } = buildService({
                connections: [posthogConnection({ hasSecret: false })],
            });
            externalConnectionModel.update.mockResolvedValue(
                posthogConnection({ name: 'Renamed', hasSecret: false }),
            );

            await expect(
                connectionService.update(account, 'proj-1', 'conn-1', {
                    name: 'Renamed',
                }),
            ).resolves.toMatchObject({ name: 'Renamed' });
            expect(
                projectModel.replaceApiSourceExplores,
            ).not.toHaveBeenCalled();
        });

        it('builds its explores once its key is added', async () => {
            respondToScan('ok');
            const {
                service,
                connectionService,
                externalConnectionModel,
                liveSourceModel,
                projectModel,
            } = buildService({
                connections: [posthogConnection({ hasSecret: false })],
            });
            externalConnectionModel.update.mockResolvedValue(
                posthogConnection({ hasSecret: true }),
            );

            await connectionService.update(account, 'proj-1', 'conn-1', {
                secret: 'phx_secret',
            });

            expect(projectModel.replaceApiSourceExplores).toHaveBeenCalled();
        });
    });
});

describe('LiveSourceService live source access rule', () => {
    const rule: LiveSourceAccessRule = {
        required: { team: ['sales', 'support'] },
        any: { region: ['emea'] },
    };
    const baseTableOf = (
        projectModel: ReturnType<typeof buildService>['projectModel'],
    ) =>
        projectModel.replaceApiSourceExplores.mock.calls
            .at(-1)?.[2]
            .map(
                (explore: {
                    baseTable: string;
                    tables: Record<string, unknown>;
                }) => explore.tables[explore.baseTable],
            );

    it('stores the rule and copies it onto every explore it rebuilds', async () => {
        const {
            service,
            storeStartingModels,
            externalConnectionModel,
            liveSourceModel,
            projectModel,
        } = buildService({ orgAttributeNames: ['team', 'region'] });
        await storeStartingModels();

        const saved = await service.updateLiveSourceAccess(
            account,
            'proj-1',
            'conn-1',
            {
                required: { team: [' sales ', 'support', 'sales'] },
                any: { region: ['emea'] },
            },
        );

        expect(saved).toMatchObject(rule);
        expect(liveSourceModel.setLiveSourceAccessRule).toHaveBeenCalledWith(
            'conn-1',
            rule,
        );
        const baseTables = baseTableOf(projectModel);
        expect(baseTables.length).toBeGreaterThan(0);
        baseTables.forEach((table: Record<string, unknown>) =>
            expect(table).toMatchObject({
                requiredAttributes: rule.required,
                anyAttributes: rule.any,
            }),
        );
        await expect(
            service.getLiveSourceAccess(account, 'proj-1', 'conn-1'),
        ).resolves.toMatchObject(rule);
    });

    it('puts the previous rule back when the explores fail to rebuild', async () => {
        const previous: LiveSourceAccessRule = {
            required: { team: ['support'] },
            any: {},
        };
        const {
            service,
            externalConnectionModel,
            liveSourceModel,
            projectModel,
        } = buildService({
            orgAttributeNames: ['team', 'region'],
            connections: [posthogConnection({ accessRule: previous })],
        });
        projectModel.replaceApiSourceExplores.mockRejectedValueOnce(
            new Error('explore clash'),
        );

        await expect(
            service.updateLiveSourceAccess(account, 'proj-1', 'conn-1', rule),
        ).rejects.toThrow('explore clash');

        expect(liveSourceModel.setLiveSourceAccessRule.mock.calls).toEqual([
            ['conn-1', rule],
            ['conn-1', previous],
        ]);
        await expect(
            service.getLiveSourceAccess(account, 'proj-1', 'conn-1'),
        ).resolves.toMatchObject(previous);
    });

    it('gives the editor the organization attributes and their own values', async () => {
        const { service } = buildService({
            orgAttributeNames: ['team', 'region'],
            userAttributes: { team: ['sales'] },
        });
        await expect(
            service.getLiveSourceAccess(account, 'proj-1', 'conn-1'),
        ).resolves.toEqual({
            required: {},
            any: {},
            attributeNames: ['region', 'team'],
            yourAttributes: { team: ['sales'] },
        });
    });

    it('clears the rule and its explore conditions when sent empty', async () => {
        const {
            service,
            externalConnectionModel,
            liveSourceModel,
            projectModel,
        } = buildService({
            connections: [posthogConnection({ accessRule: rule })],
        });

        const saved = await service.updateLiveSourceAccess(
            account,
            'proj-1',
            'conn-1',
            { required: {}, any: {} },
        );

        expect(saved).toMatchObject({ required: {}, any: {} });
        expect(liveSourceModel.setLiveSourceAccessRule).toHaveBeenCalledWith(
            'conn-1',
            null,
        );
        baseTableOf(projectModel).forEach((table: Record<string, unknown>) => {
            expect(table.requiredAttributes).toBeUndefined();
            expect(table.anyAttributes).toBeUndefined();
        });
    });

    it.each([
        ['an unknown attribute', { required: { nope: ['x'] }, any: {} }],
        ['an attribute with no values', { required: { team: [' '] }, any: {} }],
    ])('refuses %s', async (_case, body) => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                orgAttributeNames: ['team'],
            });
        await expect(
            service.updateLiveSourceAccess(account, 'proj-1', 'conn-1', body),
        ).rejects.toThrow(ParameterError);
        expect(liveSourceModel.setLiveSourceAccessRule).not.toHaveBeenCalled();
    });

    it('is managed only by those who manage the source', async () => {
        const { service } = buildService({ canView: true, canManage: false });
        await expect(
            service.getLiveSourceAccess(account, 'proj-1', 'conn-1'),
        ).rejects.toThrow(ForbiddenError);
        await expect(
            service.updateLiveSourceAccess(account, 'proj-1', 'conn-1', rule),
        ).rejects.toThrow(ForbiddenError);
    });

    it('keeps the rule when a rescan rebuilds the explores', async () => {
        const { service, projectModel } = buildService({
            connections: [posthogConnection({ accessRule: rule })],
        });

        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

        const baseTables = baseTableOf(projectModel);
        expect(baseTables.length).toBeGreaterThan(0);
        baseTables.forEach((table: Record<string, unknown>) =>
            expect(table).toMatchObject({ requiredAttributes: rule.required }),
        );
    });

    it.each([
        ['matches the rule', { team: ['sales'], region: ['emea'] }, true],
        ['misses a required attribute', { region: ['emea'] }, false],
        ['matches none of the any attributes', { team: ['sales'] }, false],
    ])(
        'lets a user who %s query the source directly: %s',
        async (_case, userAttributes, allowed) => {
            const { service } = buildService({
                connections: [posthogConnection({ accessRule: rule })],
                userAttributes,
            });
            const query = service.getLiveSource(
                account,
                'proj-1',
                'conn-1',
                60_000,
            );
            if (allowed) {
                await expect(query).resolves.toBeDefined();
            } else {
                await expect(query).rejects.toThrow(ForbiddenError);
            }
        },
    );

    it('checks native access with the viewer account and overrides, not the writer attributes', async () => {
        const { service, userAttributesModel } = buildService({
            connections: [posthogConnection({ accessRule: rule })],
            userAttributes: { team: ['writer-tenant'] },
        });
        const viewer = {
            ...buildAccount(),
            user: { ...account.user, id: 'embed-viewer' },
        };
        const createAuditedAbility = vi.mocked(
            (
                service as unknown as {
                    createAuditedAbility: (accessAccount: unknown) => unknown;
                }
            ).createAuditedAbility,
        );

        await expect(
            service.getLiveSource(
                account,
                'proj-1',
                'conn-1',
                60_000,
                { team: ['sales'], region: ['emea'] },
                viewer,
            ),
        ).resolves.toBeDefined();
        expect(createAuditedAbility).toHaveBeenCalledWith(viewer);
        expect(
            userAttributesModel.getAttributeValuesForOrgMember,
        ).not.toHaveBeenCalled();
    });

    it.each([
        ['matches the rule', { team: ['sales'], region: ['emea'] }, true],
        ['misses a required attribute', { region: ['emea'] }, false],
        ['matches none of the any attributes', { team: ['sales'] }, false],
    ])(
        'checks the stored rule on a query of its explores, whatever rule they were built with: a user who %s',
        async (_case, userAttributes, allowed) => {
            const { service } = buildService({
                connections: [posthogConnection({ accessRule: rule })],
                userAttributes,
            });
            const query = service.getLiveSourceForExplore(
                account,
                'proj-1',
                'conn-1',
                60_000,
            );
            if (allowed) {
                await expect(query).resolves.toBeDefined();
            } else {
                await expect(query).rejects.toThrow(ForbiddenError);
            }
        },
    );

    it('checks the rule against the attributes a query runs with, over the member’s own', async () => {
        const { service } = buildService({
            connections: [posthogConnection({ accessRule: rule })],
            userAttributes: {},
        });
        await expect(
            service.getLiveSourceForExplore(
                account,
                'proj-1',
                'conn-1',
                60_000,
                {
                    team: ['sales'],
                    region: ['emea'],
                },
            ),
        ).resolves.toBeDefined();
        await expect(
            service.getLiveSourceForExplore(
                account,
                'proj-1',
                'conn-1',
                60_000,
                {
                    region: ['emea'],
                },
            ),
        ).rejects.toThrow(ForbiddenError);
    });

    it('hides a source the user fails the rule for from their list', async () => {
        const { service } = buildService({
            connections: [posthogConnection({ accessRule: rule })],
            userAttributes: {},
        });
        await expect(
            service.listApiSourceConnections(account, 'proj-1'),
        ).resolves.toEqual([]);
    });
});

describe('LiveSourceService integration feature flags', () => {
    const postHogCreate: CreateExternalConnection = {
        name: 'Product analytics',
        type: 'bearer_token',
        origin: 'https://eu.posthog.com',
        secret: 'phx_secret',
        allowedPathPrefixes: ['/api/projects/303731/query/'],
        allowedMethods: ['POST'],
        allowedContentTypes: ['application/json'],
        apiSource: {
            connector: ApiConnectorType.POSTHOG,
            projectId: '303731',
        },
    };
    const turnedOff = {
        disabledIntegrations: [ApiConnectorType.POSTHOG],
    };

    it('checks the organization-wide flag of the integration', async () => {
        const { service, connectionService, featureFlagModel } = buildService();
        await connectionService.create(account, 'proj-1', postHogCreate);

        expect(featureFlagModel.get).toHaveBeenCalledWith({
            user: { organizationUuid: 'org-1' },
            featureFlagId: 'live-source-posthog',
        });
    });

    it('refuses to add an integration the organization has turned off', async () => {
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService(turnedOff);

        await expect(
            connectionService.create(account, 'proj-1', postHogCreate),
        ).rejects.toThrow(
            new ForbiddenError(
                'The PostHog integration is turned off for this organization',
            ),
        );
        expect(externalConnectionModel.create).not.toHaveBeenCalled();
    });

    it('refuses to query an existing source of a turned-off integration', async () => {
        const { service } = buildService(turnedOff);

        await expect(
            service.getLiveSourceForExplore(
                account,
                'proj-1',
                'conn-1',
                60_000,
            ),
        ).rejects.toThrow(ForbiddenError);
        await expect(
            service.getLiveSource(account, 'proj-1', 'conn-1', 60_000),
        ).rejects.toThrow(ForbiddenError);
    });

    it('refuses to refresh the explores of a turned-off integration', async () => {
        const { service, projectModel } = buildService(turnedOff);

        await expect(
            service.refreshApiSourceExplores(account, 'proj-1', 'conn-1'),
        ).rejects.toThrow(ForbiddenError);
        expect(projectModel.replaceApiSourceExplores).not.toHaveBeenCalled();
    });

    it('refuses to edit, test or reattach a source of a turned-off integration', async () => {
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService({
            ...turnedOff,
            deletedSources: [],
        });

        await expect(
            connectionService.update(account, 'proj-1', 'conn-1', {
                name: 'Renamed',
            }),
        ).rejects.toThrow(ForbiddenError);
        await expect(
            connectionService.testConnection(account, 'proj-1', 'conn-1', {
                path: '/api/projects/303731/query/',
            }),
        ).rejects.toThrow(ForbiddenError);
        await expect(
            connectionService.testConfig(account, 'proj-1', postHogCreate, {
                path: '/api/projects/303731/query/',
            }),
        ).rejects.toThrow(ForbiddenError);
        await expect(
            service.reattachLiveSource(account, 'proj-1', 'conn-1', 'old-conn'),
        ).rejects.toThrow(ForbiddenError);
        expect(externalConnectionModel.update).not.toHaveBeenCalled();
    });

    describe('the setup test of an integration that fixes its own request', () => {
        const sentryCreate: CreateExternalConnection = {
            name: 'Sentry',
            type: 'bearer_token',
            origin: 'https://sentry.io',
            secret: 'token',
            allowedPathPrefixes: ['/api/0/organizations/acme/events/'],
            allowedMethods: ['GET'],
            allowedContentTypes: ['application/json'],
            apiSource: {
                connector: ApiConnectorType.SENTRY,
                organizationSlug: 'acme',
                projectSlugs: ['mobile-ios'],
            },
        };
        const sentryConnection = () =>
            posthogConnection({
                origin: 'https://sentry.io',
                allowedMethods: ['GET'],
                allowedPathPrefixes: ['/api/0/organizations/acme/events/'],
                apiSource: sentryCreate.apiSource,
            });
        // What the organization's project list returns: teams and more
        const upstream = (status: number, body: unknown) =>
            mockSecureFetch.mockResolvedValueOnce({
                status,
                contentType: 'application/json',
                headers: { 'x-sentry-rate-limit-remaining': '39' },
                bodyText: JSON.stringify(body),
            });
        // A request an admin could write to read another project
        const otherProject = {
            path: '/api/0/organizations/acme/events/',
            query: { project: 'backend', field: 'user.email' },
        };

        it('sends the request of the integration, whatever the admin asks for', async () => {
            upstream(200, { data: [{ 'count()': 7 }] });
            const { service, connectionService } = buildService({
                connections: [sentryConnection()],
            });

            await connectionService.testConnection(
                account,
                'proj-1',
                'conn-1',
                otherProject,
            );

            const [url] = mockSecureFetch.mock.calls[0];
            const sent = new URL(url);
            expect(sent.pathname).toBe('/api/0/organizations/acme/events/');
            expect(sent.searchParams.getAll('project')).toEqual(['mobile-ios']);
            expect(sent.searchParams.getAll('field')).toEqual(['count()']);
        });

        it.each([
            [200, { data: [{ 'count()': 7 }], teams: [{ name: 'Payments' }] }],
            [403, { detail: 'No access to project backend of team Payments' }],
        ])(
            'answers a %i with the check alone, for a saved and an unsaved source',
            async (status, body) => {
                const { connectionService } = buildService({
                    connections: [sentryConnection()],
                });

                upstream(status, body);
                const saved = await connectionService.testConnection(
                    account,
                    'proj-1',
                    'conn-1',
                    otherProject,
                );
                upstream(status, body);
                const unsaved = await connectionService.testConfig(
                    account,
                    'proj-1',
                    sentryCreate,
                    otherProject,
                );

                [saved, unsaved].forEach((result) => {
                    expect(result.liveCheck?.ok).toBe(status === 200);
                    expect(result).toEqual({
                        status,
                        contentType: 'application/json',
                        headers: {},
                        body: null,
                        liveCheck: result.liveCheck,
                    });
                    // The whole response as the API sends it
                    expect(JSON.stringify(result)).not.toContain('Payments');
                });
            },
        );

        describe('with edited settings and the saved token', () => {
            // The edits an admin could send to read more with the saved token
            const edits: [string, UpdateExternalConnection, RegExp][] = [
                [
                    'another project',
                    {
                        apiSource: {
                            connector: ApiConnectorType.SENTRY,
                            organizationSlug: 'acme',
                            projectSlugs: ['backend'],
                        },
                    },
                    /Enter the token again/,
                ],
                [
                    'another organization',
                    {
                        apiSource: {
                            connector: ApiConnectorType.SENTRY,
                            organizationSlug: 'other',
                            projectSlugs: ['mobile-ios'],
                        },
                    },
                    /Enter the token again/,
                ],
                [
                    'no integration',
                    {
                        apiSource: null,
                        allowedPathPrefixes: ['/api/0/'],
                    },
                    /cannot remove or change the integration/,
                ],
                [
                    'another integration',
                    {
                        apiSource: {
                            connector: ApiConnectorType.POSTHOG,
                            projectId: '303731',
                        },
                    },
                    /cannot remove or change the integration/,
                ],
            ];

            it.each(edits)(
                'refuses %s before a call',
                async (_, config, message) => {
                    upstream(200, { teams: [{ name: 'Payments' }] });
                    const {
                        connectionService,
                        externalConnectionModel,
                        liveSourceModel,
                    } = buildService({
                        connections: [sentryConnection()],
                    });

                    const test = connectionService.testConnection(
                        account,
                        'proj-1',
                        'conn-1',
                        {
                            path: '/api/0/organizations/acme/projects/',
                            config,
                        },
                    );

                    await expect(test).rejects.toThrow(ParameterError);
                    await expect(test).rejects.toThrow(message);
                    expect(mockSecureFetch).not.toHaveBeenCalled();
                    expect(
                        externalConnectionModel.getDecryptedSecret,
                    ).not.toHaveBeenCalled();
                },
            );

            it('tests the saved settings when the edit changes none of them', async () => {
                upstream(200, { data: [{ 'count()': 7 }] });
                const { service, connectionService } = buildService({
                    connections: [sentryConnection()],
                });

                const result = await connectionService.testConnection(
                    account,
                    'proj-1',
                    'conn-1',
                    {
                        ...otherProject,
                        config: {
                            name: 'Renamed',
                            apiSource: sentryCreate.apiSource,
                        },
                    },
                );

                const [url, init] = mockSecureFetch.mock.calls[0];
                expect(new URL(url).searchParams.getAll('project')).toEqual([
                    'mobile-ios',
                ]);
                expect(init.headers?.Authorization).toBe('Bearer phx_secret');
                expect(result.body).toBeNull();
            });

            it('refuses reusing a stored secret in testConnection on a preview project', async () => {
                const { connectionService, externalConnectionModel } =
                    buildService({
                        connections: [sentryConnection()],
                    });
                externalConnectionModel.findProjectAbilityContext.mockResolvedValue(
                    {
                        organizationUuid: 'org-1',
                        projectType: 'PREVIEW',
                        projectCreatedByUserUuid: 'user-1',
                        upstreamProjectUuid: 'upstream-1',
                    },
                );

                await expect(
                    connectionService.testConnection(
                        account,
                        'proj-1',
                        'conn-1',
                        otherProject,
                    ),
                ).rejects.toThrow(ForbiddenError);
                expect(mockSecureFetch).not.toHaveBeenCalled();
                expect(
                    externalConnectionModel.getDecryptedSecret,
                ).not.toHaveBeenCalled();
            });
        });

        it('tests edited settings with a token that the admin enters again', async () => {
            upstream(200, {
                data: [{ 'count()': 7 }],
                teams: [{ name: 'Payments' }],
            });
            const {
                service,
                connectionService,
                externalConnectionModel,
                liveSourceModel,
            } = buildService({
                connections: [sentryConnection()],
            });

            const result = await connectionService.testConnection(
                account,
                'proj-1',
                'conn-1',
                {
                    ...otherProject,
                    config: {
                        secret: 'new-token',
                        apiSource: {
                            connector: ApiConnectorType.SENTRY,
                            organizationSlug: 'acme',
                            projectSlugs: ['mobile-android'],
                        },
                    },
                },
            );

            const [url, init] = mockSecureFetch.mock.calls[0];
            expect(new URL(url).searchParams.getAll('project')).toEqual([
                'mobile-android',
            ]);
            expect(init.headers?.Authorization).toBe('Bearer new-token');
            expect(
                externalConnectionModel.getDecryptedSecret,
            ).not.toHaveBeenCalled();
            expect(result).toEqual({
                status: 200,
                contentType: 'application/json',
                headers: {},
                body: null,
                liveCheck: result.liveCheck,
            });
        });
    });

    describe('the test of a saved source reads only through its own test request', () => {
        it('sends PostHog its test query, not the one the caller writes, and returns the check alone', async () => {
            mockSecureFetch.mockResolvedValueOnce({
                status: 200,
                contentType: 'application/json',
                headers: {},
                bodyText: JSON.stringify({
                    results: [[12]],
                    persons: [{ email: 'someone@example.test' }],
                }),
            });
            const { connectionService } = buildService();

            const result = await connectionService.testConnection(
                account,
                'proj-1',
                'conn-1',
                {
                    method: 'POST',
                    path: '/api/projects/303731/query/',
                    body: {
                        query: {
                            kind: 'HogQLQuery',
                            query: 'SELECT properties.email FROM persons',
                        },
                    },
                },
            );

            const [url, init] = mockSecureFetch.mock.calls[0];
            expect(new URL(url).pathname).toBe('/api/projects/303731/query/');
            expect(JSON.parse(String(init.body))).toEqual({
                query: { kind: 'HogQLQuery', query: POSTHOG_TEST_QUERY },
            });
            expect(result.body).toBeNull();
            expect(result.headers).toEqual({});
            expect(JSON.stringify(result)).not.toContain(
                'someone@example.test',
            );
        });

        it('refuses another PostHog project with the saved token before a call', async () => {
            const { connectionService, externalConnectionModel } =
                buildService();

            const test = connectionService.testConnection(
                account,
                'proj-1',
                'conn-1',
                {
                    method: 'POST',
                    path: '/api/projects/42/query/',
                    config: {
                        apiSource: {
                            connector: ApiConnectorType.POSTHOG,
                            projectId: '42',
                        },
                    },
                },
            );

            await expect(test).rejects.toThrow(/Enter the token again/);
            expect(mockSecureFetch).not.toHaveBeenCalled();
            expect(
                externalConnectionModel.getDecryptedSecret,
            ).not.toHaveBeenCalled();
        });

        it('refuses a source whose integration has no test, before a call', async () => {
            const { connectionService, externalConnectionModel } = buildService(
                {
                    connections: [
                        posthogConnection({
                            origin: 'https://searchconsole.googleapis.com',
                            allowedMethods: ['POST'],
                            allowedPathPrefixes: ['/webmasters/v3/sites/'],
                            apiSource: {
                                connector: ApiConnectorType.SEARCH_CONSOLE,
                                siteUrl: 'https://example.com/',
                            },
                        }),
                    ],
                },
            );

            const test = connectionService.testConnection(
                account,
                'proj-1',
                'conn-1',
                {
                    method: 'POST',
                    path: '/webmasters/v3/sites/https%3A%2F%2Fother.example%2F/searchAnalytics/query',
                },
            );

            await expect(test).rejects.toThrow(/has no connection test/);
            expect(mockSecureFetch).not.toHaveBeenCalled();
            expect(
                externalConnectionModel.getDecryptedSecret,
            ).not.toHaveBeenCalled();
        });
    });

    it('lists only the integrations the organization has turned on', async () => {
        const { service, featureFlagModel } = buildService({
            disabledIntegrations: [
                ApiConnectorType.HUBSPOT,
                ApiConnectorType.SALESFORCE,
            ],
        });

        const enabled = await service.getEnabledLiveIntegrations(account);

        expect(enabled).toContain(ApiConnectorType.POSTHOG);
        expect(enabled).not.toContain(ApiConnectorType.HUBSPOT);
        expect(enabled).not.toContain(ApiConnectorType.SALESFORCE);
        expect(
            featureFlagModel.getDisabledLiveIntegrations,
        ).toHaveBeenCalledWith(account.organization.organizationUuid);
    });

    it('lists integrations to any organization member', async () => {
        const { service } = buildService({ canView: false, canManage: false });

        await expect(
            service.getEnabledLiveIntegrations(account),
        ).resolves.toEqual(Object.values(ApiConnectorType));
    });

    it('never gates an integration that declares no feature flag', async () => {
        const { service, connectionService, featureFlagModel } = buildService({
            connections: [
                posthogConnection({
                    apiSource: {
                        connector: ApiConnectorType.STATSIG,
                    } as ExternalConnection['apiSource'],
                }),
            ],
            disabledIntegrations: [ApiConnectorType.STATSIG],
        });

        await expect(
            connectionService.list(account, 'proj-1'),
        ).resolves.toHaveLength(1);
        expect(featureFlagModel.get).not.toHaveBeenCalledWith(
            expect.objectContaining({
                featureFlagId: expect.stringContaining('statsig'),
            }),
        );
    });

    it('leaves sources of a turned-off integration out of every list', async () => {
        const hubSpot = posthogConnection({
            externalConnectionUuid: 'conn-2',
            apiSource: {
                connector: ApiConnectorType.HUBSPOT,
            } as ExternalConnection['apiSource'],
        });
        const { service, connectionService } = buildService({
            connections: [posthogConnection(), hubSpot],
            disabledIntegrations: [ApiConnectorType.POSTHOG],
        });

        const listed = await connectionService.list(account, 'proj-1');
        const queryable = await service.listApiSourceConnections(
            account,
            'proj-1',
        );

        expect(listed.map((c) => c.externalConnectionUuid)).toEqual(['conn-2']);
        expect(queryable.map((c) => c.externalConnectionUuid)).toEqual([
            'conn-2',
        ]);
    });

    it('offers no deleted sources to reattach for a turned-off integration', async () => {
        const { service, externalConnectionModel, liveSourceModel } =
            buildService({
                ...turnedOff,
                deletedSources: [
                    {
                        externalConnectionUuid: 'old-conn',
                        name: 'Old',
                        sourceName: 'posthog',
                        origin: 'https://eu.posthog.com',
                        apiSource: postHogCreate.apiSource!,
                        deletedAt: new Date(),
                    } as DeletedLiveSource,
                ],
            });

        await expect(
            service.listReattachableLiveSources(account, 'proj-1', 'conn-1'),
        ).resolves.toEqual([]);
        expect(liveSourceModel.listDeletedLiveSources).not.toHaveBeenCalled();
    });

    it('still reads and deletes a source of a turned-off integration', async () => {
        const {
            service,
            connectionService,
            externalConnectionModel,
            liveSourceModel,
        } = buildService(turnedOff);

        await expect(
            connectionService.get(account, 'proj-1', 'conn-1'),
        ).resolves.toMatchObject({ externalConnectionUuid: 'conn-1' });
        await connectionService.delete(account, 'proj-1', 'conn-1');
        expect(externalConnectionModel.softDelete).toHaveBeenCalled();
    });
});

describe('LiveSourceService explores found by a Refresh, through HubSpot custom objects', () => {
    const [SUBSCRIPTIONS] = HUBSPOT_CUSTOM_OBJECT_SCHEMAS.results;
    /** A custom object whose name a declared explore has. */
    const DEALS_OBJECT = {
        ...SUBSCRIPTIONS,
        objectTypeId: '2-777',
        name: 'deals',
        fullyQualifiedName: 'p_deals',
        labels: { singular: 'Deal', plural: 'Deals' },
    };
    const DECLARED_EXPLORES = hubspotIntegration.model.explores.map(
        ({ name }) => `crm_${name}`,
    );
    /** The custom objects HubSpot's account has, as the next Refresh sees them. */
    let customObjects: unknown[] = [];
    const hubspotConnection = () =>
        posthogConnection({
            origin: HUBSPOT_ORIGIN,
            allowedPathPrefixes: HUBSPOT_PATH_PREFIXES,
            allowedMethods: ['GET', 'POST'],
            liveSourceName: 'crm',
            apiSource: { connector: ApiConnectorType.HUBSPOT },
        });
    const json = (body: unknown) => ({
        status: 200,
        contentType: 'application/json',
        headers: {},
        bodyText: JSON.stringify(body),
    });
    const lastExplores = (
        projectModel: ReturnType<typeof buildService>['projectModel'],
    ) =>
        projectModel.replaceApiSourceExplores.mock.calls.at(-1)?.[2] as {
            name: string;
            apiSource?: { apiName?: string; fields?: Record<string, unknown> };
            tables: Record<
                string,
                { dimensions: Record<string, { hidden?: boolean }> }
            >;
        }[];
    const turnOn = (
        service: ReturnType<typeof buildService>['service'],
        exploreName: string,
    ) =>
        service.updateLiveSourceFields(
            account,
            'proj-1',
            'conn-1',
            [],
            [{ exploreName, inUse: true }],
        );

    beforeEach(() => {
        customObjects = [];
        mockSecureFetch.mockReset();
        // Property lists and owners are empty; the schemas call lists the
        // custom objects; a subscriptions search matches 20 records.
        mockSecureFetch.mockImplementation(async (url) => {
            const { pathname } = new URL(String(url));
            if (pathname === HUBSPOT_SCHEMAS_PATH) {
                return json({ results: customObjects });
            }
            if (
                pathname.startsWith('/crm/v3/properties/') ||
                pathname === HUBSPOT_OWNERS_PATH
            ) {
                return json({ results: [] });
            }
            if (pathname === getHubspotSearchPath(SUBSCRIPTIONS.objectTypeId)) {
                return json(hubspotSearchPage([], 20));
            }
            throw new Error(`unexpected call to ${url}`);
        });
    });

    it('starts a custom object it finds off, under the name it keeps, and reports it', async () => {
        const { service } = buildService({
            connections: [hubspotConnection()],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');
        customObjects = [SUBSCRIPTIONS];

        const summary = await service.refreshApiSourceExplores(
            account,
            'proj-1',
            'conn-1',
        );

        expect(summary.addedExplores).toEqual(['crm_subscriptions']);
        const { explores } = await service.getLiveSourceFields(
            account,
            'proj-1',
            'conn-1',
        );
        expect(
            explores.find(
                ({ exploreName }) => exploreName === 'crm_subscriptions',
            ),
        ).toMatchObject({ inUse: false });
    });

    it('builds the explore of a custom object an admin turns on, with off-by-default fields hidden', async () => {
        customObjects = [SUBSCRIPTIONS];
        const { service, projectModel } = buildService({
            connections: [hubspotConnection()],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');
        expect(
            lastExplores(projectModel).map(({ name }) => name),
        ).not.toContain('crm_subscriptions');

        await turnOn(service, 'crm_subscriptions');

        const subscriptions = lastExplores(projectModel).find(
            ({ name }) => name === 'crm_subscriptions',
        );
        expect(subscriptions?.apiSource?.apiName).toBe('2-123456');
        const { dimensions } = subscriptions!.tables.crm_subscriptions;
        expect(Object.keys(dimensions)).toEqual(
            expect.arrayContaining(['id', 'plan', 'plan_label', 'seats']),
        );
        // A HubSpot hs_ system property starts off
        expect(dimensions.hs_merged_object_ids).toBeUndefined();
    });

    it('leaves out a custom object whose name another explore of the project holds', async () => {
        customObjects = [SUBSCRIPTIONS];
        const { service, projectModel } = buildService({
            connections: [hubspotConnection()],
            takenExploreNames: ['crm_subscriptions'],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

        await turnOn(service, 'crm_subscriptions');

        expect(lastExplores(projectModel).map(({ name }) => name)).toEqual(
            DECLARED_EXPLORES,
        );
    });

    it('leaves out a custom object whose name a declared explore has', async () => {
        customObjects = [DEALS_OBJECT];
        const { service, projectModel } = buildService({
            connections: [hubspotConnection()],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

        const { explores } = await service.getLiveSourceFields(
            account,
            'proj-1',
            'conn-1',
        );
        expect(explores.map(({ exploreName }) => exploreName)).toEqual(
            DECLARED_EXPLORES,
        );
        expect(
            lastExplores(projectModel).find(({ name }) => name === 'crm_deals')
                ?.apiSource?.apiName,
        ).not.toBe(DEALS_OBJECT.objectTypeId);
    });

    it('keeps a custom object explore the source has built when a deploy rebuilds it', async () => {
        customObjects = [SUBSCRIPTIONS];
        const {
            service,
            projectModel,
            externalConnectionModel,
            liveSourceModel,
        } = buildService({ connections: [hubspotConnection()] });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');
        // Built while custom object explores still started on
        projectModel.getApiSourceExploreNames.mockResolvedValue([
            ...DECLARED_EXPLORES,
            'crm_subscriptions',
        ]);
        liveSourceModel.listLiveSourceRefs.mockResolvedValue([
            {
                externalConnectionUuid: 'conn-1',
                projectUuid: 'proj-1',
                connector: ApiConnectorType.HUBSPOT,
                state: await liveSourceModel.getLiveSourceFieldState('conn-1'),
            },
        ]);
        projectModel.listApiSourceExploreHashes.mockResolvedValue([
            { connectionUuid: 'conn-1', definitionHash: 'old' },
        ]);

        await expect(
            service.rebuildOutdatedApiSourceExplores(),
        ).resolves.toEqual({ rebuilt: 1, failed: 0 });

        // Its explore stays in use, so a reset stores its model
        const state = await liveSourceModel.getLiveSourceFieldState('conn-1');
        expect(state.explores).toMatchObject({
            subscriptions: { inUse: true },
        });
    });

    it('refuses to edit an explore the source does not have', async () => {
        customObjects = [SUBSCRIPTIONS];
        const { service } = buildService({
            connections: [hubspotConnection()],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

        await expect(turnOn(service, 'crm_x')).rejects.toThrow(ParameterError);
    });

    it('queries a custom object explore, and refuses a custom object it does not have', async () => {
        customObjects = [SUBSCRIPTIONS];
        const { service } = buildService({
            connections: [hubspotConnection()],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');
        await turnOn(service, 'crm_subscriptions');
        const source = await service.getLiveSource(
            account,
            'proj-1',
            'conn-1',
            60_000,
        );

        const result = await runLiveRequest(source, {
            query: JSON.stringify({
                kind: 'count',
                object: SUBSCRIPTIONS.objectTypeId,
                filters: [],
            }),
            limit: 1,
        });
        expect(result.rows).toEqual([{ total: 20 }]);

        mockSecureFetch.mockClear();
        await expect(
            runLiveRequest(source, {
                query: JSON.stringify({
                    kind: 'count',
                    object: '2-999',
                    filters: [],
                }),
                limit: 1,
            }),
        ).rejects.toThrow();
        expect(mockSecureFetch).not.toHaveBeenCalled();
    });

    it('drops the explore of a custom object a Refresh no longer finds, and reports it', async () => {
        customObjects = [SUBSCRIPTIONS];
        const { service, projectModel } = buildService({
            connections: [hubspotConnection()],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');
        await turnOn(service, 'crm_subscriptions');
        projectModel.getApiSourceFieldIds.mockResolvedValue(
            lastExplores(projectModel).flatMap(({ apiSource }) =>
                Object.keys(apiSource?.fields ?? {}),
            ),
        );
        customObjects = [];

        const summary = await service.refreshApiSourceExplores(
            account,
            'proj-1',
            'conn-1',
        );

        expect(summary.removedExplores).toEqual(['crm_subscriptions']);
        expect(
            lastExplores(projectModel).map(({ name }) => name),
        ).not.toContain('crm_subscriptions');
    });

    it('starts new fields of an explore it has as their definition says', async () => {
        customObjects = [SUBSCRIPTIONS];
        const { service } = buildService({
            connections: [hubspotConnection()],
        });
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');
        await turnOn(service, 'crm_subscriptions');
        customObjects = [
            {
                ...SUBSCRIPTIONS,
                properties: [
                    ...SUBSCRIPTIONS.properties,
                    {
                        name: 'region',
                        label: 'Region',
                        type: 'string',
                        fieldType: 'text',
                    },
                    {
                        name: 'hs_etag',
                        label: 'Etag',
                        type: 'string',
                        fieldType: 'text',
                    },
                ],
            },
        ];

        const summary = await service.refreshApiSourceExplores(
            account,
            'proj-1',
            'conn-1',
        );

        expect(summary.addedFields).toEqual({
            crm_subscriptions: ['region', 'hs_etag'],
        });
        const { explores } = await service.getLiveSourceFields(
            account,
            'proj-1',
            'conn-1',
        );
        const subscriptions =
            explores.find(
                ({ exploreName }) => exploreName === 'crm_subscriptions',
            )?.fields ?? [];
        expect(
            subscriptions.find(({ name }) => name === 'region'),
        ).toMatchObject({ inUse: true });
        expect(
            subscriptions.find(({ name }) => name === 'hs_etag'),
        ).toMatchObject({ inUse: false });
    });
});

describe('LiveSourceService explores found by a Refresh, through Supabase', () => {
    const supabaseConnection = () =>
        posthogConnection({
            type: 'api_key',
            origin: 'https://abcdefghijklmnopqrst.supabase.co',
            allowedPathPrefixes: ['/rest/v1/'],
            allowedMethods: ['GET'],
            apiKeyName: 'apikey',
            apiKeyLocation: 'header',
            liveSourceName: 'shop',
            apiSource: { connector: ApiConnectorType.SUPABASE },
        });
    const tableList = (tables: string[]) => ({
        status: 200,
        contentType: 'application/openapi+json',
        headers: {},
        bodyText: JSON.stringify({
            definitions: Object.fromEntries(
                tables.map((table) => [
                    table,
                    {
                        properties: {
                            id: { type: 'integer', format: 'bigint' },
                        },
                    },
                ]),
            ),
        }),
    });
    const exploreNames = (
        projectModel: ReturnType<typeof buildService>['projectModel'],
    ) =>
        (
            projectModel.replaceApiSourceExplores.mock.calls.at(-1)?.[2] as {
                name: string;
            }[]
        ).map(({ name }) => name);

    beforeEach(() => {
        mockSecureFetch.mockReset();
    });

    it('turns every table on as its own explore, and leaves one turned off off', async () => {
        const { service, projectModel } = buildService({
            connections: [supabaseConnection()],
        });
        mockSecureFetch.mockResolvedValueOnce(
            tableList(['orders', 'customers']),
        );

        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');

        expect(exploreNames(projectModel)).toEqual([
            'shop_orders',
            'shop_customers',
        ]);

        await service.updateLiveSourceFields(
            account,
            'proj-1',
            'conn-1',
            [],
            [{ exploreName: 'shop_customers', inUse: false }],
        );
        expect(exploreNames(projectModel)).toEqual(['shop_orders']);
        mockSecureFetch.mockResolvedValueOnce(
            tableList(['orders', 'customers', 'payments']),
        );
        await service.refreshApiSourceExplores(account, 'proj-1', 'conn-1');
        // The models it has decide what it builds
        expect(exploreNames(projectModel)).toEqual(['shop_orders']);

        await resetModels(service, ['customers', 'payments']);
        expect(exploreNames(projectModel)).toEqual([
            'shop_orders',
            'shop_payments',
        ]);
    });
});
