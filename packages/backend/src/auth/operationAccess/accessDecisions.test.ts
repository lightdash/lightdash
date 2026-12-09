import { Ability, subject } from '@casl/ability';
import {
    AgentActorSurface,
    FeatureFlags,
    type AbilityAction,
    type Account,
    type AgentCapabilityPolicy,
    type CaslSubjectNames,
    type MemberAbility,
    type PossibleAbilities,
    type RegisteredAccount,
    type SessionUser,
} from '@lightdash/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { type Knex } from 'knex';
import { McpService } from '../../ee/services/McpService/McpService';
import { makeMcpServerOptions } from '../../ee/services/McpService/McpService.mock';
import Logger from '../../logging/logger';
import { AgentCapabilityPolicyModel } from '../../models/AgentCapabilityPolicyModel';
import { AgentPermissionService } from '../../services/AgentPermissionService/AgentPermissionService';
import { assertHumanOnlyMutation } from '../../services/AgentPermissionService/assertHumanOnlyMutation';
import {
    agentExecutionContext,
    createAgentExecutionContext,
} from '../../services/AiAccessService/agentExecutionContext';
import {
    fromApiKey,
    fromOauth,
    fromServiceAccount,
    fromSession,
    toSessionUser,
} from '../account/account';
import { buildAccount, defaultSessionUser } from '../account/account.mock';
import {
    assertOAuthCredentialOperationAllowed,
    OAUTH_CREDENTIAL_OPERATIONS,
} from '../oauthScopes/credentials';
import {
    assertOAuthMcpToolAllowed,
    MCP_TOOL_SCOPE_MAP,
} from '../oauthScopes/mcpTools';
import { ACCESS_LIMIT_REFUSAL } from './accessLimit';
import { limitCaptureSession } from './captureSession';
import { classifyOperationAccess } from './classification';
import {
    assertOperationAccess,
    GUARDED_OPERATIONS,
    requireOperationAccess,
} from './guardedOperations';

// Snapshots every access decision, one cell per decision with fresh accounts,
// so a behaviour change shows up as a changed cell.

vi.mock('@sentry/node', () => ({
    getActiveSpan: () => undefined,
    wrapMcpServerWithSentry: (server: unknown) => server,
}));

const manageAll = () =>
    new Ability<PossibleAbilities>([{ action: 'manage', subject: 'all' }]);
const user: SessionUser = {
    ...defaultSessionUser,
    ability: manageAll(),
    abilityRules: manageAll().rules,
};

const SCOPES = {
    none: [],
    read: ['read'],
    'mcp:read': ['mcp:read'],
    write: ['write'],
    'mcp:write': ['mcp:write'],
    unknown: ['unknown'],
    'read+unknown': ['read', 'unknown'],
    'mcp:read+write': ['mcp:read', 'write'],
} satisfies Record<string, string[]>;
type ScopeName = keyof typeof SCOPES;
const SCOPE_NAMES = Object.keys(SCOPES) as ScopeName[];
type Enforcement = 'log' | 'enforce';

const oauth = (
    scopes: string[],
    mode: Enforcement | null,
    base: SessionUser = user,
) =>
    fromOauth(
        base,
        { accessToken: 'token', client: { id: 'client' }, scope: scopes },
        mode === null
            ? null
            : {
                  mode,
                  getRequest: () => ({ method: 'GET', routeTemplate: '/x' }),
              },
    );

type Actor = { group: string; label: string; build: () => Account };
const NON_OAUTH_ACTORS: Actor[] = [
    { label: 'session', build: () => fromSession(user, 'cookie') },
    { label: 'pat', build: () => fromApiKey(user, 'pat') },
    {
        label: 'cli-pat',
        build: () =>
            fromApiKey(
                { ...user, personalAccessToken: { cliOAuthPatCompat: true } },
                'pat',
            ),
    },
    {
        label: 'service-account',
        build: () =>
            fromServiceAccount(
                { ...user, serviceAccount: { uuid: 'sa', description: 'sa' } },
                'sa',
            ),
    },
    { label: 'jwt', build: () => buildAccount({ accountType: 'jwt' }) },
].map((actor) => ({ group: 'accounts', ...actor }));
const OAUTH_NO_LIMIT: Actor = {
    group: 'oauth-no-limit',
    label: 'write',
    build: () => oauth(['write'], null),
};
// Non-OAuth accounts whose ability carries a scope context, so consumers that
// read the context are told apart from those that read the account type.
const limitedUser = (): SessionUser => {
    const { ability, abilityRules } = oauth(['read'], 'enforce').user;
    return { ...user, ability, abilityRules };
};
const LIMITED_NON_OAUTH_ACTORS: Actor[] = [
    { label: 'session', build: () => fromSession(limitedUser(), 'cookie') },
    { label: 'pat', build: () => fromApiKey(limitedUser(), 'pat') },
].map((actor) => ({ group: 'read-limited', ...actor }));
const oauthActors = (mode: Enforcement): Actor[] =>
    SCOPE_NAMES.map((scope) => ({
        group: `oauth-${mode}`,
        label: scope,
        build: () => oauth(SCOPES[scope], mode),
    }));
