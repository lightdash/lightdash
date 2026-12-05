import {
    getDefaultExplorePrefix,
    ParameterError,
    type Explore,
} from '@lightdash/common';
import { buildLiveExplores } from './explores/build';
import { assertLiveQuery } from './explores/definition';
import {
    getLiveFieldEditKey,
    type LiveSourceFieldEdits,
} from './explores/fields';
import { answerBy, LIVE_SOURCES } from './explores/liveSources.fixtures';
import { getLiveSourceModels } from './explores/source';
import {
    salesforceRequestSchema,
    toSoql,
} from './integrations/salesforce/soql';
import { connectLiveSource } from './liveSource.mock';
import { getSingleLiveFetch, planLiveQuery } from './pipeline/plan';
import { getLiveIntegration } from './registry';
import { compileLiveSql, getLiveSqlTables } from './sqlRunner';

const CONNECTION_UUID = '5d1b7c4e-2a0f-4b8e-9f3d-6c2e1a7b9d40';

const buildExplores = async (fixture: string): Promise<Explore[]> => {
    const source = LIVE_SOURCES.find(({ name }) => name === fixture);
    if (!source) throw new Error(`No ${fixture} fixture`);
    const { connector } = source.apiSource;
    const integration = getLiveIntegration(connector);
    const metadata = integration.catalog.extend
        ? await connectLiveSource(
              integration,
              source.apiSource,
              answerBy(source.answers),
          ).scan()
        : null;
    const scan = metadata ? { at: '2026-01-01T00:00:00Z', metadata } : null;
    const fields: LiveSourceFieldEdits = Object.fromEntries(
        getLiveSourceModels(connector, { scan }).flatMap(
            ({ editModel, definition }) =>
                [...definition.dimensions, ...definition.metrics].map(
                    (each) => [
                        getLiveFieldEditKey(editModel, each.name),
                        { inUse: true, lastEdit: null },
                    ],
                ),
        ),
    );
    return buildLiveExplores({
        connectionUuid: CONNECTION_UUID,
        sourceName: getDefaultExplorePrefix(connector, source.name),
        name: source.name,
        apiSource: source.apiSource,
        state: { scan, fields, explores: {} },
        storedModels: {},
    });
};

const NOW = new Date('2026-11-23T12:00:00Z');

const findExplore = (explores: Explore[], name: string): Explore => {
    const explore = explores.find((each) => each.name === name);
    if (!explore) throw new Error(`No ${name} explore`);
    return explore;
};

/** What the vendor is sent for a SQL query, after the planner: the whole query, no local step. */
const toVendorQuery = (sql: string, explore: Explore, limit?: number) => {
    const metricQuery = compileLiveSql({ sql, explore, limit });
    assertLiveQuery(explore, metricQuery);
    const pipeline = planLiveQuery({
        explore,
        metricQuery,
        timezone: 'UTC',
        now: NOW,
    });
    expect(pipeline.compose.kind).toBe('pass_through');
    return { metricQuery, compiled: getSingleLiveFetch(pipeline).compiled };
};

const refusalOf = (run: () => unknown) => {
    try {
        run();
    } catch (e) {
        if (e instanceof ParameterError) {
            return { message: e.message, data: e.data };
        }
        throw e;
    }
    throw new Error('Expected a refusal');
};

describe('getLiveSqlTables', () => {
    it.each<[string, string[]]>([
        ['SELECT a FROM live.events', ['events']],
        ['SELECT a FROM LIVE.events e', ['events']],
        ['SELECT a FROM live.a, live.b', ['a', 'b']],
        ['SELECT a FROM (SELECT a FROM live.events) t', ['events']],
        ['SELECT a FROM analytics.events', []],
        ['SELECT a FROM events', []],
        ['SELECT a FROM {{ not sql }}', []],
    ])('%s reads %j', (sql, tables) => {
        expect(getLiveSqlTables(sql)).toEqual(tables);
    });
});

