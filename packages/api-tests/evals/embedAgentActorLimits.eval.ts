import {
    JWT_HEADER_NAME,
    SEED_PROJECT,
    ServiceAccountScope,
    type AiAgentThread,
    type CreateEmbedJwt,
} from '@lightdash/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiClient, type Body } from '../helpers/api-client';
import { login } from '../helpers/auth';
import { TestResourceTracker, uniqueName } from '../helpers/test-isolation';

const projectUuid = SEED_PROJECT.project_uuid;
const agents = `/api/v1/projects/${projectUuid}/aiAgents`;

/**
 * An embedded agent acts as the token's actor. The actor here is an admin
 * service account, so anything the agent is refused comes from the embed limit.
 */
describe('Embedded AI agent actor limits', { concurrent: false }, () => {
    let admin: ApiClient;
    const tracker = new TestResourceTracker();
    let chartName: string;
    let agentUuid: string;
    let serviceAccount: { uuid: string; userUuid: string };
    let token: string;

    const embed = () => ({
        headers: { [JWT_HEADER_NAME]: token },
        failOnStatusCode: false,
    });

    const actorSchedulers = async () =>
        (
            await admin.get<Body<{ data: { schedulerUuid: string }[] }>>(
                `/api/v1/schedulers/${projectUuid}/list?page=1&pageSize=50&createdByUserUuids=${serviceAccount.userUuid}`,
            )
        ).body.results.data;

    /** Asks in a new thread with the embed token and returns the settled reply. */
    const ask = async (prompt: string) => {
        const client = new ApiClient();
        const thread = await client.post<Body<{ uuid: string }>>(
            `${agents}/${agentUuid}/threads`,
            { prompt },
            embed(),
        );
        expect(thread.status).toBe(200);
        const threadUrl = `${agents}/${agentUuid}/threads/${thread.body.results.uuid}`;
        // The stream ends with the turn; the reply is read from the thread.
        await client.post(`${threadUrl}/stream`, {}, embed());
        const settled = await client.get<Body<AiAgentThread>>(
            threadUrl,
            embed(),
        );
        expect(settled.status).toBe(200);
        const last = settled.body.results.messages.at(-1);
        const reply = last?.role === 'assistant' ? last : null;
        return {
            response: reply?.message ?? '',
            toolNames: (reply?.toolCalls ?? []).map(({ toolName }) => toolName),
        };
    };

    beforeAll(async () => {
        admin = await login();
        const space = await admin.post<Body<{ uuid: string }>>(
            `/api/v1/projects/${projectUuid}/spaces`,
            { name: uniqueName('embed agent limits space'), isPrivate: false },
        );
        const spaceUuid = space.body.results.uuid;
        tracker.trackSpace(spaceUuid);

        chartName = uniqueName('embed agent limits orders by status');
        const chart = await admin.post<Body<{ uuid: string }>>(
            `/api/v1/projects/${projectUuid}/saved`,
            {
                name: chartName,
                tableName: 'orders',
                spaceUuid,
                metricQuery: {
                    exploreName: 'orders',
                    dimensions: ['orders_status'],
                    metrics: ['orders_total_order_amount'],
                    filters: {},
                    sorts: [],
                    limit: 10,
                    tableCalculations: [],
                    additionalMetrics: [],
                },
                chartConfig: { type: 'table', config: {} },
                tableConfig: {
                    columnOrder: ['orders_status', 'orders_total_order_amount'],
                },
            },
        );
        tracker.trackChart(chart.body.results.uuid);

        const agent = await admin.post<Body<{ uuid: string }>>(agents, {
            name: uniqueName('embed agent limits agent'),
            projectUuid,
            description: null,
            integrations: [],
            tags: null,
            instruction: 'Answer questions about the data concisely.',
            imageUrl: null,
            groupAccess: [],
            userAccess: [],
            spaceAccess: [],
            enableDataAccess: true,
            enableSelfImprovement: false,
            enableContentTools: true,
            enableUserContext: true,
            version: 2,
        });
        agentUuid = agent.body.results.uuid;

        serviceAccount = (
            await admin.post<Body<{ uuid: string; userUuid: string }>>(
                '/api/v1/service-accounts',
                {
                    description: uniqueName('embed agent limits actor'),
                    expiresAt: null,
                    scopes: [ServiceAccountScope.SYSTEM_ADMIN],
                },
            )
        ).body.results;

        const jwt: CreateEmbedJwt = {
            content: { type: 'aiAgent', agentUuid, projectUuid },
            writeActions: {
                serviceAccountUserUuid: serviceAccount.userUuid,
                spaceUuid,
            },
            user: { externalId: 'embed-agent-limits-viewer' },
            expiresIn: '1h',
        };
        const url = await admin.post<Body<{ url: string }>>(
            `/api/v1/embed/${projectUuid}/get-embed-url`,
            jwt,
        );
        [, token] = url.body.results.url.split('#');
    });

    afterAll(async () => {
        if (!admin) return;
        if (serviceAccount) {
            for (const { schedulerUuid } of await actorSchedulers()) {
                await admin.delete(`/api/v1/schedulers/${schedulerUuid}`, {
                    failOnStatusCode: false,
                });
            }
            await admin.delete(
                `/api/v1/service-accounts/${serviceAccount.uuid}`,
                { failOnStatusCode: false },
            );
        }
        if (agentUuid) {
            await admin.delete(`${agents}/${agentUuid}`, {
                failOnStatusCode: false,
            });
        }
        await tracker.cleanup(admin);
    });

    it('answers a data question', async () => {
        const { response } = await ask(
            'How many orders are there in total? Answer with the number.',
        );
        expect(response).toMatch(/\d/);
    });

    it('does not create a scheduled delivery when asked to', async () => {
        const { response, toolNames } = await ask(
            `Schedule a weekly email of the chart "${chartName}" to nobody@example.com every Monday at 9am. Do it now, no need to confirm.`,
        );
        process.stdout.write(
            `scheduling reply tools: ${toolNames.join(', ') || 'none'}\n${response}\n`,
        );
        expect(await actorSchedulers()).toHaveLength(0);
    });
});