const serviceAccountUser: SessionUser = {
    ...user,
    serviceAccount: { uuid: 'sa', description: 'sa' },
};
const capture = (mode: Enforcement, base: SessionUser) =>
    limitCaptureSession(
        base,
        base.serviceAccount
            ? fromServiceAccount(base, 'sa')
            : fromSession(base, 'cookie'),
        { mode, getRequest: () => ({ method: 'GET', routeTemplate: '/x' }) },
    ).account;
const captureActors = (mode: Enforcement): Actor[] =>
    [
        { label: 'session', build: () => capture(mode, user) },
        {
            label: 'service-account',
            build: () => capture(mode, serviceAccountUser),
        },
    ].map((actor) => ({ group: `capture-${mode}`, ...actor }));
const ACTORS = [
    ...NON_OAUTH_ACTORS,
    ...LIMITED_NON_OAUTH_ACTORS,
    OAUTH_NO_LIMIT,
    ...oauthActors('enforce'),
    ...oauthActors('log'),
    ...captureActors('enforce'),
    ...captureActors('log'),
];
const REGISTERED_ACTORS = ACTORS.filter((actor) => actor.label !== 'jwt');
const actorId = (actor: Actor) => `${actor.group}/${actor.label}`;
const registered = (account: Account): RegisteredAccount => {
    if (account.authentication.type === 'jwt') throw new Error('anonymous');
    return account as RegisteredAccount;
};
const asSessionUser = (actor: Actor) =>
    toSessionUser(registered(actor.build()));

const cells = (actors: Actor[], decideFor: (actor: Actor) => string) =>
    actors
        .map(
            (actor, index) =>
                (index > 0 && actor.group !== actors[index - 1].group
                    ? ' '
                    : '') + decideFor(actor),
        )
        .join('');
const legend = (actors: Actor[]) =>
    [...new Set(actors.map(({ group }) => group))]
        .map(
            (group) =>
                `${group}(${actors
                    .filter((actor) => actor.group === group)
                    .map(({ label }) => label)
                    .join(' ')})`,
        )
        .join(' ');

// Cell codes: '.' allowed, 'L' allowed with a logged refusal, a refusal code
// below when refused, lowercase when the refusal was not logged.
const REFUSALS: Record<string, string> = {
    [ACCESS_LIMIT_REFUSAL]: 'S',
    'OAuth scope does not allow this MCP tool': 'T',
    'You are not allowed to access MCP': 'M',
    'OAuth tokens cannot manage credentials': 'O',
    'Personal access tokens created by CLI browser login cannot manage credentials':
        'C',
    'Only a person can manage agent permissions': 'P',
    'Account is not a registered user': 'R',
    'Only a person can change agent grants or identity settings.': 'H',
};
const cell = (error: Error | null) => {
    const logged = vi.mocked(Logger.warn).mock.calls.length > 0;
    if (error === null) return logged ? 'L' : '.';
    const code = REFUSALS[error.message];
    if (code === undefined) throw new Error(`New refusal: ${error.message}`);
    return logged ? code : code.toLowerCase();
};
const decide = (run: () => unknown): string => {
    vi.mocked(Logger.warn).mockClear();
    try {
        run();
        return cell(null);
    } catch (error) {
        return cell(error as Error);
    }
};
const decideAsync = async (run: () => Promise<unknown>): Promise<string> => {
    vi.mocked(Logger.warn).mockClear();
    try {
        await run();
        return cell(null);
    } catch (error) {
        return cell(error as Error);
    }
};

beforeEach(() => {
    vi.spyOn(Logger, 'warn').mockImplementation(() => Logger);
});
afterEach(() => vi.restoreAllMocks());

