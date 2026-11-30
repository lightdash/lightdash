/**
 * Responses shaped like HubSpot's documented CRM v3 APIs: the deal
 * properties list and a deals search page.
 */
export const HUBSPOT_DEAL_PROPERTIES = {
    results: [
        {
            name: 'dealname',
            label: 'Deal Name',
            type: 'string',
            fieldType: 'text',
            description: 'The name given to this deal',
            hidden: false,
        },
        {
            name: 'amount',
            label: 'Amount',
            type: 'number',
            fieldType: 'number',
            description: '',
            hidden: false,
        },
        {
            name: 'dealstage',
            label: 'Deal Stage',
            type: 'enumeration',
            fieldType: 'radio',
            description: '',
            hidden: false,
            options: [
                {
                    label: 'Appointment Scheduled',
                    value: 'appointmentscheduled',
                },
                { label: 'Closed Won', value: 'closedwon' },
            ],
        },
        {
            name: 'closedate',
            label: 'Close Date',
            type: 'datetime',
            fieldType: 'date',
            hidden: false,
        },
        {
            name: 'contract_date',
            label: 'Contract date',
            type: 'date',
            fieldType: 'date',
            hidden: false,
        },
        {
            name: 'deal_tags',
            label: 'Tags',
            type: 'enumeration',
            fieldType: 'checkbox',
            hidden: false,
            options: [],
        },
        {
            name: 'hs_is_closed_won',
            label: 'Is Closed Won',
            type: 'bool',
            fieldType: 'booleancheckbox',
            hidden: false,
        },
        {
            name: 'hs_analytics_latest_source_data_1',
            label: 'Latest Source Data 1',
            type: 'string',
            fieldType: 'text',
            hidden: false,
        },
        {
            name: 'count',
            label: 'Count',
            type: 'number',
            fieldType: 'number',
            hidden: false,
        },
        // Read by the declared fields
        { name: 'hs_object_id', label: 'Record ID', type: 'number' },
        { name: 'createdate', label: 'Create Date', type: 'datetime' },
        {
            name: 'hs_lastmodifieddate',
            label: 'Last Modified Date',
            type: 'datetime',
        },
        // Left out: hidden, a type Lightdash doesn't read
        {
            name: 'hs_secret',
            label: 'Secret',
            type: 'string',
            hidden: true,
        },
        { name: 'deal_geo', label: 'Geo', type: 'object_coordinates' },
    ],
};

export const hubspotDeal = (id: string) => ({
    id,
    properties: {
        hs_object_id: id,
        dealname: `Deal ${id}`,
        amount: '1500.5',
        dealstage: 'closedwon',
        closedate: '2026-10-31T12:00:00Z',
        contract_date: '2026-10-01',
        hs_is_closed_won: 'true',
        deal_tags: null,
    },
    createdAt: '2026-09-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    archived: false,
});

export const hubspotSearchPage = (
    deals: unknown[],
    total: number,
    after?: string,
) => ({
    total,
    results: deals,
    ...(after
        ? {
              paging: {
                  next: {
                      after,
                      link: `https://api.hubapi.com/crm/v3/objects/deals/search?after=${after}`,
                  },
              },
          }
        : {}),
});

/** Shaped like HubSpot's documented CRM v3 pipelines responses. */
export const HUBSPOT_DEAL_PIPELINES = {
    results: [
        {
            id: 'renewals',
            label: 'Renewals',
            displayOrder: 1,
            archived: false,
            stages: [
                {
                    id: '1001',
                    label: 'Renewal won',
                    displayOrder: 0,
                    metadata: { isClosed: 'true', probability: '1.0' },
                    archived: false,
                },
            ],
        },
        {
            id: 'default',
            label: 'Sales Pipeline',
            displayOrder: 0,
            archived: false,
            stages: [
                {
                    id: 'closedwon',
                    label: 'Closed Won',
                    displayOrder: 1,
                    metadata: { isClosed: 'true', probability: '1.0' },
                    archived: false,
                },
                {
                    id: 'appointmentscheduled',
                    label: 'Appointment Scheduled',
                    displayOrder: 0,
                    metadata: { isClosed: 'false', probability: '0.2' },
                    archived: false,
                },
            ],
        },
    ],
};