describe('SQL on SQL-kind live tables', async () => {
    const EVENTS = findExplore(
        await buildExplores('PostHog'),
        'posthog_events',
    );
    const salesforce = await buildExplores('Salesforce');
    const OPPORTUNITIES = findExplore(salesforce, 'salesforce_opportunities');
    const [REPORT] = await buildExplores('Google Analytics');

    it('runs a grouped PostHog query as HogQL', () => {
        const { metricQuery, compiled } = toVendorQuery(
            `SELECT posthog_events_event, posthog_events_event_count
             FROM live.posthog_events
             WHERE posthog_events_browser = 'Chrome'
             GROUP BY posthog_events_event
             ORDER BY posthog_events_event_count DESC
             LIMIT 10`,
            EVENTS,
        );

        expect(metricQuery).toMatchObject({
            exploreName: 'posthog_events',
            dimensions: ['posthog_events_event'],
            metrics: ['posthog_events_event_count'],
            sorts: [
                { fieldId: 'posthog_events_event_count', descending: true },
            ],
            limit: 10,
        });
        expect(Object.values(compiled.fieldIdsByColumn)).toEqual([
            'posthog_events_event',
            'posthog_events_event_count',
        ]);
        const hogql = String(compiled.query);
        expect(hogql).toContain('COUNT("posthog_events".uuid)');
        expect(hogql).toContain(
            `("posthog_events".properties.$browser) IN ('Chrome')`,
        );
        expect(hogql).toContain('GROUP BY 1');
        expect(hogql).toContain('ORDER BY c1 DESC');
    });

    it('runs a grouped Salesforce query as SOQL', () => {
        const { compiled } = toVendorQuery(
            `SELECT salesforce_opportunities_stage_name, salesforce_opportunities_count
             FROM live.salesforce_opportunities
             WHERE salesforce_opportunities_is_won = true
             GROUP BY salesforce_opportunities_stage_name`,
            OPPORTUNITIES,
        );

        expect(
            toSoql(
                salesforceRequestSchema.parse(
                    JSON.parse(String(compiled.query)),
                ),
                'Opportunity',
                2000,
            ).soql,
        ).toBe(
            'SELECT StageName c0, COUNT(Id) c1 FROM Opportunity WHERE IsWon = TRUE GROUP BY StageName LIMIT 2000',
        );
    });

    it('takes the smaller of the SQL limit and the runner limit', () => {
        const sql =
            'SELECT posthog_events_event FROM live.posthog_events LIMIT 50';
        expect(compileLiveSql({ sql, explore: EVENTS, limit: 10 }).limit).toBe(
            10,
        );
        expect(compileLiveSql({ sql, explore: EVENTS, limit: 100 }).limit).toBe(
            50,
        );
    });

    it.each<[string, string, string]>([
        [
            'a subquery',
            `SELECT salesforce_opportunities_stage_name FROM (
                SELECT salesforce_opportunities_stage_name FROM live.salesforce_opportunities
             ) deals GROUP BY salesforce_opportunities_stage_name`,
            "Can't run this SQL on Salesforce: FROM must reference an explore by name. Subqueries and function calls in FROM are not supported.",
        ],
        [
            'two tables',
            'SELECT salesforce_opportunities_stage_name FROM live.salesforce_opportunities, live.salesforce_accounts',
            "Can't run this SQL on Salesforce: Only one table is supported in FROM. Joins are defined in the explore itself.",
        ],
        [
            'a join',
            `SELECT salesforce_opportunities_stage_name FROM live.salesforce_opportunities o
             JOIN live.salesforce_accounts a ON o.salesforce_opportunities_account_id = a.salesforce_accounts_record_id`,
            "Can't run this SQL on Salesforce: JOINs are not supported. Joins are defined in the explore itself - joined table fields are available as columns.",
        ],
        [
            'a window function',
            'SELECT salesforce_opportunities_stage_name, ROW_NUMBER() OVER () FROM live.salesforce_opportunities',
            `Can't run this SQL on Salesforce: "row_number" isn't a column of Opportunities. Window functions and expressions over columns aren't supported on live tables.`,
        ],
        [
            'a column selected twice',
            'SELECT salesforce_opportunities_stage_name, salesforce_opportunities_stage_name FROM live.salesforce_opportunities',
            "Can't run this SQL on Salesforce: it selects salesforce_opportunities_stage_name twice. Select each column once.",
        ],
        [
            'a renamed column',
            'SELECT salesforce_opportunities_stage_name AS stage FROM live.salesforce_opportunities',
            `Can't run this SQL on Salesforce: "stage" renames salesforce_opportunities_stage_name. Live tables return each column under its column key, so select it without AS.`,
        ],
    ])('refuses %s, naming it', (_, sql, message) => {
        const refusal = refusalOf(() =>
            compileLiveSql({ sql, explore: OPPORTUNITIES, limit: undefined }),
        );
        expect(refusal.data).toMatchObject({
            liveSourceErrorCode: 'live_source.refused.sql',
        });
        expect(refusal.message).toBe(message);
    });

    it('refuses a Reports table, whose grain comes from the report', () => {
        expect(
            refusalOf(() =>
                compileLiveSql({
                    sql: `SELECT ${REPORT.name}_sessions FROM live.${REPORT.name}`,
                    explore: REPORT,
                    limit: undefined,
                }),
            ).message,
        ).toBe(
            `Google Analytics tables can't be queried in SQL yet. Query ${REPORT.label} from the explorer.`,
        );
    });

    it('reads COUNT(*) as the table Count', () => {
        const { metricQuery, compiled } = toVendorQuery(
            `SELECT salesforce_opportunities_stage_name, COUNT(*)
             FROM live.salesforce_opportunities
             GROUP BY salesforce_opportunities_stage_name
             ORDER BY 2 DESC`,
            OPPORTUNITIES,
        );

        expect(metricQuery).toMatchObject({
            metrics: ['salesforce_opportunities_count'],
            additionalMetrics: [],
            sorts: [
                { fieldId: 'salesforce_opportunities_count', descending: true },
            ],
        });

        expect(
            toSoql(
                salesforceRequestSchema.parse(
                    JSON.parse(String(compiled.query)),
                ),
                'Opportunity',
                2000,
            ).soql,
        ).toBe(
            'SELECT StageName c0, COUNT(Id) c1 FROM Opportunity GROUP BY StageName ORDER BY COUNT(Id) DESC NULLS LAST LIMIT 2000',
        );
    });
});

