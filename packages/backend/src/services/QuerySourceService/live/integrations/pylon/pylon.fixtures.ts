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
