import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveModels,
} from '../../sdk';
import { HYDRA_TABLES } from './catalog';
import { HYDRA_RECORD_COUNT } from './objects';

const HYDRA_EVENTS_MODEL: LiveDefaultModel = {
    name: 'events',
    table: 'events',
    label: 'Events',
    description:
        "Sample product events (page views, sign-ups, adds to cart and purchases) over the last 90 days, from Lightdash's Hydra test integration. Dates are in UTC.",
    aiHint: 'Seeded test data. Without a Date filter the query reads the last 30 days. Unique users is a distinct count: summing rows counts a user once per row. Joins Users on User, Plan or Country.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'Day of the event, in UTC.',
            aiHint: 'Without a date filter the query reads the last 30 days.',
        },
        {
            column: 'date_week',
            label: 'Date week',
            description: 'Week of the event, shown as its Monday, in UTC.',
            aiHint: 'Filter Date, not this field, to choose the weeks.',
        },
        {
            column: 'date_month',
            label: 'Date month',
            description: 'Month of the event, shown as its first day, in UTC.',
            aiHint: 'Filter Date, not this field, to choose the months.',
        },
        {
            column: 'event_type',
            label: 'Event type',
            description:
                'Type of event: page_view, sign_up, add_to_cart or purchase.',
        },
        {
            column: 'user_id',
            label: 'User',
            description: 'User who sent the event.',
        },
        {
            column: 'country',
            label: 'Country',
            description: "Two-letter code of the user's country.",
        },
        {
            column: 'plan',
            label: 'Plan',
            description: "User's plan: free, pro or enterprise.",
        },
    ],
    metrics: [
        {
            column: 'event_count',
            label: 'Events',
            type: MetricType.COUNT,
            description: 'Number of events.',
        },
        {
            column: 'revenue',
            label: 'Revenue',
            type: MetricType.SUM,
            description: 'Revenue from purchases, in US dollars.',
        },
        {
            column: 'unique_users',
            label: 'Unique users',
            type: MetricType.COUNT_DISTINCT,
            description: 'Number of distinct users with at least one event.',
            aiHint: 'Distinct count: summing rows counts a user once per row.',
        },
    ],
};

const HYDRA_USERS_MODEL: LiveDefaultModel = {
    name: 'users',
    table: 'users',
    label: 'Users',
    description:
        "Sample users with their plan, country, sign-up date and seats, from Lightdash's Hydra test integration.",
    aiHint: 'Seeded test data. Joins Events on User, Plan or Country.',
    dimensions: [
        {
            column: 'user_id',
            label: 'User',
            description: 'User ID, as events name it.',
        },
        {
            column: 'plan',
            label: 'Plan',
            description: "User's plan: free, pro or enterprise.",
        },
        {
            column: 'country',
            label: 'Country',
            description: "Two-letter code of the user's country.",
        },
        {
            column: 'signup_date',
            label: 'Sign-up date',
            description: 'Day the user signed up, in UTC.',
        },
    ],
    metrics: [
        {
            column: 'user_count',
            label: 'Users',
            type: MetricType.COUNT,
            description: 'Number of users.',
        },
        {
            column: 'seats',
            label: 'Seats',
            type: MetricType.SUM,
            description: 'Number of seats the users pay for.',
        },
    ],
};

/** The default models over the declared tables, events first. */
export const HYDRA_MODELS = [HYDRA_EVENTS_MODEL, HYDRA_USERS_MODEL] as const;

export const [HYDRA_EVENTS_EXPLORE, HYDRA_USERS_EXPLORE] =
    buildLiveExploreDefinitions({ tables: HYDRA_TABLES }, HYDRA_MODELS);

export const HYDRA_EXPLORES = [
    HYDRA_EVENTS_EXPLORE,
    HYDRA_USERS_EXPLORE,
] as const;

/**
 * A workspace object's model: a dimension per field, named by the field's
 * id in lower case (`Amount__c` → `amount__c`), and the count of records.
 * It starts off, and the vendor's system fields start hidden.
 */
const toHydraObjectModel = (table: LiveCatalogTable): LiveDefaultModel => {
    const label = table.label ?? table.name;
    return {
        name: table.name,
        table: table.name,
        onByDefault: false,
        label,
        description: `Records of the ${label} object in Hydra's test workspace.`,
        aiHint: 'Seeded test data from a Hydra workspace object.',
        dimensions: table.columns
            .filter((col) => !col.regroup)
            .map((col) => ({
                name: col.vendorKey.toLowerCase(),
                column: col.key,
                label: col.label ?? col.key,
                description: `${col.label ?? col.key} of the record.`,
                ...(col.system ? { onByDefault: false } : {}),
            })),
        metrics: table.columns
            .filter((col) => col.regroup)
            .map((col) => ({
                name: HYDRA_RECORD_COUNT,
                column: col.key,
                label: 'Records',
                type: MetricType.COUNT,
                description: 'Number of records.',
            })),
    };
};

/** The events and users models, then one per object the workspace has. */
export const hydraModels: LiveModels = {
    declared: HYDRA_MODELS,
    toModel: toHydraObjectModel,
};
