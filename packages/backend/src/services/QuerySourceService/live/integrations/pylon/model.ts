import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    TimeFrames,
} from '@lightdash/common';
import {
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    column,
    defineLiveCatalogModel,
    pickLiveFields,
    type LiveCatalog,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveModel,
    type LiveModelDimension,
} from '../../sdk';
import {
    pylonCustomFieldsMetadataSchema,
    scanPylonCustomFields,
    toPylonCustomFieldColumns,
    type PylonCustomFieldExplore,
} from './customFields';
import {
    getPylonCustomObjectMaxRows,
    pylonCustomObjectsMetadataSchema,
    scanPylonCustomObjects,
    toPylonCustomObjectTable,
} from './customObjects';
import { PYLON_MAX_PAGES } from './run';

/** Search takes a list of values per field, so "is" and "is not" take several. */
export const PYLON_VALUE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

export const PYLON_SET_FILTERS = [FilterOperator.NULL, FilterOperator.NOT_NULL];

export const PYLON_TEXT_FILTERS = [
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
];

export const PYLON_NUMBER_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.LESS_THAN,
];

export const PYLON_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    // Open-ended: the missing side is today or Pylon's first day
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

/**
 * Created time filters that are whole days at midnight: Pylon searches it by
 * creation day, so "after", "on or before", "equals" and "between" a moment
 * would split a day.
 */
export const PYLON_CREATED_TIME_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
];

const ISSUES_COLUMNS: LiveCatalogColumn[] = [
    column({
        vendorKey: 'number',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'title',
        type: DimensionType.STRING,
        filterOperators: PYLON_TEXT_FILTERS,
    }),
    column({
        vendorKey: 'link',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'state',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'type',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'source',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'account_name',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'account_id',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_SET_FILTERS],
    }),
    column({
        vendorKey: 'assignee_email',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_SET_FILTERS],
    }),
    column({
        vendorKey: 'team_id',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'tags',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'created_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
        // The day is its own grain, grouped with the coarser ones
        grain: { column: 'created_at', grain: TimeFrames.DAY },
    }),
    column({
        vendorKey: 'created_at_week',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'created_at', grain: TimeFrames.WEEK },
    }),
    column({
        vendorKey: 'created_at_month',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'created_at', grain: TimeFrames.MONTH },
    }),
    column({
        vendorKey: 'updated_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
        // The day is its own grain, grouped with the coarser ones
        grain: { column: 'updated_at', grain: TimeFrames.DAY },
    }),
    column({
        vendorKey: 'updated_at_week',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'updated_at', grain: TimeFrames.WEEK },
    }),
    column({
        vendorKey: 'updated_at_month',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'updated_at', grain: TimeFrames.MONTH },
    }),
    column({
        vendorKey: 'resolved_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
        // The day is its own grain, grouped with the coarser ones
        grain: { column: 'resolved_at', grain: TimeFrames.DAY },
    }),
    column({
        vendorKey: 'resolved_at_week',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'resolved_at', grain: TimeFrames.WEEK },
    }),
    column({
        vendorKey: 'resolved_at_month',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'resolved_at', grain: TimeFrames.MONTH },
    }),
    column({
        vendorKey: 'first_response_minutes',
        type: DimensionType.NUMBER,
        filterOperators: [
            FilterOperator.GREATER_THAN,
            FilterOperator.LESS_THAN,
        ],
    }),
    column({
        vendorKey: 'resolution_hours',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'touches',
        type: DimensionType.NUMBER,
        filterOperators: PYLON_NUMBER_FILTERS,
    }),
    column({
        vendorKey: 'csat_score',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'csat_comment',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'first_response_due',
        type: DimensionType.TIMESTAMP,
        filterOperators: [],
    }),
    column({
        vendorKey: 'first_response_breached',
        type: DimensionType.BOOLEAN,
        filterOperators: [],
    }),
    column({
        vendorKey: 'resolution_due',
        type: DimensionType.TIMESTAMP,
        filterOperators: [],
    }),
    column({
        vendorKey: 'resolution_breached',
        type: DimensionType.BOOLEAN,
        filterOperators: [],
    }),
    column({
        vendorKey: 'next_reply_due',
        type: DimensionType.TIMESTAMP,
        filterOperators: [],
    }),
    column({
        vendorKey: 'first_resolved_at',
        type: DimensionType.DATE,
        filterOperators: [],
    }),
    column({
        vendorKey: 'business_first_response_minutes',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'business_resolution_hours',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'created_time',
        type: DimensionType.TIMESTAMP,
        // Pylon searches by creation day: filters run as the Created range
        filterOperators: PYLON_CREATED_TIME_FILTERS,
    }),
    column({
        vendorKey: 'priority',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'linked_issue_sources',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'linked_issue_links',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
];

const ACCOUNTS_COLUMNS: LiveCatalogColumn[] = [
    column({
        vendorKey: 'id',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'name',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_TEXT_FILTERS],
    }),
    column({
        vendorKey: 'domain',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_TEXT_FILTERS],
    }),
    column({
        vendorKey: 'type',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'owner_email',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'tags',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'created_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
    }),
    column({
        vendorKey: 'last_customer_activity_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
    }),
    column({
        vendorKey: 'last_vendor_activity_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
    }),
];

