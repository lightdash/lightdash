// Synthetic fixtures only: never paste rows from a real Pylon workspace here.

/** A custom object record, shaped as Pylon's custom object search returns it. */
export const pylonCustomObject = (
    id: string,
    overrides: Record<string, unknown> = {},
) => ({
    id,
    type: 'renewals',
    name: `Renewal ${id}`,
    created_at: '2026-10-01T09:30:00Z',
    updated_at: '2026-11-02T10:00:00Z',
    custom_fields: {
        stage: { slug: 'stage', value: 'negotiation' },
        products: {
            slug: 'products',
            values: ['support_plus', 'analytics'],
        },
        'renewal-date': { slug: 'renewal-date', value: '2027-01-31' },
    },
    relations: [
        { object_id: 'contact-1', object_type: 'contact' },
        { object_id: 'acc-1', object_type: 'account' },
    ],
    ...overrides,
});

/** One page of custom object search results. */
export const pylonCustomObjectPage = (records: unknown[], cursor?: string) => ({
    data: records,
    ...(cursor ? { pagination: { cursor, has_next_page: true } } : {}),
    request_id: 'request',
});

/** Custom field definitions, shaped as Pylon's custom-fields API lists them. */
export const PYLON_ISSUE_CUSTOM_FIELDS = {
    data: [
        {
            id: 'cf-1',
            object_type: 'issue',
            slug: 'priority',
            label: 'Priority',
            type: 'select',
            select_metadata: {
                options: [
                    { slug: 'urgent', label: 'Urgent' },
                    { slug: 'high', label: 'High' },
                ],
            },
        },
        {
            id: 'cf-2',
            object_type: 'issue',
            slug: 'product_area',
            label: 'Product Area',
            description: 'The area(s) of the product this issue is about',
            type: 'multiselect',
            select_metadata: {
                options: [
                    { slug: 'charts', label: 'Charts' },
                    { slug: 'dashboards', label: 'Dashboards' },
                ],
            },
        },
        {
            id: 'cf-3',
            object_type: 'issue',
            slug: 'chat_widget.os',
            label: 'Operating System',
            type: 'text',
            is_read_only: true,
        },
        {
            id: 'cf-4',
            object_type: 'issue',
            slug: 'bot_replies',
            label: 'Bot replies',
            type: 'number',
        },
        {
            id: 'cf-5',
            object_type: 'issue',
            slug: 'escalated',
            label: 'Escalated',
            type: 'boolean',
        },
        {
            id: 'cf-6',
            object_type: 'issue',
            slug: 'last_bot_reply_at',
            label: 'Last bot reply',
            type: 'datetime',
        },
        // Named like a declared field, so it is prefixed
        {
            id: 'cf-7',
            object_type: 'issue',
            slug: 'title',
            label: 'Title (custom)',
            type: 'text',
        },
        // Not read
        {
            id: 'cf-8',
            object_type: 'issue',
            slug: 'signals',
            label: 'Signals',
            type: 'rollup_relationship',
        },
        {
            id: 'cf-9',
            object_type: 'issue',
            slug: 'bad slug',
            label: 'Bad',
            type: 'text',
        },
    ],
    request_id: 'request',
};

export const PYLON_ACCOUNT_CUSTOM_FIELDS = {
    data: [
        {
            id: 'cf-10',
            object_type: 'account',
            slug: 'attio.tier',
            label: 'Tier',
            type: 'select',
            select_metadata: {
                options: [{ slug: 'startup', label: 'Startup' }],
            },
        },
        {
            id: 'cf-11',
            object_type: 'account',
            slug: 'calendar.next_meeting_date',
            label: 'Next Meeting Date',
            type: 'date',
        },
    ],
    request_id: 'request',
};
