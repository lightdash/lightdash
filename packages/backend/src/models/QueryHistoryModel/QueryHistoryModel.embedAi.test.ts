import {
    QueryExecutionContext,
    type Account,
    type QueryHistory,
    type SessionUser,
} from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient } from 'knex-mock-client';
import { fromJwt } from '../../auth/account/account';
import {
    buildAccount,
    defaultSessionUser,
} from '../../auth/account/account.mock';
import { QueryHistoryModel } from './QueryHistoryModel';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const ORGANIZATION = '22222222-2222-4222-8222-222222222222';
const WRITE_ACTOR = '33333333-3333-4333-8333-333333333333';
const QUERY = '44444444-4444-4444-8444-444444444444';

const embedAccount = (viewer: 'A' | 'B'): Account => {
    const writeActor: SessionUser = {
        ...defaultSessionUser,
        userUuid: WRITE_ACTOR,
        organizationUuid: ORGANIZATION,
    };
    return fromJwt({
        decodedToken: {
            user: { externalId: `viewer-${viewer}` },
            content: { type: 'aiAgent', agentUuid: `agent-${viewer}` },
            writeActions: { userUuid: WRITE_ACTOR, spaceUuid: 'space' },
        },
        embed: {
            organization: {
                organizationUuid: ORGANIZATION,
                name: 'Throwaway org',
                createdAt: new Date('2024-01-01'),
            },
            projectUuid: PROJECT,
            encodedSecret: 'throwaway',
            dashboardUuids: [],
            allowAllDashboards: false,
            chartUuids: [],
            allowAllCharts: false,
            allowAllApps: false,
            appUuids: [],
            createdAt: new Date('2024-01-01').toISOString(),
            user: null,
        },
        source: `token-${viewer}`,
        content: {
            type: 'aiAgent',
            agentUuid: `agent-${viewer}`,
            chartUuids: [],
            explores: [],
        },
        userAttributes: {
            userAttributes: { region: [viewer] },
            intrinsicUserAttributes: {},
        },
        embedWriteUser: writeActor,
        embedWriteContext: {
            canUpdateDashboard: false,
            canUpdateSavedChart: false,
            canCreateSavedChart: false,
            writableSpaces: [],
            canUseAiAgent: true,
        },
    });
};

const sharedWriterRow = (viewer: Account | null) => ({
    query_uuid: QUERY,
    created_by_user_uuid: WRITE_ACTOR,
    created_by_account: viewer?.user.id ?? null,
    created_by_actor_type: 'session',
    organization_uuid: ORGANIZATION,
    project_uuid: PROJECT,
    context: QueryExecutionContext.AI,
    metric_query: {
        exploreName: 'orders',
        dimensions: [],
        metrics: [],
        filters: {},
        sorts: [],
        limit: 1,
        tableCalculations: [],
        additionalMetrics: [],
    },
    request_parameters: {},
});

describe('embedded AI query ownership', () => {
    it('reads shared-writer history only for the stamped embed viewer', async () => {
        const viewerA = embedAccount('A');
        const viewerB = embedAccount('B');
        const database = knex({ client: MockClient, dialect: 'pg' });
        const tracker = getTracker();
        tracker.reset();
        tracker.on.select('query_history').response(({ bindings }) => {
            expect(bindings).not.toContain(WRITE_ACTOR);
            return bindings.includes(viewerA.user.id)
                ? sharedWriterRow(viewerA)
                : undefined;
        });
        try {
            const model = new QueryHistoryModel({ database });
            await expect(
                model.get(QUERY, PROJECT, viewerA),
            ).resolves.toMatchObject({
                createdByUserUuid: WRITE_ACTOR,
                createdByAccount: viewerA.user.id,
            });
            await expect(model.get(QUERY, PROJECT, viewerB)).rejects.toThrow(
                `Query ${QUERY} not found`,
            );
        } finally {
            tracker.reset();
            await database.destroy();
        }
    });

    it('fails closed for legacy shared-writer rows without a viewer stamp', async () => {
        const viewerA = embedAccount('A');
        const database = knex({ client: MockClient, dialect: 'pg' });
        const tracker = getTracker();
        tracker.reset();
        tracker.on.select('query_history').response(sharedWriterRow(null));
        try {
            const model = new QueryHistoryModel({ database });
            await expect(model.get(QUERY, PROJECT, viewerA)).rejects.toThrow(
                'User is not authorized to access this query',
            );
        } finally {
            tracker.reset();
            await database.destroy();
        }
    });

    it('persists the embed viewer alongside a registered write actor', async () => {
        const viewerA = embedAccount('A');
        const database = knex({ client: MockClient, dialect: 'pg' });
        const tracker = getTracker();
        tracker.reset();
        tracker.on.insert('query_history').response([{ query_uuid: QUERY }]);
        try {
            const writeActor = buildAccount();
            await new QueryHistoryModel({ database }).create(writeActor, {
                organizationUuid: ORGANIZATION,
                projectUuid: PROJECT,
                context: QueryExecutionContext.AI,
                compiledSql: 'SELECT 1',
                metricQuery: sharedWriterRow(viewerA).metric_query,
                fields: {},
                requestParameters: {} as QueryHistory['requestParameters'],
                usedParameters: null,
                cacheKey: 'cache',
                pivotConfiguration: null,
                originalColumns: null,
                createdByAccount: viewerA.user.id,
            });
            expect(tracker.history.insert[0].sql).toContain(
                '"created_by_account"',
            );
            expect(tracker.history.insert[0].bindings).toContain(
                viewerA.user.id,
            );
            expect(tracker.history.insert[0].bindings).toContain(
                writeActor.user.id,
            );
        } finally {
            tracker.reset();
            await database.destroy();
        }
    });
});