const CONTACTS_COLUMNS: LiveCatalogColumn[] = [
    column({
        vendorKey: 'id',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'name',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_TEXT_FILTERS],
    }),
    column({
        vendorKey: 'email',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_TEXT_FILTERS],
    }),
    column({
        vendorKey: 'account_name',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'account_id',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'portal_role',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
];

const toTable = (
    name: string,
    columns: LiveCatalogColumn[],
    dateRange: LiveCatalogTable['dateRange'] = null,
): LiveCatalogTable => ({
    name,
    maxDimensions: null,
    maxMetrics: null,
    dateRange,
    incompatible: [],
    columns,
});

const ISSUES_TABLE = toTable('issues', ISSUES_COLUMNS, {
    column: 'created_at',
    defaultDays: 30,
});
const ACCOUNTS_TABLE = toTable('accounts', ACCOUNTS_COLUMNS);
const CONTACTS_TABLE = toTable('contacts', CONTACTS_COLUMNS);

/** What Pylon offers: issues, accounts and contacts, each read through its search. */
export const PYLON_CATALOG: LiveCatalog = {
    kind: 'records',
    tables: [ISSUES_TABLE, ACCOUNTS_TABLE, CONTACTS_TABLE],
};

const PYLON_ISSUES_MODEL: LiveDefaultModel = {
    name: 'issues',
    table: 'issues',
    label: 'Issues',
    description:
        'Support issues (conversations and tickets) in one Pylon workspace, one row per issue. Dates are in UTC.',
    aiHint: 'Read live from Pylon issue search, one row per issue; a query reads at most 9,999 issues. Without a date filter the query reads issues created in the last 30 days, ending today; a filter on Updated or Resolved reads every issue created up to its end instead. There are no metrics: count, sum or average by aggregating rows. Tags "is" keeps issues with any of the tags. Title filters match part of the title. SLA fields are empty when the issue has no SLA, and the resolution ones once it is resolved.',
    dimensions: [
        {
            column: 'number',
            label: 'Number',
            description: 'Issue number in the workspace.',
        },
        {
            column: 'title',
            label: 'Title',
            description: 'Title of the issue.',
            aiHint: 'Filters match part of the title.',
        },
        {
            column: 'link',
            label: 'Link',
            description: 'Link to the issue in Pylon.',
        },
        {
            column: 'state',
            label: 'State',
            description:
                'Status of the issue: new, waiting_on_you, waiting_on_customer, on_hold, closed, or a custom status.',
        },
        {
            column: 'type',
            label: 'Type',
            description: 'Whether the issue is a conversation or a ticket.',
        },
        {
            column: 'source',
            label: 'Source',
            description:
                'Where the issue came from, such as slack, email, chat_widget or manual.',
        },
        {
            column: 'account_name',
            label: 'Account',
            description: 'Name of the customer account the issue belongs to.',
        },
        {
            column: 'account_id',
            label: 'Account ID',
            description: 'Pylon ID of the customer account.',
        },
        {
            column: 'assignee_email',
            label: 'Assignee',
            description: 'Email of the teammate assigned to the issue.',
        },
        {
            column: 'team_id',
            label: 'Team ID',
            description: 'Pylon ID of the team the issue is routed to.',
        },
        {
            column: 'tags',
            label: 'Tags',
            description: 'Tags on the issue, separated by commas.',
            aiHint: '"Is" keeps issues with any of the tags.',
        },
        {
            column: 'created_at',
            label: 'Created',
            description: 'Day the issue was created, in UTC.',
            aiHint: 'Without a date filter the query reads issues created in the last 30 days, ending today.',
        },
        {
            column: 'created_at_week',
            label: 'Created week',
            description:
                'Week the issue was created, shown as its Monday, in UTC.',
            aiHint: 'Filter Created, not this field, to choose the weeks.',
        },
        {
            column: 'created_at_month',
            label: 'Created month',
            description:
                'Month the issue was created, shown as its first day, in UTC.',
            aiHint: 'Filter Created, not this field, to choose the months.',
        },
        {
            column: 'updated_at',
            label: 'Updated',
            description: 'Day the issue last changed, in UTC.',
        },
        {
            column: 'updated_at_week',
            label: 'Updated week',
            description:
                'Week the issue was last updated, shown as its Monday, in UTC.',
            aiHint: 'Filter Updated, not this field, to choose the weeks.',
        },
        {
            column: 'updated_at_month',
            label: 'Updated month',
            description:
                'Month the issue was last updated, shown as its first day, in UTC.',
            aiHint: 'Filter Updated, not this field, to choose the months.',
        },
        {
            column: 'resolved_at',
            label: 'Resolved',
            description: 'Day the issue was last resolved, in UTC.',
        },
        {
            column: 'resolved_at_week',
            label: 'Resolved week',
            description:
                'Week the issue was last resolved, shown as its Monday, in UTC.',
            aiHint: 'Filter Resolved, not this field, to choose the weeks.',
        },
        {
            column: 'resolved_at_month',
            label: 'Resolved month',
            description:
                'Month the issue was last resolved, shown as its first day, in UTC.',
            aiHint: 'Filter Resolved, not this field, to choose the months.',
        },
        {
            column: 'first_response_minutes',
            label: 'First response (minutes)',
            description:
                "Minutes from creation to the team's first reply. Empty until the team replies.",
        },
        {
            column: 'resolution_hours',
            label: 'Resolution time (hours)',
            description:
                'Hours from creation to resolution. Empty while the issue is open.',
        },
        {
            column: 'touches',
            label: 'Touches',
            description:
                'Number of touches: replies and actions by the team on the issue.',
        },
        {
            column: 'csat_score',
            label: 'CSAT score',
            description:
                'Satisfaction (CSAT) score the customer gave, if they answered the survey.',
        },
        {
            column: 'csat_comment',
            label: 'CSAT comment',
            description:
                'Comment the customer left with their CSAT score, if any.',
        },
        {
            column: 'first_response_due',
            label: 'First response due',
            description:
                "Deadline for the first response under the issue's SLA, in UTC. Empty without an SLA.",
        },
        {
            column: 'first_response_breached',
            label: 'First response breached',
            description:
                'Whether the first-response SLA was missed: the first reply came after the deadline, or none has come and the deadline has passed. Empty without an SLA.',
        },
        {
            column: 'resolution_due',
            label: 'Resolution due',
            description:
                "Deadline for resolution under the issue's SLA, in UTC. Empty without an SLA or once the issue is resolved.",
        },
        {
            column: 'resolution_breached',
            label: 'Resolution breached',
            description:
                'Whether an open issue is past its resolution deadline. Empty without an SLA or once the issue is resolved.',
        },
        {
            column: 'next_reply_due',
            label: 'Next reply due',
            description:
                "Deadline for the team's next reply under the issue's SLA, in UTC. Empty when there is none.",
        },
        {
            column: 'first_resolved_at',
            label: 'First resolved',
            description: 'Day the issue was first resolved, in UTC.',
            aiHint: 'Resolved is the last resolution; use this for first-time resolution.',
        },
        {
            column: 'business_first_response_minutes',
            label: 'First response (business minutes)',
            description:
                "Minutes from creation to the team's first reply, counting business hours only. Empty until the team replies.",
        },
        {
            column: 'business_resolution_hours',
            label: 'Resolution time (business hours)',
            description:
                'Hours from creation to resolution, counting business hours only. Empty while the issue is open.',
        },
        {
            column: 'created_time',
            label: 'Created time',
            description: 'Date and time the issue was created, in UTC.',
            aiHint: 'Filters on it run as the Created range, in whole UTC days: "in the last", "in the current", "on or after" or "before" a date. Prefer filtering Created.',
        },
        {
            column: 'priority',
            label: 'Priority',
            description:
                'Priority of the issue, from the workspace\'s "priority" custom field. Empty when the workspace has no such field.',
        },
        {
            column: 'linked_issue_sources',
            label: 'Linked issue sources',
            description:
                'Where the linked engineering issues live, such as linear or github, separated by commas.',
        },
        {
            column: 'linked_issue_links',
            label: 'Linked issue links',
            description:
                'Links to the linked engineering issues, separated by commas.',
        },
    ],
    metrics: [],
};

const PYLON_ACCOUNTS_MODEL: LiveDefaultModel = {
    name: 'accounts',
    table: 'accounts',
    label: 'Accounts',
    description:
        'Customer accounts in one Pylon workspace, one row per account.',
    aiHint: 'Read live from Pylon account search, one row per account; a query reads at most 9,999 accounts. No metrics: count rows to count accounts. Tags "is" keeps accounts with any of the tags. Dates are UTC days.',
    dimensions: [
        {
            column: 'id',
            label: 'Account ID',
            description: 'Pylon ID of the account.',
        },
        {
            column: 'name',
            label: 'Name',
            description: 'Name of the account.',
        },
        {
            column: 'domain',
            label: 'Domain',
            description: 'Primary domain of the account.',
        },
        {
            column: 'type',
            label: 'Type',
            description: 'Account type, such as customer.',
        },
        {
            column: 'owner_email',
            label: 'Owner',
            description: 'Email of the teammate who owns the account.',
        },
        {
            column: 'tags',
            label: 'Tags',
            description: 'Tags on the account, separated by commas.',
            aiHint: '"Is" keeps accounts with any of the tags.',
        },
        {
            column: 'created_at',
            label: 'Created',
            description: 'Day the account was created, in UTC.',
        },
        {
            column: 'last_customer_activity_at',
            label: 'Last customer activity',
            description: 'Day of the latest message from the customer, in UTC.',
        },
        {
            column: 'last_vendor_activity_at',
            label: 'Last team activity',
            description: 'Day of the latest message from your team, in UTC.',
        },
    ],
    metrics: [],
};

const PYLON_CONTACTS_MODEL: LiveDefaultModel = {
    name: 'contacts',
    table: 'contacts',
    label: 'Contacts',
    description:
        'Customer contacts in one Pylon workspace, one row per contact.',
    aiHint: 'Read live from Pylon contact search, one row per contact; a query reads at most 9,999 contacts. No metrics: count rows to count contacts.',
    dimensions: [
        {
            column: 'id',
            label: 'Contact ID',
            description: 'Pylon ID of the contact.',
        },
        {
            column: 'name',
            label: 'Name',
            description: 'Name of the contact.',
        },
        {
            column: 'email',
            label: 'Email',
            description: 'Email address of the contact.',
        },
        {
            column: 'account_name',
            label: 'Account',
            description: 'Name of the account the contact belongs to.',
        },
        {
            column: 'account_id',
            label: 'Account ID',
            description: 'Pylon ID of the account the contact belongs to.',
        },
        {
            column: 'portal_role',
            label: 'Portal role',
            description: "Contact's role in the customer portal.",
        },
    ],
    metrics: [],
};

/** Issues first: an integration's first explore is its main one. */
export const PYLON_MODELS = [
    PYLON_ISSUES_MODEL,
    PYLON_ACCOUNTS_MODEL,
    PYLON_CONTACTS_MODEL,
];

/** Each declared model with its table, which scanned custom fields extend. */
const DECLARED = [
    { table: ISSUES_TABLE, model: PYLON_ISSUES_MODEL },
    { table: ACCOUNTS_TABLE, model: PYLON_ACCOUNTS_MODEL },
    { table: CONTACTS_TABLE, model: PYLON_CONTACTS_MODEL },
];

export const PYLON_EXPLORES = buildLiveExploreDefinitions(
    PYLON_CATALOG,
    PYLON_MODELS,
);

export const [
    PYLON_ISSUES_EXPLORE,
    PYLON_ACCOUNTS_EXPLORE,
    PYLON_CONTACTS_EXPLORE,
] = PYLON_EXPLORES;

/** The columns every custom object record has, and their dimensions. */
const PYLON_CUSTOM_OBJECT_RECORD: {
    columns: LiveCatalogColumn[];
    dimensions: LiveModelDimension[];
} = {
    columns: [
        column({
            vendorKey: 'id',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'name',
            type: DimensionType.STRING,
            filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_TEXT_FILTERS],
        }),
        column({
            vendorKey: 'account_name',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'account_id',
            type: DimensionType.STRING,
            // Pylon may accept "is empty" on the account relation without applying it
            filterOperators: PYLON_VALUE_FILTERS,
        }),
        column({
            vendorKey: 'created_at',
            type: DimensionType.DATE,
            filterOperators: PYLON_DATE_FILTERS,
        }),
        column({
            vendorKey: 'updated_at',
            type: DimensionType.DATE,
            filterOperators: PYLON_DATE_FILTERS,
        }),
    ],
    dimensions: [
        {
            column: 'id',
            label: 'ID',
            description: 'Pylon ID of the record.',
        },
        {
            column: 'name',
            label: 'Name',
            description: 'Name of the record.',
        },
        {
            column: 'account_name',
            label: 'Account',
            description: 'Name of the customer account the record relates to.',
            aiHint: 'Filter Account ID, not this field, to choose accounts.',
        },
        {
            column: 'account_id',
            label: 'Account ID',
            description:
                'Pylon ID of the customer account the record relates to.',
        },
        {
            column: 'created_at',
            label: 'Created',
            description: 'Day the record was created, in UTC.',
        },
        {
            column: 'updated_at',
            label: 'Updated',
            description: 'Day the record last changed, in UTC.',
        },
    ],
};

