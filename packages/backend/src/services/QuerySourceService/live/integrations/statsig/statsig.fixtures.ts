// Response bodies in the shapes of Statsig's Console API spec (20240601)

export const EXPERIMENT = {
    id: 'checkout_test',
    name: 'Checkout test',
    status: 'active',
    idType: 'userID',
    hypothesis: 'A shorter checkout sells more',
    description: '',
    team: 'Growth',
    tags: ['checkout', 'q4'],
    creatorName: 'Ada',
    createdTime: Date.UTC(2026, 9, 1, 15, 30),
    lastModifiedTime: Date.UTC(2026, 10, 2),
    startTime: Date.UTC(2026, 9, 5),
    controlGroupID: 'grp_control',
    targetingGateID: null,
    primaryMetrics: [
        { name: 'purchase', type: 'event_count' },
        { name: 'revenue', type: 'sum' },
    ],
    healthCheckStatus: 'PASSED',
    isStale: false,
    permalink: 'https://console.statsig.com/x/experiments/checkout_test',
    allocation: 50,
    duration: 14,
    groups: [
        { id: 'grp_control', name: 'Control', size: 50 },
        { id: 'grp_test', name: 'Short checkout', size: 50 },
    ],
};

export const GATE = {
    id: 'new_search',
    name: 'New search',
    description: 'Search v2',
    status: 'Launched',
    type: 'STALE',
    typeReason: 'STALE_PROBABLY_LAUNCHED',
    idType: 'userID',
    owner: { ownerID: 'u1', ownerType: 'USER', ownerName: 'Grace' },
    creatorName: 'Grace',
    team: null,
    tags: [],
    isEnabled: true,
    createdTime: Date.UTC(2025, 0, 10),
    lastModifiedTime: Date.UTC(2026, 5, 1),
    permalink: 'https://console.statsig.com/x/gates/new_search',
    checksPerHour: 1200,
};

export const metricResult = (overrides: Record<string, unknown>) => ({
    metricID: 'purchase::event_count',
    metricName: 'purchase',
    directionality: 'increase',
    error: null,
    absoluteChange: 0.02,
    confidenceInterval: { lower: 0.01, upper: 0.03 },
    percentChange: 4.1,
    percentConfidenceInterval: { lower: 1.2, upper: 7 },
    testMean: 0.51,
    controlMean: 0.49,
    testUnits: 1000,
    controlUnits: 990,
    pValue: 0.004,
    sequentialTestingPValue: 0.01,
    sprtDecision: 'alternative',
    sprtStatsigness: 'positive',
    relativeToplineImpact: 2,
    projectedRelativeToplineImpact: 4,
    ...overrides,
});

export const PULSE_RESULTS = {
    message: 'Pulse results read successfully.',
    data: {
        ds: '2026-11-26',
        controlGroupID: 'grp_control',
        comparisons: [
            {
                testGroupID: 'grp_test',
                primaryMetrics: [metricResult({})],
                secondaryMetrics: [
                    metricResult({
                        metricID: 'latency::mean',
                        metricName: 'latency',
                        directionality: 'decrease',
                        error: 'no_data',
                        percentChange: null,
                        confidenceInterval: null,
                    }),
                ],
                otherMetrics: [],
            },
        ],
    },
};

export const CUMULATIVE_EXPOSURES = {
    message: 'Cumulative exposures read successfully.',
    data: [
        {
            groupID: 'grp_control',
            groupName: 'Control',
            results: [
                { date: '2026-11-25', exposures: 100 },
                { date: '2026-11-26', exposures: 180 },
            ],
        },
        {
            groupID: 'grp_test',
            groupName: 'Short checkout',
            results: [{ date: '2026-11-25', exposures: 98 }],
        },
    ],
};

export const metricValue = (metricName: string, value: number) => ({
    value,
    unitType: 'userID',
    numerator: null,
    denominator: null,
    inputRows: 5000,
    metricName,
    metricType: 'user',
    displayName: metricName.toUpperCase(),
});

/** A page of a page-numbered list. */
export const page = (
    data: unknown[],
    { pageNumber = 1, hasNext = false } = {},
) => ({
    message: 'Listed successfully.',
    data,
    pagination: {
        itemsPerPage: 100,
        pageNumber,
        nextPage: hasNext ? `/console/v1/list?page=${pageNumber + 1}` : null,
        previousPage: null,
    },
});

export const DIMENSION_RESULTS = {
    message: 'Successfully loaded Pulse Metric Result',
    data: {
        ds: '2026-11-26',
        dimensionResults: [
            {
                dimension: '!statsig_topline',
                dimension_value: '!statsig_topline',
                metric: metricResult({}),
            },
            {
                dimension: 'country',
                dimension_value: 'US',
                metric: metricResult({ percentChange: 6.3, testUnits: 400 }),
            },
        ],
    },
};

export const GATE_RULES = {
    message: 'Gate rules read successfully.',
    data: [
        {
            rules: [
                { id: 'rule_staff', name: 'Staff', passPercentage: 100 },
                { id: 'rule_half', name: 'Half of paying', passPercentage: 50 },
            ],
        },
    ],
    pagination: { itemsPerPage: 100, pageNumber: 1, nextPage: null },
};

export const rulePulse = (metrics: unknown[]) => ({
    message: 'Successfully loaded Pulse Results',
    data: { ds: '2026-11-26', monitoringMetrics: metrics },
});

export const exposureCount = (ids: string[]) => ({
    message: 'Exposure count fetched successfully.',
    data: {
        gates: ids.map((id, index) => ({
            id,
            pastDay: index + 1,
            past7Days: (index + 1) * 7,
        })),
        experiments: [],
        dynamicConfigs: [],
    },
});

export const event = (eventName: string, userId: string, value = '') => ({
    id: `1796123184985||abc||${eventName}`,
    timestamp: '2026-11-26T11:06:24.985Z',
    event_name: eventName,
    user_id: userId,
    value,
    sdk_type: 'js-client',
    sdk_version: '4.0.0',
});

/** A page of the Logs Explorer, paged by cursor. */
export const eventsPage = (
    data: unknown[],
    nextCursor: string | null = null,
) => ({
    message: 'Logs listed successfully.',
    data,
    pagination: { next_cursor: nextCursor, has_more: nextCursor !== null },
});