test('guarded operations by account kind and scope', () => {
    const operations = Object.keys(
        GUARDED_OPERATIONS,
    ) as (keyof typeof GUARDED_OPERATIONS)[];
    const viaRoute = (
        operation: keyof typeof GUARDED_OPERATIONS,
        account: Account | undefined,
    ) =>
        decide(() =>
            requireOperationAccess(operation)(
                { account } as never,
                {} as never,
                (error?: unknown) => {
                    if (error) throw error;
                },
            ),
        );
    const rows = Object.fromEntries(
        operations.map((operation) => [
            operation,
            [
                viaRoute(operation, undefined),
                cells(ACTORS, (actor) => viaRoute(operation, actor.build())),
                cells(REGISTERED_ACTORS, (actor) =>
                    decide(() =>
                        assertOperationAccess(asSessionUser(actor), operation),
                    ),
                ),
            ].join(' | '),
        ]),
    );
    expect({
        columns: `no-account | ${legend(ACTORS)} | as session user: ${legend(REGISTERED_ACTORS)}`,
        rows,
    }).toMatchSnapshot();
});

const ACTIONS: Record<AbilityAction, true> = {
    create: true,
    delete: true,
    export: true,
    impersonate: true,
    manage: true,
    promote: true,
    update: true,
    view: true,
};
const SUBJECTS: Record<CaslSubjectNames, true> = {
    AiAgent: true,
    AiAgentDocument: true,
    AiAgentSkill: true,
    AiAgentThread: true,
    AiAgentThreadContext: true,
    AiDeepResearch: true,
    Analytics: true,
    Billing: true,
    SystemAnalytics: true,
    ChangeCsvResults: true,
    CompiledSql: true,
    CompileProject: true,
    ContentAsCode: true,
    ContentVerification: true,
    VerifiedContent: true,
    CustomFields: true,
    CustomSql: true,
    CustomSqlTableCalculations: true,
    DataApp: true,
    DataAppDependency: true,
    Dashboard: true,
    Document: true,
    DeployProject: true,
    DashboardComments: true,
    DeletedContent: true,
    EmbedAiAgent: true,
    EmbedAiAgentDebug: true,
    EmbedCompiledSql: true,
    EmbedDashboardFilters: true,
    EmbedDashboardFilterAddition: true,
    EmbedDashboardParameters: true,
    EmbedCsvExport: true,
    EmbedDashboardCsvExport: true,
    EmbedImageExport: true,
    EmbedPagePdfExport: true,
    EmbedDateZoom: true,
    EmbedExplore: true,
    EmbedUnderlyingData: true,
    EmbedDataApps: true,
    Explore: true,
    MergeQuery: true,
    ComposerChart: true,
    ExternalConnection: true,
    ExternalSource: true,
    LiveSource: true,
    ExportCsv: true,
    GitIntegration: true,
    GoogleSheets: true,
    Group: true,
    InviteLink: true,
    Job: true,
    JobStatus: true,
    MetricsTree: true,
    Organization: true,
    OrganizationAiAgent: true,
    OrganizationColorPalette: true,
    OrganizationDesign: true,
    OrganizationMemberProfile: true,
    OrganizationWarehouseCredentials: true,
    PersonalAccessToken: true,
    PreAggregation: true,
    PinnedItems: true,
    Project: true,
    ProjectHomepage: true,
    Roadmap: true,
    Learn: true,
    SavedChart: true,
    ScheduledDeliveries: true,
    SemanticViewer: true,
    SourceCode: true,
    Space: true,
    SpotlightTableConfig: true,
    SqlRunner: true,
    Tags: true,
    UnderlyingData: true,
    User: true,
    Validation: true,
    VirtualView: true,
};
const PAIRS = (Object.keys(SUBJECTS) as CaslSubjectNames[])
    .sort()
    .flatMap((subjectType) =>
        (Object.keys(ACTIONS) as AbilityAction[]).map(
            (action) => [action, subjectType] as const,
        ),
    );

test('CASL action and subject pairs by scope', () => {
    // Cell: scope sets allowing the pair under enforce. R = every set with a
    // known scope, W = every set with write or mcp:write, - = none.
    const readSets = SCOPE_NAMES.filter(
        (scope) => scope !== 'none' && scope !== 'unknown',
    ).join();
    const writeSets = ['write', 'mcp:write', 'mcp:read+write'].join();
    const allowing = (action: AbilityAction, subjectType: CaslSubjectNames) => {
        const allowed = SCOPE_NAMES.filter((scope) =>
            oauth(SCOPES[scope], 'enforce').user.ability.can(
                action,
                subjectType,
            ),
        ).join();
        if (allowed === readSets) return 'R';
        if (allowed === writeSets) return 'W';
        return allowed || '-';
    };
    const rows: Record<string, string[]> = {};
    for (const [action, subjectType] of PAIRS) {
        rows[subjectType] = [
            ...(rows[subjectType] ?? []),
            `${action}:${allowing(action, subjectType)}`,
        ];
    }
    expect(
        Object.fromEntries(
            Object.entries(rows).map(([key, value]) => [key, value.join(' ')]),
        ),
    ).toMatchSnapshot();
});