/**
 * Issues, accounts and contacts with the workspace's custom fields, and an
 * explore per custom object type the source names: Pylon can't list those,
 * so a Refresh reads the named ones.
 */
export const pylonModel: LiveModel<ApiConnectorType.PYLON> =
    defineLiveCatalogModel({
        catalog: PYLON_CATALOG,
        models: PYLON_MODELS,
        // The custom fields of issues, accounts and contacts, then the named
        // custom object types
        scan: async ({ settings, runtime, previous }) => ({
            customFields: await scanPylonCustomFields(runtime),
            ...(await scanPylonCustomObjects({ settings, runtime, previous })),
        }),
        metadata: pylonCustomObjectsMetadataSchema.extend({
            // Absent from scans stored before custom fields were read
            customFields: pylonCustomFieldsMetadataSchema.catch({}),
        }),
        extend: ({ customObjects, customFields = {} }) => {
            const scanned = DECLARED.map(({ table, model }) => ({
                model,
                table,
                ...toPylonCustomFieldColumns(
                    model.name,
                    customFields[model.name as PylonCustomFieldExplore],
                    {
                        names: model.dimensions.map(
                            (field) => field.name ?? field.column,
                        ),
                        keys: table.columns.map(({ key }) => key),
                    },
                ),
            }));
            const custom = customObjects.map((customObject) =>
                toPylonCustomObjectTable(customObject, {
                    reservedNames: PYLON_MODELS.map(({ name }) => name),
                    maxRows: getPylonCustomObjectMaxRows(PYLON_MAX_PAGES),
                    record: PYLON_CUSTOM_OBJECT_RECORD,
                    customFieldFilters: PYLON_VALUE_FILTERS,
                }),
            );
            return {
                catalog: {
                    columns: Object.fromEntries(
                        scanned.map(({ table, columns }) => [
                            table.name,
                            columns,
                        ]),
                    ),
                    tables: custom.map(({ table }) => table),
                },
                fields: Object.fromEntries(
                    scanned.map(({ model, table, columns, dimensions }) => [
                        model.name,
                        pickLiveFields(
                            buildLiveExploreDefinition(
                                {
                                    ...table,
                                    columns: [...table.columns, ...columns],
                                },
                                {
                                    ...model,
                                    dimensions: [
                                        ...model.dimensions,
                                        ...dimensions,
                                    ],
                                },
                            ),
                        ),
                    ]),
                ),
                explores: custom.map(({ table, model }) =>
                    buildLiveExploreDefinition(table, model),
                ),
            };
        },
    });
