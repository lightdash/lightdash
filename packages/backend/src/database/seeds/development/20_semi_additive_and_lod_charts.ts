/**
 * Seed file for semi-additive and level of detail metrics.
 * Charts query the `semantic_layer_examples` models of the demo dbt project,
 * whose rows and expected numbers come from other semantic layers' docs.
 */
import {
    ChartType,
    CreateDashboardChartTile,
    DashboardTileTypes,
    FilterOperator,
    generateSlug,
    SEED_ORG_1_ADMIN,
    SEED_PROJECT,
    type MetricQuery,
} from '@lightdash/common';
import { Knex } from 'knex';
import { v4 as uuidv4 } from 'uuid';
import { lightdashConfig } from '../../../config/lightdashConfig';
import { DashboardModel } from '../../../models/DashboardModel/DashboardModel';
import { SavedChartModel } from '../../../models/SavedChartModel';
import { SpaceModel } from '../../../models/SpaceModel';

const PARENT_SPACE_NAME = '[Test SQL Generation]';
const CHILD_SPACE_NAME = '[Semi-additive and level of detail]';
const DASHBOARD_NAME = 'Semi-additive and Level of Detail Tests Dashboard';

type ChartDefinition = {
    name: string;
    description: string;
    explore: string;
    dimensions: string[];
    metrics: string[];
    filters?: MetricQuery['filters'];
};

const CHARTS: ChartDefinition[] = [
    {
        name: '[Semi-additive] Closing balance by customer and year',
        description:
            'Closing balance uses the last snapshot date of each row: cust-001 in 2024 is 210, not the 910 sum of all snapshots.',
        explore: 'sl_bank_balances',
        dimensions: [
            'sl_bank_balances_customer_id',
            'sl_bank_balances_balance_date_year',
        ],
        metrics: [
            'sl_bank_balances_total_balance',
            'sl_bank_balances_closing_balance',
            'sl_bank_balances_opening_balance',
        ],
    },
    {
        name: '[Semi-additive] Last date vs latest balance of every account',
        description:
            'Closing balance drops accounts with no snapshot on the last date (2025 = 510). The group_by metric keeps every account (2025 = 1120).',
        explore: 'sl_bank_balances',
        dimensions: ['sl_bank_balances_balance_date_year'],
        metrics: [
            'sl_bank_balances_closing_balance',
            'sl_bank_balances_latest_balance',
            'sl_bank_balances_average_closing_balance',
            'sl_bank_balances_closing_balance_per_customer',
        ],
    },
    {
        name: '[Semi-additive] Month-end balances with a missing snapshot',
        description:
            'Account B has no row on the last day of February: closing balance is 150, latest balance of every account is 220.',
        explore: 'sl_daily_balances',
        dimensions: ['sl_daily_balances_balance_date_month'],
        metrics: [
            'sl_daily_balances_balance_naive',
            'sl_daily_balances_opening_balance',
            'sl_daily_balances_closing_balance',
            'sl_daily_balances_balance_last_per_account',
        ],
    },
    {
        name: '[Semi-additive] First balance of each week',
        description: 'position: first, grouped by week: 1500, 3000, 3250.',
        explore: 'sl_user_balances',
        dimensions: ['sl_user_balances_balance_date_week'],
        metrics: [
            'sl_user_balances_first_balance',
            'sl_user_balances_last_balance',
            'sl_user_balances_last_balance_per_user',
        ],
    },
    {
        name: '[Level of detail] Include: per-customer averages by region',
        description:
            'Orders and revenue are aggregated per customer, then averaged: North 3 orders / 650, South 2 orders / 400.',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region'],
        metrics: [
            'sl_lod_orders_order_count',
            'sl_lod_orders_average_orders_per_customer',
            'sl_lod_orders_average_revenue_per_customer',
        ],
    },
    {
        name: '[Level of detail] Fixed: region and overall totals per customer',
        description:
            'Fixed metrics ignore the customer dimension: orders in the region repeat (6 and 4) and overall revenue is 2100 on every row.',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_orders_customer_id', 'sl_lod_customers_region'],
        metrics: [
            'sl_lod_orders_total_revenue',
            'sl_lod_orders_orders_in_region',
            'sl_lod_orders_region_revenue',
            'sl_lod_orders_overall_revenue',
            'sl_lod_orders_share_of_overall_revenue',
        ],
    },
    {
        name: '[Level of detail] Exclude: share of category within region',
        description:
            'The denominator drops the category dimension: North Clothing is 500 of 1300 (38.5%).',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region', 'sl_lod_orders_category'],
        metrics: [
            'sl_lod_orders_total_revenue',
            'sl_lod_orders_revenue_all_categories',
            'sl_lod_orders_share_of_all_categories',
        ],
    },
    {
        name: '[Level of detail] Filters apply before fixed metrics',
        description:
            'Filtered to customer 1, the fixed region revenue is 1000, not the 1300 of the whole region. Tableau and Snowflake return 1300 here.',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region', 'sl_lod_orders_customer_id'],
        metrics: [
            'sl_lod_orders_region_revenue',
            'sl_lod_orders_revenue_all_customers',
        ],
        filters: {
            dimensions: {
                id: uuidv4(),
                and: [
                    {
                        id: uuidv4(),
                        target: { fieldId: 'sl_lod_orders_customer_id' },
                        operator: FilterOperator.EQUALS,
                        values: [1],
                    },
                ],
            },
        },
    },
];

