import { DimensionType, WarehouseQueryError } from '@lightdash/common';
import { type LiveQueryResult } from '../../query/run';
import {
    POSTHOG_EVENTS_QUERY,
    POSTHOG_MAX_SCANNED_PROPERTIES,
    POSTHOG_PROPERTY_KEYS_QUERY,
    scanPostHogSchema,
    toFailedScan,
    toPostHogPropertyColumns,
    toPostHogSchemaTable,
} from './catalog';

const now = new Date('2026-11-02T10:00:00Z');

const result = (
    rows: Record<string, unknown>[],
    hasMoreRows = false,
): LiveQueryResult => ({ columns: [], rows, hasMoreRows, bytesRead: null });

const eventsResult = result(
    [
        { event_name: '$pageview', event_count: 1200 },
        { event_name: 'signed_up', event_count: '40' },
        { event_name: null, event_count: 3 },
    ],
    true,
);

describe('scanPostHogSchema', () => {
    it('maps event counts and property keys from two HogQL calls', async () => {
        const runQuery = vi
            .fn()
            .mockResolvedValueOnce(eventsResult)
            .mockResolvedValueOnce(
                result([
                    { property_key: '$browser', occurrences: 900 },
                    { property_key: 'plan tier', occurrences: 12 },
                ]),
            );

        await expect(scanPostHogSchema(runQuery, () => now)).resolves.toEqual({
            status: 'ready',
            scannedAt: now,
            windowDays: 30,
            events: [
                { name: '$pageview', count: 1200 },
                { name: 'signed_up', count: 40 },
            ],
            eventsTruncated: true,
            propertyKeys: ['$browser', 'plan tier'],
        });
        expect(runQuery).toHaveBeenCalledTimes(2);
        expect(runQuery.mock.calls.map(([args]) => args.query)).toEqual([
            POSTHOG_EVENTS_QUERY,
            POSTHOG_PROPERTY_KEYS_QUERY,
        ]);
    });

    it('keeps the events when the property scan fails', async () => {
        const runQuery = vi
            .fn()
            .mockResolvedValueOnce(eventsResult)
            .mockRejectedValueOnce(new WarehouseQueryError('Unknown function'));

        const scan = await scanPostHogSchema(runQuery, () => now);

        expect(scan).toMatchObject({ status: 'ready', propertyKeys: null });
    });

    it('fails when the event scan fails', async () => {
        const runQuery = vi
            .fn()
            .mockRejectedValue(new WarehouseQueryError('Bad key'));

        await expect(scanPostHogSchema(runQuery)).rejects.toThrow('Bad key');
        expect(toFailedScan(new Error('Bad key'), () => now)).toEqual({
            status: 'failed',
            scannedAt: now,
            error: 'Bad key',
        });
    });
});

describe('toPostHogSchemaTable', () => {
    it('describes the busiest events and quotes property references', () => {
        const table = toPostHogSchemaTable(
            { connectionUuid: 'conn-1', name: 'Product analytics' },
            {
                status: 'ready',
                scannedAt: now,
                windowDays: 30,
                events: [
                    { name: '$pageview', count: 1200 },
                    { name: 'signed_up', count: 40 },
                ],
                eventsTruncated: false,
                propertyKeys: ['$browser', "plan's tier"],
            },
        );

        expect(table.reference).toBe('conn-1');
        expect(table.label).toBe('Product analytics');
        expect(table.description).toBe(
            'HogQL table "events" in PostHog. 2 event names seen in the last 30 days, busiest first: "$pageview" (1200), "signed_up" (40)',
        );
        expect(
            table.columns.map(({ reference, type }) => [reference, type]),
        ).toEqual([
            ['event', DimensionType.STRING],
            ['timestamp', DimensionType.TIMESTAMP],
            ['distinct_id', DimensionType.STRING],
            ['person_id', DimensionType.STRING],
            ['properties.$browser', DimensionType.STRING],
            ["properties['plan\\'s tier']", DimensionType.STRING],
        ]);
    });
});

describe('toPostHogPropertyColumns', () => {
    const results = (
        ...definitions: {
            name: string;
            property_type?: string | null;
            description?: string | null;
        }[]
    ) => ({ results: definitions });

    it('states event and person properties with their kind, label, description and type', () => {
        const columns = toPostHogPropertyColumns({
            event: results(
                { name: 'plan', property_type: 'String' },
                {
                    name: '$screen_width',
                    property_type: 'Numeric',
                    description: ' Width of the screen. ',
                },
                { name: 'is_trial', property_type: 'Boolean' },
            ),
            person: results({ name: 'email', property_type: null }),
        });
        expect(columns.map(({ filterOperators, ...column }) => column)).toEqual(
            [
                {
                    key: 'properties_plan',
                    vendorKey: 'properties.plan',
                    label: 'plan',
                    description: 'The plan event property, as sent to PostHog.',
                    vendorType: 'event',
                    type: DimensionType.STRING,
                    sql: '${TABLE}.properties.plan',
                },
                {
                    key: 'properties_screen_width',
                    vendorKey: 'properties.$screen_width',
                    label: '$screen_width',
                    description: 'Width of the screen.',
                    vendorType: 'event',
                    system: true,
                    type: DimensionType.NUMBER,
                    sql: 'toFloat(${TABLE}.properties.$screen_width)',
                },
                {
                    key: 'properties_is_trial',
                    vendorKey: 'properties.is_trial',
                    label: 'is_trial',
                    description:
                        'The is_trial event property, as sent to PostHog.',
                    vendorType: 'event',
                    type: DimensionType.BOOLEAN,
                    sql: '${TABLE}.properties.is_trial',
                },
                {
                    key: 'person_properties_email',
                    vendorKey: 'person.properties.email',
                    label: 'Person email',
                    description:
                        'The email person property, as sent to PostHog.',
                    vendorType: 'person',
                    type: DimensionType.STRING,
                    sql: '${TABLE}.person.properties.email',
                },
            ],
        );
    });

    it('keeps properties whose names read alike under unique keys, and skips covered and unquotable ones', () => {
        const columns = toPostHogPropertyColumns({
            event: results(
                { name: '$browser' },
                { name: 'plan' },
                { name: 'Plan' },
                { name: '$plan' },
                { name: "x') OR 1=1 --" },
                { name: 'with space' },
            ),
            person: results({ name: 'plan' }),
        });
        expect(columns.map(({ key, vendorKey }) => [key, vendorKey])).toEqual([
            ['properties_plan', 'properties.plan'],
            ['properties_plan_2', 'properties.Plan'],
            ['properties_plan_3', 'properties.$plan'],
            ['person_properties_plan', 'person.properties.plan'],
        ]);
    });

    it('caps each kind and ignores unreadable definitions', () => {
        const columns = toPostHogPropertyColumns({
            event: results(
                ...Array.from(
                    { length: POSTHOG_MAX_SCANNED_PROPERTIES + 5 },
                    (_, index) => ({ name: `p${index}` }),
                ),
            ),
            person: { detail: 'Not found' },
        });
        expect(columns).toHaveLength(POSTHOG_MAX_SCANNED_PROPERTIES);
    });
});
