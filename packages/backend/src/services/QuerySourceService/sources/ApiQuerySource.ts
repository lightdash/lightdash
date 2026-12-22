import {
    assertRegisteredAccount,
    FeatureFlags,
    ParameterError,
    QuerySourceType,
    type Account,
    type ApiSourceQuery,
    type QueryExecutionContext,
    type QuerySourceDefinition,
    type QuerySourceSchema,
    type QuerySourceSchemaTable,
    type RegisteredAccount,
    type SourceQuery,
    type UserAttributeValueMap,
} from '@lightdash/common';
import type { AsyncQueryService } from '../../AsyncQueryService/AsyncQueryService';
import type { MeteredLiveSource } from '../live/calls';
import type {
    QuerySourceClient,
    ScanSchemaArgs,
    SourceQuerySubmissionResult,
    SubmitSourceQueryArgs,
} from '../types';
import { withoutDocumentAuthority } from './withoutDocumentAuthority';

/** Looks up an authorized live source; context bounds its rate-limit waits. */
export type LiveSourceResolver = (
    account: RegisteredAccount,
    projectUuid: string,
    connectionUuid: string,
    context: QueryExecutionContext,
    userAttributes?: UserAttributeValueMap,
    accessAccount?: Account,
) => Promise<MeteredLiveSource>;

/** Schema tables of the connections the caller may query, from their last scans. */
export type ApiSchemaTablesResolver = (
    account: RegisteredAccount,
    projectUuid: string,
) => Promise<QuerySourceSchemaTable[]>;

type ApiQuerySourceArguments = {
    asyncQueryService: Pick<AsyncQueryService, 'executeAsyncApiQuery'>;
    getLiveSource: LiveSourceResolver;
    listSchemaTables: ApiSchemaTablesResolver;
};

/**
 * Queries sent live to an external API at question time. Nothing is
 * ingested: each submission calls the API and its rows become the result.
 */
export class ApiQuerySource implements QuerySourceClient {
    readonly definition: QuerySourceDefinition = {
        sourceType: QuerySourceType.API,
        label: 'Live source (native, bypasses Lightdash permissions)',
        description:
            'Project admins only. A native query bypasses Lightdash permissions: explore access, field access and user attribute filters do not apply, so it reads whatever the live source\'s integration user can. A query sent live to an external API when the pipeline runs, through one of the project\'s API connections named by connectionUuid. A PostHog connection takes {"kind": "query", "query": "<HogQL>"}: HogQL is ClickHouse SQL over PostHog tables such as events, persons and sessions. Name every column with AS using letters, digits and underscores. Results are capped at limit rows and PostHog stops queries after 10 seconds. Api queries read no other results; join them with a referencing duckdb query.',
    };

    readonly supportsPivot = false;

    readonly requiredFeatureFlags: FeatureFlags[] = [];

    readonly unavailableReason: string | null = null;

    private readonly asyncQueryService: ApiQuerySourceArguments['asyncQueryService'];

    private readonly getLiveSource: LiveSourceResolver;

    private readonly listSchemaTables: ApiSchemaTablesResolver;

    constructor(args: ApiQuerySourceArguments) {
        this.asyncQueryService = args.asyncQueryService;
        this.getLiveSource = args.getLiveSource;
        this.listSchemaTables = args.listSchemaTables;
    }

    private static assertSourceQuery(query: SourceQuery): ApiSourceQuery {
        if (query.sourceType !== QuerySourceType.API) {
            throw new ParameterError(
                `Expected a ${QuerySourceType.API} query, got "${query.sourceType}"`,
            );
        }
        return query;
    }

    async scanSchema({
        account,
        projectUuid,
    }: ScanSchemaArgs): Promise<QuerySourceSchema> {
        assertRegisteredAccount(account);
        return {
            sourceType: QuerySourceType.API,
            tables: await this.listSchemaTables(account, projectUuid),
        };
    }

    // eslint-disable-next-line class-methods-use-this
    getQueryReferences(query: SourceQuery): string[] {
        ApiQuerySource.assertSourceQuery(query);
        return [];
    }

    async submitQuery({
        account,
        projectUuid,
        context,
        querySurface,
        query,
        parameters,
        userAttributeOverrides,
        invalidateCache,
        authority,
        accessAccount,
    }: SubmitSourceQueryArgs): Promise<SourceQuerySubmissionResult> {
        const sourceQuery = ApiQuerySource.assertSourceQuery(query);
        assertRegisteredAccount(account);
        const source = await this.getLiveSource(
            account,
            projectUuid,
            sourceQuery.connectionUuid,
            context,
            userAttributeOverrides,
            accessAccount ?? account,
        );
        const { queryUuid } = await this.asyncQueryService.executeAsyncApiQuery(
            {
                account,
                projectUuid,
                connectionUuid: sourceQuery.connectionUuid,
                source,
                payload: sourceQuery.payload,
                limit: sourceQuery.limit,
                parameters,
                invalidateCache,
                context,
                querySurface,
                authority: withoutDocumentAuthority(authority),
            },
        );
        return { queryUuid, cacheHit: false };
    }
}
