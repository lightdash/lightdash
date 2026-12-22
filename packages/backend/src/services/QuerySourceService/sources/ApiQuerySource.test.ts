import {
    ForbiddenError,
    ParameterError,
    QueryExecutionContext,
    QuerySourceType,
    type ApiSourceQuery,
} from '@lightdash/common';
import { buildAccount } from '../../../auth/account/account.mock';
import type { MeteredLiveSource } from '../live/calls';
import type { SubmitSourceQueryArgs } from '../types';
import { ApiQuerySource } from './ApiQuerySource';

const account = buildAccount();
const projectUuid = '11111111-1111-4111-8111-111111111111';
const hogql =
    'SELECT toStartOfWeek(timestamp) AS week, count(DISTINCT person_id) AS wau FROM events GROUP BY week';

const connectionUuid = '22222222-2222-4222-8222-222222222222';
const liveSource = {} as MeteredLiveSource;

const createSource = () => {
    const executeAsyncApiQuery = vi
        .fn()
        .mockResolvedValue({ queryUuid: 'api-query-uuid' });
    const getLiveSource = vi.fn().mockResolvedValue(liveSource);
    const listSchemaTables = vi.fn().mockResolvedValue([
        {
            reference: connectionUuid,
            label: 'PostHog',
            description: null,
            columns: [],
        },
    ]);
    return {
        source: new ApiQuerySource({
            asyncQueryService: { executeAsyncApiQuery },
            getLiveSource,
            listSchemaTables,
        }),
        executeAsyncApiQuery,
        getLiveSource,
        listSchemaTables,
    };
};

const apiQuery: ApiSourceQuery = {
    sourceType: QuerySourceType.API,
    nodeId: 'weekly_active_users',
    connectionUuid,
    payload: { kind: 'query', query: hogql },
    limit: 100,
};

const submitArgs = (query: ApiSourceQuery): SubmitSourceQueryArgs => ({
    account,
    projectUuid,
    context: QueryExecutionContext.AI,
    query,
    resolvedReferences: {},
    submission: [],
    parameters: {},
    userAttributeOverrides: {},
    intrinsicUserAttributeOverrides: null,
    invalidateCache: false,
    pivotConfiguration: null,
    plan: null,
    dateZoom: null,
    authority: { kind: 'request' },
});

describe('ApiQuerySource', () => {
    it('needs no feature flag and refuses pivots', () => {
        const { source } = createSource();
        expect(source.requiredFeatureFlags).toEqual([]);
        expect(source.supportsPivot).toBe(false);
    });

    it('reads no other results', () => {
        const { source } = createSource();
        expect(source.getQueryReferences(apiQuery)).toEqual([]);
    });

    it('refuses other source types', () => {
        const { source } = createSource();
        expect(() =>
            source.getQueryReferences({
                sourceType: QuerySourceType.SQL,
                sql: 'SELECT 1',
            }),
        ).toThrow(ParameterError);
    });

    it('scans the schema tables of the connections the caller may query', async () => {
        const { source, listSchemaTables } = createSource();
        await expect(
            source.scanSchema({ account, projectUuid }),
        ).resolves.toEqual({
            sourceType: QuerySourceType.API,
            tables: [
                {
                    reference: connectionUuid,
                    label: 'PostHog',
                    description: null,
                    columns: [],
                },
            ],
        });
        expect(listSchemaTables).toHaveBeenCalledWith(account, projectUuid);
    });

    it('submits the payload to the live source of the connection', async () => {
        const { source, executeAsyncApiQuery, getLiveSource } = createSource();

        const result = await source.submitQuery(submitArgs(apiQuery));

        expect(getLiveSource).toHaveBeenCalledExactlyOnceWith(
            account,
            projectUuid,
            connectionUuid,
            QueryExecutionContext.AI,
            {},
            account,
        );
        expect(result).toEqual({
            queryUuid: 'api-query-uuid',
            cacheHit: false,
        });
        expect(executeAsyncApiQuery).toHaveBeenCalledExactlyOnceWith({
            account,
            projectUuid,
            connectionUuid,
            source: liveSource,
            payload: { kind: 'query', query: hogql },
            limit: 100,
            parameters: {},
            invalidateCache: false,
            context: QueryExecutionContext.AI,
            querySurface: undefined,
            authority: { kind: 'request' },
        });
    });

    it('checks the viewer while executing as the embed writer', async () => {
        const { source, executeAsyncApiQuery, getLiveSource } = createSource();
        const viewer = {
            ...buildAccount(),
            user: { ...account.user, id: 'embed-viewer' },
        };
        const userAttributeOverrides = { tenant: ['viewer-tenant'] };

        await source.submitQuery({
            ...submitArgs(apiQuery),
            accessAccount: viewer,
            userAttributeOverrides,
        });

        expect(getLiveSource).toHaveBeenCalledExactlyOnceWith(
            account,
            projectUuid,
            connectionUuid,
            QueryExecutionContext.AI,
            userAttributeOverrides,
            viewer,
        );
        expect(executeAsyncApiQuery).toHaveBeenCalledWith(
            expect.objectContaining({ account }),
        );
    });

    it('does not run when the connection is refused', async () => {
        const { source, executeAsyncApiQuery, getLiveSource } = createSource();
        getLiveSource.mockRejectedValue(new ForbiddenError());

        await expect(source.submitQuery(submitArgs(apiQuery))).rejects.toThrow(
            ForbiddenError,
        );
        expect(executeAsyncApiQuery).not.toHaveBeenCalled();
    });
});