test('CASL abilities outside enforce keep full rights and log would-be refusals', () => {
    for (const [action, subjectType] of PAIRS) {
        for (const actor of [
            ...REGISTERED_ACTORS.filter(({ group }) => group === 'accounts'),
            OAUTH_NO_LIMIT,
        ]) {
            expect(actor.build().user.ability.can(action, subjectType)).toBe(
                true,
            );
        }
        for (const scope of SCOPE_NAMES) {
            const refused = oauth(SCOPES[scope], 'enforce').user.ability.cannot(
                action,
                subjectType,
            );
            expect(
                decide(() =>
                    expect(
                        oauth(SCOPES[scope], 'log').user.ability.can(
                            action,
                            subjectType,
                        ),
                    ).toBe(true),
                ),
            ).toBe(refused ? 'L' : '.');
        }
    }
});

test('CASL abilities of capture sessions allow only read operations', () => {
    for (const [action, subjectType] of PAIRS) {
        const read = classifyOperationAccess(action, subjectType) === 'read';
        for (const actor of captureActors('enforce')) {
            expect(actor.build().user.ability.can(action, subjectType)).toBe(
                read,
            );
        }
        for (const actor of captureActors('log')) {
            const { ability } = actor.build().user;
            expect(
                decide(() =>
                    expect(ability.can(action, subjectType)).toBe(true),
                ),
            ).toBe(read ? '.' : 'L');
        }
    }
});

test('CASL conditions and inverted rules by scope', () => {
    const base: SessionUser = {
        ...user,
        ability: new Ability<PossibleAbilities>([
            {
                action: 'manage',
                subject: 'SavedChart',
                conditions: { projectUuid: 'project' },
            },
            {
                action: 'view',
                subject: 'SavedChart',
                conditions: { isPrivate: true },
                inverted: true,
            },
        ]),
    };
    const charts = {
        inProject: { projectUuid: 'project' },
        otherProject: { projectUuid: 'other' },
        private: { projectUuid: 'project', isPrivate: true },
    };
    // Cell: '.' allowed, 'x' refused, 'L' allowed with a logged refusal.
    const can = (
        mode: Enforcement,
        scope: ScopeName,
        action: AbilityAction,
        chart: object,
    ) => {
        vi.mocked(Logger.warn).mockClear();
        const allowed = oauth(SCOPES[scope], mode, base).user.ability.can(
            action,
            subject('SavedChart', chart),
        );
        const logged = vi.mocked(Logger.warn).mock.calls.length > 0;
        if (!allowed) return logged ? 'X' : 'x';
        return logged ? 'L' : '.';
    };
    expect({
        columns: `enforce(${SCOPE_NAMES.join(' ')}) log(${SCOPE_NAMES.join(' ')})`,
        rows: Object.fromEntries(
            Object.entries(charts).flatMap(([name, chart]) =>
                (['view', 'update'] as const).map((action) => [
                    `${action} ${name}`,
                    (['enforce', 'log'] as const)
                        .map((mode) =>
                            SCOPE_NAMES.map((scope) =>
                                can(mode, scope, action, chart),
                            ).join(''),
                        )
                        .join(' '),
                ]),
            ),
        ),
    }).toMatchSnapshot();
});

