import {
    ApiConnectorType,
    getStatsigCumulativeExposuresPath,
    getStatsigExperimentPath,
    getStatsigGateRulePulseResultsPath,
    getStatsigGateRulesPath,
    getStatsigPulseMetricResultPath,
    getStatsigPulseResultsPath,
    LIVE_INTEGRATION_CATALOG,
    ParameterError,
    STATSIG_ORIGIN,
    STATSIG_PATHS,
} from '@lightdash/common';
import { z } from 'zod';
import {
    formatTestCount,
    readRule,
    type LiveConnection,
    type LiveTestSummary,
} from '../../sdk';

const CATALOG = LIVE_INTEGRATION_CATALOG[ApiConnectorType.STATSIG];

/** The Console API version the integration was written against. */
export const STATSIG_API_VERSION = '20240601';

// The setup test lists one experiment; the page says how many there are
const testResponseSchema = z.object({
    data: z.array(z.unknown()),
    pagination: z
        .object({ totalItems: z.number().nullish() })
        .passthrough()
        .nullish(),
});

export const summarizeStatsigTest = (body: unknown): LiveTestSummary | null => {
    const parsed = testResponseSchema.safeParse(body);
    if (!parsed.success) return null;
    const total = parsed.data.pagination?.totalItems;
    return {
        summary: 'The Console API key reaches the Statsig project.',
        facts:
            typeof total === 'number'
                ? [{ label: 'Experiments', value: formatTestCount(total) }]
                : [],
    };
};

const ID = '{id}';
const RULE_ID = '{ruleId}';

export const statsigConnection: LiveConnection<ApiConnectorType.STATSIG> = {
    settings: CATALOG.settings,
    origins: [STATSIG_ORIGIN],
    // GET only reads, and only the paths the explores call: a Console API
    // key can also write, and reads overrides, reviews and audit logs.
    access: () => ({
        rules: [
            readRule('GET', STATSIG_PATHS.experiments, { exact: true }),
            readRule('GET', getStatsigExperimentPath(ID), { exact: true }),
            readRule('GET', getStatsigPulseResultsPath(ID), { exact: true }),
            readRule('GET', getStatsigCumulativeExposuresPath(ID), {
                exact: true,
            }),
            readRule('GET', getStatsigPulseMetricResultPath(ID), {
                exact: true,
            }),
            readRule('GET', STATSIG_PATHS.gates, { exact: true }),
            readRule('GET', getStatsigGateRulesPath(ID), { exact: true }),
            readRule('GET', getStatsigGateRulePulseResultsPath(ID, RULE_ID), {
                exact: true,
            }),
            readRule('GET', STATSIG_PATHS.exposureCount, { exact: true }),
            readRule('GET', STATSIG_PATHS.metricValues, { exact: true }),
            readRule('GET', STATSIG_PATHS.logs, { exact: true }),
        ],
        headers: { 'STATSIG-API-VERSION': STATSIG_API_VERSION },
    }),
    checkAuth: ({ type }) => {
        if (type !== 'api_key') {
            throw new ParameterError(
                'A Statsig live source signs in with a Console API key, sent in the STATSIG-API-KEY header.',
            );
        }
    },
    describeTarget: () =>
        "One Statsig project: its experiments and their Pulse results, results by dimension and exposures, its feature gates with their exposure counts and rule results, its metrics' daily values, and its recent events",
    summarizeTest: summarizeStatsigTest,
    testRequest: () => ({
        method: 'GET',
        path: STATSIG_PATHS.experiments,
        query: { limit: '1' },
        body: undefined,
    }),
};
