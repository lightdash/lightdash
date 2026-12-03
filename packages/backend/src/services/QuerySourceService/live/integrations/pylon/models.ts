import {
    buildLiveExploreDefinitions,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveModelDimension,
    type LiveModelFields,
    type LiveModels,
} from '../../sdk';
import { PYLON_TABLES } from './catalog';
import {
    readPylonCustomFieldSlug,
    toPylonCustomFieldName,
} from './customFields';
import {
    getPylonCustomObjectMaxRows,
    toPylonCustomObjectFieldName,
} from './customObjects';
import { PYLON_MAX_PAGES } from './run';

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

export const PYLON_EXPLORES = buildLiveExploreDefinitions(
    { tables: PYLON_TABLES },
    PYLON_MODELS,
);

export const [
    PYLON_ISSUES_EXPLORE,
    PYLON_ACCOUNTS_EXPLORE,
    PYLON_CONTACTS_EXPLORE,
] = PYLON_EXPLORES;

const MAX_LISTED_OPTIONS = 20;

/** The options a select field filters by, slug then label when they differ. */
const describeOptions = (
    options: NonNullable<LiveCatalogColumn['options']>,
) => {
    const listed = options
        .slice(0, MAX_LISTED_OPTIONS)
        .map(({ value, label }) =>
            value === label.trim() ? value : `${value} (${label.trim()})`,
        );
    const more = options.length - listed.length;
    return `Filter by option slug: ${listed.join(', ')}${
        more > 0 ? ` and ${more} more` : ''
    }.`;
};

/**
 * A dimension per custom field column a scan added to a declared table,
 * named after its slug, or prefixed when a field has that name, and
 * labelled and described as Pylon has it.
 */
const toPylonCustomFieldDimensions = ({
    model,
    columns,
}: {
    model: LiveDefaultModel;
    columns: LiveCatalogColumn[];
}): LiveModelFields => {
    const names = new Set(
        model.dimensions.map((field) => field.name ?? field.column),
    );
    return {
        dimensions: columns.flatMap((col): LiveModelDimension[] => {
            const slug = readPylonCustomFieldSlug(col.vendorKey);
            if (slug === null) return [];
            const name = toPylonCustomFieldName(slug, names);
            if (names.has(name)) return [];
            names.add(name);
            const label = col.label?.trim() || slug;
            const aiHint = [
                col.vendorType === 'multiselect'
                    ? 'Several values are joined with commas; "is" keeps records with any of them.'
                    : '',
                col.options ? describeOptions(col.options) : '',
            ]
                .filter(Boolean)
                .join(' ');
            return [
                {
                    name,
                    column: col.key,
                    label,
                    description:
                        col.description?.trim() ||
                        `The ${label} custom field in Pylon.`,
                    ...(aiHint ? { aiHint } : {}),
                },
            ];
        }),
    };
};

/** The dimensions over the columns every custom object record has. */
const CUSTOM_OBJECT_RECORD_DIMENSIONS: LiveModelDimension[] = [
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
        description: 'Pylon ID of the customer account the record relates to.',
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
];

/** "renewal_date" → "Renewal date". */
const toLabel = (slug: string) => {
    const words = slug.replace(/[_-]+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
};

const CUSTOM_OBJECT_FIELD_HINT =
    'Values are the text Pylon stores: select fields show option slugs, and several values are joined with commas.';

/**
 * A custom object type's model, labelled from its slug: the dimensions of
 * the fields every record has, then one per custom field column, named
 * after its slug.
 */
const toPylonCustomObjectModel = (
    table: LiveCatalogTable,
): LiveDefaultModel => {
    const label = toLabel(table.apiName ?? table.name);
    const maxRows = getPylonCustomObjectMaxRows(PYLON_MAX_PAGES);
    return {
        name: table.name,
        table: table.name,
        label,
        description: `${label} records in Pylon (a custom object type of the workspace), one row per record.`,
        aiHint: `Read live from Pylon custom object search, one row per record; a query reads at most ${maxRows.toLocaleString(
            'en-US',
        )} records. There are no metrics: count by aggregating rows. ${CUSTOM_OBJECT_FIELD_HINT} A custom field shows once a record carried it at a Refresh.`,
        dimensions: table.columns.flatMap((col): LiveModelDimension[] => {
            const slug = readPylonCustomFieldSlug(col.vendorKey);
            if (slug === null) {
                return CUSTOM_OBJECT_RECORD_DIMENSIONS.filter(
                    (field) => field.column === col.key,
                );
            }
            return [
                {
                    name: toPylonCustomObjectFieldName(slug),
                    column: col.key,
                    label: toLabel(slug),
                    description: `The ${slug} custom field in Pylon.`,
                    aiHint: CUSTOM_OBJECT_FIELD_HINT,
                },
            ];
        }),
        metrics: [],
    };
};

/**
 * Issues, accounts and contacts, each with a dimension per custom field of
 * the workspace, then a model per custom object type a Refresh read.
 */
export const pylonModels: LiveModels = {
    declared: PYLON_MODELS,
    toModel: toPylonCustomObjectModel,
    toFields: toPylonCustomFieldDimensions,
};