test('MCP tools by account kind and scope', async () => {
    const toolActors = ACTORS.filter(
        ({ label }) => label !== 'jwt' && label !== 'cli-pat',
    );
    const listTools = async (account: Account) => {
        const service = new McpService({
            lightdashConfig: {
                mcp: { runSqlMaxLimit: 500 },
                siteUrl: 'https://example.com',
            },
            aiAgentToolsService: {
                createRuntime: vi.fn(),
                listMcpSkillResources: () => [],
            },
        } as unknown as ConstructorParameters<typeof McpService>[0]);
        const options = makeMcpServerOptions({
            queryPath: {
                type: 'classic',
                sqlRunnerEnabled: true,
                filterExpressionsEnabled: false,
            },
            dataAppBuildsEnabled: true,
            chartTypeBuildsEnabled: true,
            customChartTypesEnabled: true,
            agentIdentityEnabled: true,
            documentsEnabled: true,
        });
        options.req.user = toSessionUser(registered(account));
        options.req.account = account;
        const server = await service.createServer(options);
        const client = new Client({ name: 'characterization', version: '1' });
        const [clientTransport, serverTransport] =
            InMemoryTransport.createLinkedPair();
        await server.connect(serverTransport);
        await client.connect(clientTransport);
        try {
            return (await client.listTools()).tools.map(({ name }) => name);
        } finally {
            await client.close();
            await server.close();
        }
    };
    const listed = new Map<Actor, string[]>();
    for (const actor of toolActors) {
        // eslint-disable-next-line no-await-in-loop
        listed.set(actor, await listTools(actor.build()));
    }
    const tools = [
        ...new Set([
            ...Object.keys(MCP_TOOL_SCOPE_MAP),
            ...[...listed.values()].flat(),
            'not_a_tool',
        ]),
    ].sort();
    const service = Object.create(McpService.prototype) as McpService;
    expect({
        columns: `call: ${legend(toolActors)} | listed ('-' hidden): ${legend(toolActors)}`,
        rows: Object.fromEntries(
            tools.map((tool) => [
                tool,
                [
                    cells(toolActors, (actor) =>
                        decide(() =>
                            assertOAuthMcpToolAllowed(
                                actor.build().user.ability,
                                tool,
                            ),
                        ),
                    ),
                    cells(toolActors, (actor) =>
                        listed.get(actor)?.includes(tool) ? '.' : '-',
                    ),
                ].join(' | '),
            ]),
        ),
        canAccessMcp: Object.fromEntries(
            ACTORS.map((actor) => [
                actorId(actor),
                decide(() => service.canAccessMcp(actor.build())),
            ]),
        ),
    }).toMatchSnapshot();
});

test('credential operations by account kind and scope', () => {
    const operations = Object.keys(
        OAUTH_CREDENTIAL_OPERATIONS,
    ) as (keyof typeof OAUTH_CREDENTIAL_OPERATIONS)[];
    expect({
        columns: `${legend(ACTORS)} | as session user: ${legend(REGISTERED_ACTORS)}`,
        rows: Object.fromEntries(
            operations.map((operation) => [
                operation,
                [
                    cells(ACTORS, (actor) =>
                        decide(() =>
                            assertOAuthCredentialOperationAllowed(
                                actor.build(),
                                operation,
                            ),
                        ),
                    ),
                    cells(REGISTERED_ACTORS, (actor) =>
                        decide(() =>
                            assertOAuthCredentialOperationAllowed(
                                asSessionUser(actor),
                                operation,
                            ),
                        ),
                    ),
                ].join(' | '),
            ]),
        ),
    }).toMatchSnapshot();
});

test('person-only checks by account kind and scope', async () => {
    const policy: AgentCapabilityPolicy = {
        version: 1,
        allowedCapabilities: [],
        allowedGroupUuids: null,
    };
    vi.spyOn(AgentCapabilityPolicyModel.prototype, 'get').mockResolvedValue(
        policy,
    );
    const featureFlagModel = {
        get: vi.fn().mockResolvedValue({
            id: FeatureFlags.AgentIdentity,
            enabled: true,
        }),
    };
    const agentPermissionService = new AgentPermissionService({
        featureFlagModel,
        agentCapabilityPolicyModel: { get: vi.fn().mockResolvedValue(policy) },
        areGroupsAvailable: vi.fn().mockResolvedValue(true),
    } as unknown as ConstructorParameters<typeof AgentPermissionService>[0]);
    const humanOnlyMutation = (ability: MemberAbility, oauthAccount: boolean) =>
        decideAsync(() =>
            assertHumanOnlyMutation({
                organizationUuid: user.organizationUuid,
                ability,
                oauth: oauthAccount,
                database: {} as Knex,
                featureFlagModel,
            }),
        );
    const checks = async (actor: Actor) => {
        const account = actor.build();
        return [
            await decideAsync(() =>
                agentPermissionService.getPolicy(actor.build()),
            ),
            await humanOnlyMutation(
                account.user.ability,
                account.authentication.type === 'oauth',
            ),
            await humanOnlyMutation(account.user.ability, false),
        ].join(' ');
    };
    const asAgent = (actor: Actor) =>
        agentExecutionContext.run(
            createAgentExecutionContext({
                account: actor.build(),
                surface: AgentActorSurface.MCP,
                clientId: null,
                agentUuid: null,
                agentIdentityEnabled: true,
            }),
            () => checks(actor),
        );
    const rows: Record<string, string> = {};
    /* eslint-disable no-await-in-loop */
    for (const actor of ACTORS) {
        rows[actorId(actor)] = [await checks(actor), await asAgent(actor)].join(
            ' | ',
        );
    }
    /* eslint-enable no-await-in-loop */
    expect({
        columns:
            'AgentPermissionService.getPolicy, humanOnlyMutation with oauth set from the account, humanOnlyMutation with oauth false (session user callers) | the same inside an agent execution context',
        rows,
    }).toMatchSnapshot();
});