export const HUBSPOT_TICKET_PIPELINES = {
    results: [
        {
            id: '0',
            label: 'Support Pipeline',
            displayOrder: 0,
            archived: false,
            stages: [
                {
                    id: '1',
                    label: 'New',
                    displayOrder: 0,
                    metadata: { ticketState: 'OPEN' },
                    archived: false,
                },
                {
                    id: '4',
                    label: 'Closed',
                    displayOrder: 3,
                    metadata: { ticketState: 'CLOSED' },
                    archived: false,
                },
            ],
        },
    ],
};

/** Owner and team properties as HubSpot lists them: no options, just IDs. */
export const HUBSPOT_OWNER_PROPERTIES = {
    results: [
        {
            name: 'hubspot_owner_id',
            label: 'Deal owner',
            type: 'enumeration',
            fieldType: 'select',
            description: 'User the deal is assigned to.',
            hidden: false,
            options: [],
            externalOptions: true,
            referencedObjectType: 'OWNER',
        },
        {
            name: 'account_manager',
            label: 'Account manager',
            type: 'enumeration',
            fieldType: 'select',
            hidden: false,
            options: [],
            externalOptions: true,
            referencedObjectType: 'OWNER',
        },
        {
            name: 'hubspot_team_id',
            label: 'HubSpot Team',
            type: 'enumeration',
            fieldType: 'select',
            hidden: false,
            options: [],
        },
    ],
};

/** Owners as /crm/v3/owners returns them, active then archived. */
export const HUBSPOT_OWNERS = [
    {
        id: '101',
        email: 'ada@example.com',
        type: 'PERSON',
        firstName: 'Ada',
        lastName: 'Lovelace',
        userId: 9001,
        archived: false,
        teams: [{ id: '7', name: 'Sales', primary: true }],
    },
    {
        id: '102',
        email: 'alex.one@example.com',
        firstName: 'Alex',
        lastName: 'Kim',
        archived: false,
        teams: [],
    },
    {
        id: '103',
        email: 'alex.two@example.com',
        firstName: 'Alex',
        lastName: 'Kim',
        archived: false,
    },
    { id: '104', email: 'noname@example.com', firstName: '', lastName: '' },
    {
        id: '105',
        email: 'grace@example.com',
        firstName: 'Grace',
        lastName: 'Hopper',
        userId: null,
        userIdIncludingInactive: 9005,
        archived: true,
        teams: [{ id: '8', name: 'Support', primary: true }],
    },
];

/** The account's custom object schemas: one live, one archived. */
export const HUBSPOT_CUSTOM_OBJECT_SCHEMAS = {
    results: [
        {
            objectTypeId: '2-123456',
            name: 'subscriptions',
            fullyQualifiedName: 'p_subscriptions',
            labels: { singular: 'Subscription', plural: 'Subscriptions' },
            archived: false,
            properties: [
                {
                    name: 'plan',
                    label: 'Plan',
                    type: 'enumeration',
                    fieldType: 'select',
                    description: 'The plan the customer pays for',
                    options: [{ label: 'Pro', value: 'pro' }],
                },
                {
                    name: 'seats',
                    label: 'Seats',
                    type: 'number',
                    fieldType: 'number',
                    description: '',
                },
                {
                    name: 'hs_merged_object_ids',
                    label: 'Merged record IDs',
                    type: 'enumeration',
                    fieldType: 'checkbox',
                },
                {
                    name: 'hs_object_id',
                    label: 'Record ID',
                    type: 'number',
                    fieldType: 'number',
                },
                {
                    name: 'secret_note',
                    label: 'Secret note',
                    type: 'string',
                    fieldType: 'text',
                    hidden: true,
                },
            ],
        },
        {
            objectTypeId: '2-999',
            name: 'old_things',
            labels: { singular: 'Old thing', plural: 'Old things' },
            archived: true,
            properties: [],
        },
    ],
};
