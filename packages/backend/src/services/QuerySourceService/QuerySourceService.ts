import { subject } from '@casl/ability';
import {
    AgentActorSurface,
    AgentCapability,
    assertIsAccountWithOrg,
    assertRegisteredAccount,
    FeatureFlags,
    ForbiddenError,
    MAX_SOURCE_QUERIES_PER_SUBMISSION,
    MissingConfigError,
    ParameterError,
    QueryExecutionContext,
    QueryHistoryStatus,
    QuerySourceType,
    toLiveResultNoticesMetadata,
    UnexpectedServerError,
    type Account,
    type ApiExecuteSourceQueriesResults,
    type ApiGetSourceQueryStatusResults,
    type ApiListQuerySourcesResults,
    type ApiScanQuerySourceSchemaResults,
    type SourceQuery,
    type SourceQuerySubmission,
} from '@lightdash/common';
import type { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import { sourceRequiresRawSql } from '../../auth/agentConnectionGrants/operationContracts';
import { grantAllowsCapabilities } from '../../auth/agentConnectionGrants/resourceConstraints';
import type { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import type { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import type { QueryHistoryModel } from '../../models/QueryHistoryModel/QueryHistoryModel';
import { isConnectionProducedQuery } from '../../utils/queryResultProducer';
import { personaliseStoredSharedSignInError } from '../../utils/sharedSignInExpiry';
import type { AgentPermissionService } from '../AgentPermissionService/AgentPermissionService';
import { agentExecutionContext } from '../AiAccessService/agentExecutionContext';
import { type AsyncQueryService } from '../AsyncQueryService/AsyncQueryService';
import {
    REQUEST_AUTHORITY,
    type DocumentAuthority,
    type DuckdbQueryPlan,
    type MergeRunAuthority,
    type QueryRunAuthority,
    type RequestAuthority,
} from '../AsyncQueryService/types';
import { BaseService } from '../BaseService';
import type { ComposerBoundRunContext } from '../ComposerChartService/ComposerChartService';
import type { ComposerRunBinding } from '../ComposerChartService/ComposerRunBinding';
import type { QuerySourceRegistry } from './QuerySourceRegistry';
import {
    getOwn,
    type QuerySourceClient,
    type SourceQueryAiAttribution,
    type SourceQueryExecutionContext,
    type SourceQuerySubmissionResult,
} from './types';

/** A submission as the server sees it: the public row plus what the run reported. */
export type InternalSourceQuerySubmission = SourceQuerySubmission &
    Pick<SourceQuerySubmissionResult, 'cacheHit'>;

type QuerySourceServiceArguments = {
    getAsyncQueryService?: () => Pick<
        AsyncQueryService,
        'assertCanReadStoredResults'
    >;
    getAgentPermissionService: () => Pick<
        AgentPermissionService,
        'loadRequest' | 'assertOperationWithRequest'
    >;
    analytics: LightdashAnalytics;
    projectModel: ProjectModel;
    queryHistoryModel: QueryHistoryModel;
    featureFlagModel: FeatureFlagModel;
    registry: QuerySourceRegistry;
};

type SubmitQueriesArgs = SourceQueryExecutionContext & {
    account: Account;
    projectUuid: string;
    queries: SourceQuery[];
    context: QueryExecutionContext;
    plans: Record<string, DuckdbQueryPlan>;
    aiAttribution: SourceQueryAiAttribution | null;
    /** Trusted viewer whose native-query access is checked; execution may use the embed writer. */
    accessAccount?: Account;
};

/** One query of a submission with its source and in-request dependencies. */
type ValidatedQuery = {
    nodeId: string;
    query: SourceQuery;
    source: QuerySourceClient;
    dependsOn: string[];
};

const MAX_STATUS_QUERY_UUIDS = 50;
const NATIVE_QUERY_ADMIN_ONLY_MESSAGE =
    'Native queries on live sources bypass Lightdash permissions, so only project admins can run them. Query the live source through its explore instead.';
const NODE_ID_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;
const UUID_PATTERN =
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * The single entry point for querying any registered source: source
 * discovery, schema scans and query submission. Every query — whatever its
 * source — lands in the standard async query pipeline, so each yields a
 * queryUuid whose results are fetched with the standard results endpoint.
 *
 * There is no server-side pipeline orchestrator: a multi-query submission is
 * validated (unique node ids, resolvable references, no cycles) and every
 * query is submitted immediately, in dependency order so node-id references
 * rewrite to real queryUuids. Dependency *waiting* happens inside the
 * referencing query — a duckdb query's execution blocks until its referenced
 * results exist and fails if a referenced query fails — so pipeline
 * robustness is exactly that of any single async query.
 */
export class QuerySourceService extends BaseService {
    private readonly projectModel: ProjectModel;

    private readonly queryHistoryModel: QueryHistoryModel;

    private readonly featureFlagModel: FeatureFlagModel;

    private readonly registry: QuerySourceRegistry;

    private readonly analytics: LightdashAnalytics;

    private readonly getAgentPermissionService: QuerySourceServiceArguments['getAgentPermissionService'];

    private readonly getAsyncQueryService: QuerySourceServiceArguments['getAsyncQueryService'];

    constructor(args: QuerySourceServiceArguments) {
        super({ serviceName: 'QuerySourceService' });
        this.analytics = args.analytics;
        this.getAsyncQueryService = args.getAsyncQueryService;
        this.projectModel = args.projectModel;
        this.queryHistoryModel = args.queryHistoryModel;
        this.featureFlagModel = args.featureFlagModel;
        this.registry = args.registry;
        this.getAgentPermissionService = args.getAgentPermissionService;
    }

    private static assertGrantSqlAccess(
        account: Account,
        projectUuid: string,
    ): void {
        const grant =
            account.authentication.type === 'oauth'
                ? account.authentication.agentConnectionGrant
                : null;
        if (
            grant &&
            !grantAllowsCapabilities(
                grant,
                [projectUuid],
                [AgentCapability.RawSql],
            )
        )
            throw new ForbiddenError(
                'This agent connection is not approved for Raw SQL.',
            );
    }

    private async assertAgentSqlAccess(
        account: Account,
        projectUuid: string,
    ): Promise<void> {
        QuerySourceService.assertGrantSqlAccess(account, projectUuid);
        const execution = agentExecutionContext.getStore();
        if (
            account.authentication.type !== 'oauth' &&
            (!execution || execution.surface === AgentActorSurface.MCP)
        )
            return;
        assertIsAccountWithOrg(account);
        const { organizationUuid } = account.organization;
        const permissionService = this.getAgentPermissionService();
        const request = await permissionService.loadRequest(organizationUuid);
        if (request.enforcementMode === 'off') return;
        assertRegisteredAccount(account);
        await permissionService.assertOperationWithRequest({
            request,
            operation: {
                account,
                organizationUuid,
                projectUuid,
                kind: 'agent_tool',
                key: 'runSql',
                surface: execution?.surface ?? AgentActorSurface.MCP,
            },
        });
    }

    private static throwIfSourcesUnavailable(
        sources: QuerySourceClient[],
    ): void {
        const reasons = [...new Set(sources)].flatMap(
            ({ definition, unavailableReason }) =>
                unavailableReason === null
                    ? []
                    : [
                          `${definition.sourceType} queries are unavailable: ${unavailableReason}`,
                      ],
        );
        if (reasons.length > 0) {
            throw new MissingConfigError(reasons.join('; '));
        }
    }

    private async isSourceEnabled(
        account: Account,
        source: QuerySourceClient,
    ): Promise<boolean> {
        if (source.requiredFeatureFlags.length === 0) return true;
        assertIsAccountWithOrg(account);
        const user = {
            userUuid: account.user.id,
            organizationUuid: account.organization.organizationUuid,
        };
        const flags = await Promise.all(
            source.requiredFeatureFlags.map((featureFlagId) =>
                this.featureFlagModel.get({ user, featureFlagId }),
            ),
        );
        return flags.every(({ enabled }) => enabled);
    }

    private async throwIfSourcesDisabled(
        account: Account,
        sources: QuerySourceClient[],
    ): Promise<void> {
        const unique = [...new Set(sources)];
        const enabled = await Promise.all(
            unique.map((source) => this.isSourceEnabled(account, source)),
        );
        const disabled = unique.filter((_, index) => !enabled[index]);
        if (disabled.length > 0) {
            throw new ForbiddenError(
                `${disabled
                    .map((source) => source.definition.sourceType)
                    .join(', ')} queries are not enabled`,
            );
        }
    }

    private async throwIfComposeSqlRunnerDisabled(
        account: Account,
    ): Promise<void> {
        assertIsAccountWithOrg(account);
        const { enabled } = await this.featureFlagModel.get({
            user: {
                userUuid: account.user.id,
                organizationUuid: account.organization.organizationUuid,
            },
            featureFlagId: FeatureFlags.ComposeSqlRunner,
        });
        if (!enabled) {
            throw new ForbiddenError('Multi-source queries are not enabled');
        }
    }

    /**
     * Running a source query needs the same ability as running a query from
     * the explorer: interactive viewers and up. Each source's submitQuery
     * additionally applies the checks of the execution path it wraps.
     */
    private async throwIfCannotRunQueries(
        account: Account,
        projectUuid: string,
        queries: SourceQuery[],
    ): Promise<void> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'manage',
                subject('Explore', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
    }

    /** Native vendor queries bypass explore and field permissions on every submission path. */
    private async throwIfCannotRunNativeQueries(
        account: Account,
        projectUuid: string,
        queries: SourceQuery[],
    ): Promise<void> {
        if (
            !queries.some(
                ({ sourceType }) => sourceType === QuerySourceType.API,
            )
        ) {
            return;
        }
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        if (
            this.createAuditedAbility(account).cannot(
                'manage',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError(NATIVE_QUERY_ADMIN_ONLY_MESSAGE);
        }
    }

    async listSources(
        account: Account,
        projectUuid: string,
    ): Promise<ApiListQuerySourcesResults> {
        await this.throwIfComposeSqlRunnerDisabled(account);
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        const sources = this.registry
            .list()
            .filter((source) => source.unavailableReason === null);
        const enabled = await Promise.all(
            sources.map((source) => this.isSourceEnabled(account, source)),
        );
        return {
            sources: sources
                .filter((_, index) => enabled[index])
                .map((source) => source.definition),
        };
    }

    async scanSchema(
        account: Account,
        projectUuid: string,
        sourceType: QuerySourceType,
    ): Promise<ApiScanQuerySourceSchemaResults> {
        await this.throwIfComposeSqlRunnerDisabled(account);
        const source = this.registry.get(sourceType);
        await this.throwIfSourcesDisabled(account, [source]);
        if (source.definition.sourceType === QuerySourceType.SQL) {
            await this.assertAgentSqlAccess(account, projectUuid);
        }
        return source.scanSchema({ account, projectUuid });
    }

    /**
     * Validates a submission and returns its queries in dependency order:
     * bounded size, unique well-formed node ids (generated where omitted),
     * known source types, references either naming a query in the submission
     * or holding a queryUuid of an existing result, and no cycles.
     */
    private validateQueries(
        queries: SourceQuery[],
        plans: Record<string, DuckdbQueryPlan>,
    ): ValidatedQuery[] {
        if (queries.length === 0) {
            throw new ParameterError('Submit at least one query');
        }
        if (queries.length > MAX_SOURCE_QUERIES_PER_SUBMISSION) {
            throw new ParameterError(
                `A submission supports at most ${MAX_SOURCE_QUERIES_PER_SUBMISSION} queries`,
            );
        }

        const nodeIds = new Set<string>();
        queries.forEach((query) => {
            if (query.nodeId === undefined) return;
            if (!NODE_ID_PATTERN.test(query.nodeId)) {
                throw new ParameterError(
                    `Invalid node id "${query.nodeId}": use letters, digits and underscores, starting with a letter or underscore`,
                );
            }
            if (nodeIds.has(query.nodeId)) {
                throw new ParameterError(
                    `Duplicate node id "${query.nodeId}" in submission`,
                );
            }
            nodeIds.add(query.nodeId);
        });

        // Generated ids fill the gaps for queries nothing references
        let generatedIndex = 0;
        const generateNodeId = (): string => {
            let candidate: string;
            do {
                generatedIndex += 1;
                candidate = `query_${generatedIndex}`;
            } while (nodeIds.has(candidate));
            nodeIds.add(candidate);
            return candidate;
        };

        const validated = queries.map((query): ValidatedQuery => {
            const nodeId = query.nodeId ?? generateNodeId();
            const source = this.registry.get(query.sourceType);
            // Refused here, before any node is submitted: a refusal inside
            // the submit loop would leave upstream nodes running with no
            // queryUuid handed back to poll or cancel. A node with an
            // execution plan pivots through the plan's composer
            if (
                query.pivotConfiguration !== undefined &&
                !source.supportsPivot &&
                getOwn(plans, nodeId) === undefined
            ) {
                throw new ParameterError(
                    `Query "${nodeId}" carries a pivotConfiguration, which ${query.sourceType} queries do not support yet`,
                );
            }
            const references = source.getQueryReferences(query);
            const dependsOn = [
                ...new Set(
                    references.filter((reference) => nodeIds.has(reference)),
                ),
            ];
            references
                .filter((reference) => !nodeIds.has(reference))
                .forEach((reference) => {
                    if (!UUID_PATTERN.test(reference)) {
                        throw new ParameterError(
                            `Reference "${reference}" on query "${nodeId}" is neither the node id of a query in this submission nor a query uuid`,
                        );
                    }
                });
            return { nodeId, query, source, dependsOn };
        });

        // Kahn's algorithm: dependency order to submit in; if it doesn't
        // cover every query, the remainder is a cycle
        const entriesById = new Map(
            validated.map((entry) => [entry.nodeId, entry]),
        );
        const remainingDeps = new Map(
            validated.map((entry) => [entry.nodeId, new Set(entry.dependsOn)]),
        );
        const dependents = new Map<string, string[]>();
        validated.forEach((entry) => {
            entry.dependsOn.forEach((dependency) => {
                dependents.set(dependency, [
                    ...(dependents.get(dependency) ?? []),
                    entry.nodeId,
                ]);
            });
        });
        const queue = validated
            .filter((entry) => entry.dependsOn.length === 0)
            .map((entry) => entry.nodeId);
        const ordered: ValidatedQuery[] = [];
        while (queue.length > 0) {
            const current = queue.shift()!;
            ordered.push(entriesById.get(current)!);
            remainingDeps.delete(current);
            (dependents.get(current) ?? []).forEach((dependent) => {
                const deps = remainingDeps.get(dependent);
                if (deps) {
                    deps.delete(current);
                    if (deps.size === 0) {
                        queue.push(dependent);
                    }
                }
            });
        }
        if (ordered.length !== validated.length) {
            const cyclic = Array.from(remainingDeps.keys()).join(', ');
            throw new ParameterError(
                `Submission contains a reference cycle involving: ${cyclic}`,
            );
        }

        return ordered;
    }

    /**
     * Submits one or more source queries. All queries are submitted
     * immediately (each submit is the standard fire-and-forget async execute,
     * so this returns in milliseconds with every queryUuid); submission
     * happens in dependency order purely so node-id references rewrite to the
     * referenced queries' uuids. A query referencing still-running results
     * waits inside its own execution.
     */
    async executeSourceQueries({
        account,
        projectUuid,
        queries,
        context,
        querySurface,
        parameters,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
        invalidateCache,
        aiAttribution,
    }: SourceQueryExecutionContext & {
        account: Account;
        projectUuid: string;
        queries: SourceQuery[];
        context: QueryExecutionContext;
        aiAttribution: SourceQueryAiAttribution | null;
    }): Promise<ApiExecuteSourceQueriesResults> {
        await this.throwIfComposeSqlRunnerDisabled(account);
        await this.throwIfCannotRunQueries(account, projectUuid, queries);

        const submitted = await this.submitQueries({
            account,
            projectUuid,
            queries,
            context,
            querySurface,
            parameters,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
            invalidateCache,
            plans: {},
            authority: REQUEST_AUTHORITY,
            aiAttribution,
        });
        return {
            queries: submitted.queries.map(
                ({ nodeId, sourceType, queryUuid }) => ({
                    nodeId,
                    sourceType,
                    queryUuid,
                }),
            ),
        };
    }

    /** The bound entry: runs exactly the binding's stored nodes; agent SQL rules and per-source switches still apply. */
    async submitComposerRun({
        account,
        projectUuid,
        binding,
        context,
        invalidateCache,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: Pick<
        SourceQueryExecutionContext,
        'userAttributeOverrides' | 'intrinsicUserAttributeOverrides'
    > & {
        account: Account;
        projectUuid: string;
        binding: ComposerRunBinding;
        context: ComposerBoundRunContext;
        invalidateCache: boolean;
    }): Promise<{ queries: InternalSourceQuerySubmission[] }> {
        binding.assertExecution(account, projectUuid);
        return this.submit({
            account,
            projectUuid,
            queries: binding.nodes,
            context,
            parameters: binding.parameters,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
            invalidateCache,
            plans: {},
            authority: { kind: 'composer', binding },
            aiAttribution: null,
        });
    }

    /**
     * The ungated submission: no feature flag, no ability check. For callers
     * inside the server that have already authorized what they submit, such
     * as a merge, and that may hand a duckdb node an execution plan by node
     * id. The public endpoint never reaches this directly.
     */
    async submitQueries(
        args: SubmitQueriesArgs & {
            authority: MergeRunAuthority;
        },
    ): Promise<{ queries: InternalSourceQuerySubmission[] }> {
        return this.submit(args);
    }

    private async submit({
        account,
        projectUuid,
        queries,
        context,
        querySurface,
        parameters,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
        invalidateCache,
        plans,
        authority,
        aiAttribution,
        accessAccount,
    }: SubmitQueriesArgs & {
        authority: QueryRunAuthority;
    }): Promise<{ queries: InternalSourceQuerySubmission[] }> {
        const ordered = this.validateQueries(queries, plans);
        QuerySourceService.assertPlansNameDuckdbNodes(ordered, plans);
        await this.throwIfSourcesDisabled(
            account,
            ordered.map(({ source }) => source),
        );
        if (
            ordered.some(({ source }) =>
                sourceRequiresRawSql(source.definition.sourceType),
            )
        ) {
            QuerySourceService.assertGrantSqlAccess(account, projectUuid);
        }
        if (
            ordered.some(
                ({ source }) =>
                    source.definition.sourceType === QuerySourceType.SQL ||
                    source.definition.sourceType === QuerySourceType.API,
            )
        ) {
            await this.assertAgentSqlAccess(account, projectUuid);
        }
        await this.throwIfCannotRunNativeQueries(
            accessAccount ?? account,
            projectUuid,
            ordered.map(({ query }) => query),
        );
        QuerySourceService.throwIfSourcesUnavailable(
            ordered.map(({ source }) => source),
        );

        const submission = ordered.map(({ nodeId, query }) => ({
            ...query,
            nodeId,
        }));
        await Promise.all(
            ordered.map(({ source, query }) =>
                source.validateQuery?.({
                    authority,
                    account,
                    projectUuid,
                    query,
                    submission,
                    querySurface,
                    parameters,
                    userAttributeOverrides,
                    intrinsicUserAttributeOverrides,
                    invalidateCache,
                }),
            ),
        );

        // nodeId -> queryUuid, grown as submissions happen so later queries'
        // node-id references resolve
        const resolvedReferences: Record<string, string> = Object.create(null);
        const submissions: InternalSourceQuerySubmission[] = [];
        for (const entry of ordered) {
            // eslint-disable-next-line no-await-in-loop -- dependency order: later submits need earlier queryUuids
            const { queryUuid, cacheHit } = await entry.source.submitQuery({
                authority,
                account,
                ...(accessAccount ? { accessAccount } : {}),
                projectUuid,
                context,
                querySurface,
                query: entry.query,
                submission,
                resolvedReferences: { ...resolvedReferences },
                parameters,
                userAttributeOverrides,
                intrinsicUserAttributeOverrides,
                invalidateCache,
                pivotConfiguration: entry.query.pivotConfiguration ?? null,
                dateZoom:
                    authority.kind === 'composer'
                        ? (getOwn(
                              authority.binding.dateZoomByNodeId,
                              entry.nodeId,
                          ) ?? null)
                        : null,
                plan: getOwn(plans, entry.nodeId) ?? null,
            });
            resolvedReferences[entry.nodeId] = queryUuid;
            submissions.push({
                nodeId: entry.nodeId,
                sourceType: entry.query.sourceType,
                queryUuid,
                cacheHit,
            });
        }

        this.trackSubmitted(
            account,
            projectUuid,
            context,
            aiAttribution,
            submissions,
        );
        return { queries: submissions };
    }

    private trackSubmitted(
        account: Account,
        projectUuid: string,
        context: QueryExecutionContext,
        aiAttribution: SourceQueryAiAttribution | null,
        submissions: InternalSourceQuerySubmission[],
    ): void {
        const { organizationUuid } = account.organization;
        if (!organizationUuid) return;
        const count = (sourceType: QuerySourceType) =>
            submissions.filter((s) => s.sourceType === sourceType).length;
        this.analytics.trackAccount(account, {
            event: 'query_sources.submitted',
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                context,
                aiAgentId: aiAttribution?.aiAgentUuid ?? null,
                threadId: aiAttribution?.threadUuid ?? null,
                promptId: aiAttribution?.promptUuid ?? null,
                nodeCount: submissions.length,
                semanticLayerNodeCount: count(QuerySourceType.SEMANTIC_LAYER),
                sqlNodeCount: count(QuerySourceType.SQL),
                duckdbNodeCount: count(QuerySourceType.DUCKDB),
                externalNodeCount: count(QuerySourceType.EXTERNAL),
                pythonNodeCount: count(QuerySourceType.PYTHON),
                apiNodeCount: count(QuerySourceType.API),
                mergeNodeCount: count(QuerySourceType.MERGE),
            },
        });
    }

    /** A plan on anything but a duckdb node is a caller bug, not a user error. */
    private static assertPlansNameDuckdbNodes(
        ordered: ValidatedQuery[],
        plans: Record<string, DuckdbQueryPlan>,
    ): void {
        const sourceTypeByNodeId = new Map(
            ordered.map((entry) => [entry.nodeId, entry.query.sourceType]),
        );
        Object.keys(plans).forEach((nodeId) => {
            if (sourceTypeByNodeId.get(nodeId) !== QuerySourceType.DUCKDB) {
                throw new UnexpectedServerError(
                    `Execution plan for "${nodeId}" does not name a ${QuerySourceType.DUCKDB} node`,
                );
            }
        });
    }

    /**
     * Batch status poll: the standard async query status for each uuid, from
     * query_history. Statuses are creator-scoped, like fetching results.
     */
    async getSourceQueryStatuses(
        account: Account,
        projectUuid: string,
        queryUuids: string[],
    ): Promise<ApiGetSourceQueryStatusResults> {
        if (queryUuids.length === 0) {
            throw new ParameterError('Provide at least one query uuid');
        }
        if (queryUuids.length > MAX_STATUS_QUERY_UUIDS) {
            throw new ParameterError(
                `Provide at most ${MAX_STATUS_QUERY_UUIDS} query uuids`,
            );
        }

        let composeSqlRunnerCheck: Promise<void> | null = null;
        const assertComposeSqlRunner = () =>
            (composeSqlRunnerCheck ??=
                this.throwIfComposeSqlRunnerDisabled(account));
        const connectionReader =
            account.authentication.type === 'oauth' &&
            account.authentication.agentConnectionGrant != null;
        const connectionChecks: (() => Promise<void>)[] = [];
        const statuses = await Promise.all(
            queryUuids.map(async (queryUuid) => {
                const queryHistory = await this.queryHistoryModel.get(
                    queryUuid,
                    projectUuid,
                    account,
                );
                const connection =
                    connectionReader || isConnectionProducedQuery(queryHistory);
                // A composer chart node is readable only while its reader can view the chart
                const stamped =
                    queryHistory.requestParameters?.composerChartSource !==
                    undefined;
                // Composer chart nodes are polled under the chart's own flag, checked at run
                if (!stamped) await assertComposeSqlRunner();
                const check =
                    connection || stamped
                        ? this.getAsyncQueryService?.()
                        : null;
                if ((connection || stamped) && !check)
                    throw new ForbiddenError();
                if (check) {
                    await check.assertCanReadStoredResults(
                        account,
                        projectUuid,
                        queryHistory,
                    );
                    connectionChecks.push(() =>
                        check.assertCanReadStoredResults(
                            account,
                            projectUuid,
                            queryHistory,
                        ),
                    );
                }
                const status = {
                    queryUuid: queryHistory.queryUuid,
                    status: queryHistory.status,
                    error: await personaliseStoredSharedSignInError({
                        account,
                        projectUuid,
                        error: queryHistory.error,
                        projectModel: this.projectModel,
                    }),
                    totalRowCount: queryHistory.totalRowCount,
                    warehouseExecutionTimeMs:
                        queryHistory.warehouseExecutionTimeMs,
                    columns:
                        queryHistory.status === QueryHistoryStatus.READY
                            ? queryHistory.columns
                            : null,
                    ...(queryHistory.status === QueryHistoryStatus.READY
                        ? toLiveResultNoticesMetadata(
                              queryHistory.liveResultNotices,
                          )
                        : {}),
                };
                return status;
            }),
        );
        if (connectionChecks.length > 0)
            await Promise.all(connectionChecks.map((check) => check()));

        return { statuses };
    }
}