async function getOrCreateSpaceByName(
    knex: Knex,
    spaceModel: SpaceModel,
    spaceName: string,
    userId: number,
    parentSpaceUuid: string | null,
): Promise<string> {
    const query = knex('spaces')
        .join('projects', 'spaces.project_id', 'projects.project_id')
        .where('spaces.name', spaceName)
        .where('projects.project_uuid', SEED_PROJECT.project_uuid);

    if (parentSpaceUuid) {
        void query.where('spaces.parent_space_uuid', parentSpaceUuid);
    } else {
        void query.whereNull('spaces.parent_space_uuid');
    }

    const existingSpace = await query.first();
    if (existingSpace) {
        return existingSpace.space_uuid;
    }

    const space = await spaceModel.createSpace(
        {
            name: spaceName,
            inheritParentPermissions: true,
            parentSpaceUuid,
        },
        { projectUuid: SEED_PROJECT.project_uuid, userId },
    );
    return space.uuid;
}

export async function seed(knex: Knex): Promise<void> {
    const savedChartModel = new SavedChartModel({
        database: knex,
        lightdashConfig,
    });
    const spaceModel = new SpaceModel({ database: knex });
    const dashboardModel = new DashboardModel({ database: knex });

    const [user] = await knex('users').where(
        'user_uuid',
        SEED_ORG_1_ADMIN.user_uuid,
    );
    if (!user) {
        throw new Error(`User ${SEED_ORG_1_ADMIN.user_uuid} not found`);
    }

    const parentSpaceUuid = await getOrCreateSpaceByName(
        knex,
        spaceModel,
        PARENT_SPACE_NAME,
        user.user_id,
        null,
    );
    const spaceUuid = await getOrCreateSpaceByName(
        knex,
        spaceModel,
        CHILD_SPACE_NAME,
        user.user_id,
        parentSpaceUuid,
    );

    const chartUuids: string[] = [];
    // Charts are created one at a time to keep their order stable.
    await CHARTS.reduce(async (previous, chart) => {
        await previous;
        const columns = [...chart.dimensions, ...chart.metrics];
        const created = await savedChartModel.create(
            SEED_PROJECT.project_uuid,
            SEED_ORG_1_ADMIN.user_uuid,
            {
                slug: generateSlug(chart.name),
                name: chart.name,
                description: chart.description,
                tableName: chart.explore,
                metricQuery: {
                    exploreName: chart.explore,
                    dimensions: chart.dimensions,
                    metrics: chart.metrics,
                    filters: chart.filters ?? {},
                    sorts: chart.dimensions.map((fieldId) => ({
                        fieldId,
                        descending: false,
                    })),
                    limit: 500,
                    tableCalculations: [],
                },
                chartConfig: { type: ChartType.TABLE, config: undefined },
                tableConfig: { columnOrder: columns },
                updatedByUser: {
                    userUuid: SEED_ORG_1_ADMIN.user_uuid,
                    firstName: SEED_ORG_1_ADMIN.first_name,
                    lastName: SEED_ORG_1_ADMIN.last_name,
                },
                spaceUuid,
            },
        );
        chartUuids.push(created.uuid);
    }, Promise.resolve());

    const TILE_WIDTH = 18;
    const TILE_HEIGHT = 6;
    const COLS = 2;
    const tiles: CreateDashboardChartTile[] = chartUuids.map(
        (savedChartUuid, index) => ({
            uuid: uuidv4(),
            x: (index % COLS) * TILE_WIDTH,
            y: Math.floor(index / COLS) * TILE_HEIGHT,
            w: TILE_WIDTH,
            h: TILE_HEIGHT,
            type: DashboardTileTypes.SAVED_CHART,
            tabUuid: undefined,
            properties: { savedChartUuid },
        }),
    );

    await dashboardModel.create(
        spaceUuid,
        {
            name: DASHBOARD_NAME,
            slug: generateSlug(DASHBOARD_NAME),
            description:
                'Semi-additive and level of detail metrics on the published examples of other semantic layers',
            tiles,
            tabs: [],
            filters: { dimensions: [], metrics: [], tableCalculations: [] },
        },
        { userUuid: SEED_ORG_1_ADMIN.user_uuid },
        SEED_PROJECT.project_uuid,
    );
}