describe('SQL on Records live tables', async () => {
    const DEALS = findExplore(await buildExplores('HubSpot'), 'hubspot_deals');

    it('fetches records with the filters HubSpot applies, then groups and counts them locally', () => {
        const sql = `SELECT hubspot_deals_dealstage, COUNT(*)
             FROM live.hubspot_deals
             WHERE hubspot_deals_created_at > '2026-01-01'
             GROUP BY hubspot_deals_dealstage`;
        const metricQuery = compileLiveSql({
            sql,
            explore: DEALS,
            limit: undefined,
        });
        assertLiveQuery(DEALS, metricQuery);
        const pipeline = planLiveQuery({
            explore: DEALS,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });

        expect(metricQuery.metrics).toEqual(['hubspot_deals_count']);
        expect(pipeline.compose.kind).toBe('regroup');
        expect(
            JSON.parse(String(getSingleLiveFetch(pipeline).compiled.query)),
        ).toMatchObject({
            kind: 'records',
            object: 'deals',
            columns: [
                { name: 'dealstage', type: 'string' },
                { name: 'id', type: 'string' },
            ],
            filters: [
                {
                    propertyName: 'createdAt',
                    operator: 'GTE',
                    value: String(Date.parse('2026-01-02T00:00:00Z')),
                },
            ],
        });
    });

    it('refuses a total HubSpot has no metric for, naming it', () => {
        const refusal = refusalOf(() =>
            compileLiveSql({
                sql: 'SELECT hubspot_deals_dealstage, SUM(hubspot_deals_amount) FROM live.hubspot_deals GROUP BY 1',
                explore: DEALS,
                limit: undefined,
            }),
        );

        expect(refusal.data).toMatchObject({
            liveSourceErrorCode: 'live_source.refused.sql',
        });
        expect(refusal.message).toBe(
            "Can't run this SQL on HubSpot: SUM(amount) isn't a metric of Deals, and HubSpot can't compute it in SQL. Select one of its metrics, or add SUM(amount) to its model as a metric.",
        );
    });
});
