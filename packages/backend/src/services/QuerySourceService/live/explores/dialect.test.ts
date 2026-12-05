import {
    getDefaultExplorePrefix,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { connectLiveSource } from '../liveSource.mock';
import { planLiveQuery } from '../pipeline/plan';
import { getLiveIntegration } from '../registry';
import { buildLiveExplores, compileLiveMetricQuery } from './build';
import { getLiveFieldEditKey, type LiveSourceFieldEdits } from './fields';
import { answerBy, LIVE_SOURCES } from './liveSources.fixtures';
import { getLiveSourceModels } from './source';
import { type LiveSourceStoredModels } from './stored';
import { renderLiveSourceModels } from './yaml';

const CONNECTION_UUID = '03386598-7a51-45b2-b1f9-5ef55bd09016';
const NOW = new Date('2026-12-05T12:00:00Z');

const findSource = (name: string) => {
    const source = LIVE_SOURCES.find((each) => each.name === name);
    if (!source) throw new Error(`No ${name} fixture`);
    return source;
};

/** A refreshed source with every field in use and its generated YAML stored, edited. */
const buildWithYaml = async (
    name: string,
    edit: (yaml: string) => string,
): Promise<Explore[]> => {
    const source = findSource(name);
    const { apiSource } = source;
    const sourceName = getDefaultExplorePrefix(apiSource.connector, name);
    const metadata = await connectLiveSource(
        getLiveIntegration(apiSource.connector),
        apiSource,
        answerBy(source.answers),
    ).scan();
    const scan = { at: '2026-01-01T00:00:00Z', metadata };
    const fields: LiveSourceFieldEdits = Object.fromEntries(
        getLiveSourceModels(apiSource.connector, { scan }).flatMap(
            ({ editModel, definition }) =>
                [...definition.dimensions, ...definition.metrics].map(
                    (field) => [
                        getLiveFieldEditKey(editModel, field.name),
                        { inUse: true, lastEdit: null },
                    ],
                ),
        ),
    );
    const state = { scan, fields, explores: {}, aiHint: null };
    const [first] = renderLiveSourceModels({
        connector: apiSource.connector,
        sourceName,
        state,
    });
    const stored: LiveSourceStoredModels = {
        [first.model]: { yaml: edit(first.yaml), lastEdit: null },
    };
    return buildLiveExplores({
        connectionUuid: CONNECTION_UUID,
        sourceName,
        name,
        apiSource,
        state,
        storedModels: stored,
    });
};

const withMetrics = (yaml: string, metrics: string) =>
    yaml.includes('\nmetrics:\n')
        ? yaml.replace(/\nmetrics:\n/, `\nmetrics:\n${metrics}`)
        : `${yaml.trimEnd()}\nmetrics:\n${metrics}`;

const withDimension = (yaml: string, dimension: string) =>
    yaml.replace(/\ndimensions:\n/, `\ndimensions:\n${dimension}`);

const HOGQL_DIMENSION = [
    '  - name: browser_family',
    '    type: string',
    '    dialect: hogql',
    '    sql: lower(properties.$browser)',
    '',
].join('\n');

const HOGQL_METRIC = [
    '  p90_session_seconds:',
    '    type: number',
    '    dialect: hogql',
    '    sql: quantile(0.9)(toFloat(properties.$session_duration))',
    '',
].join('\n');

const query = (
    explore: Explore,
    dimensions: string[],
    metrics: string[],
): MetricQuery => ({
    exploreName: explore.name,
    dimensions: dimensions.map((name) => `${explore.name}_${name}`),
    metrics: metrics.map((name) => `${explore.name}_${name}`),
    filters: {},
    sorts: [],
    limit: 100,
    tableCalculations: [],
});

describe('stored YAML fields in the vendor’s own language', () => {
    it('compiles a PostHog field in HogQL into the HogQL query as written', async () => {
        const [explore] = await buildWithYaml('PostHog', (yaml) =>
            withMetrics(withDimension(yaml, HOGQL_DIMENSION), HOGQL_METRIC),
        );
        const rules = explore.apiSource?.fields ?? {};

        expect(rules[`${explore.name}_browser_family`]).toMatchObject({
            apiName: 'browser_family',
            dialect: 'hogql',
        });
        expect(
            rules[`${explore.name}_browser_family`]?.filterOperators.length,
        ).toBeGreaterThan(0);
        expect(rules[`${explore.name}_p90_session_seconds`]).toMatchObject({
            dialect: 'hogql',
            regroup: { aggregation: 'non_additive' },
        });

        const metricQuery = query(
            explore,
            ['browser_family'],
            ['p90_session_seconds'],
        );
        const { query: hogql } = compileLiveMetricQuery({
            explore,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });
        expect(hogql).toContain('lower(properties.$browser)');
        expect(hogql).toContain(
            'quantile(0.9)(toFloat(properties.$session_duration))',
        );
        expect(
            planLiveQuery({
                explore,
                metricQuery,
                timezone: 'UTC',
                now: NOW,
            }).local.kind,
        ).toBe('pass_through');
    });

    it('refuses a HogQL metric when the local step would compute it', async () => {
        const [built] = await buildWithYaml('PostHog', (yaml) =>
            withMetrics(withDimension(yaml, HOGQL_DIMENSION), HOGQL_METRIC),
        );
        // A field the local step computes, as one PostHog can't compile is
        const browserFamily = `${built.name}_browser_family`;
        const local = `${built.name}_browser_upper`;
        const table = built.tables[built.baseTable];
        const explore: Explore = {
            ...built,
            tables: {
                ...built.tables,
                [built.baseTable]: {
                    ...table,
                    dimensions: {
                        ...table.dimensions,
                        browser_upper: {
                            ...table.dimensions.browser_family,
                            name: 'browser_upper',
                            label: 'Browser upper',
                        },
                    },
                },
            },
            apiSource: {
                ...built.apiSource!,
                fields: {
                    ...built.apiSource!.fields,
                    [local]: {
                        apiName: 'browser_upper',
                        filterOperators: [],
                        local: { sql: 'upper(${browser_family})' },
                    },
                },
            },
        };
        expect(explore.apiSource?.fields[browserFamily]).toBeDefined();

        expect(() =>
            planLiveQuery({
                explore,
                metricQuery: query(
                    explore,
                    ['browser_upper'],
                    ['p90_session_seconds'],
                ),
                timezone: 'UTC',
                now: NOW,
            }),
        ).toThrow(
            /P 90 session seconds is written in HogQL, so only PostHog can compute it/,
        );
    });

    it('leaves out a field in a language the integration doesn’t run', async () => {
        const [explore] = await buildWithYaml('PostHog', (yaml) =>
            withDimension(
                yaml,
                [
                    '  - name: browser_family',
                    '    type: string',
                    '    dialect: soql',
                    '    sql: Name',
                    '',
                ].join('\n'),
            ),
        );

        expect(
            explore.tables[explore.baseTable].dimensions.browser_family,
        ).toBeUndefined();
    });

    it('reads a Salesforce field in SOQL as the API name the request reads', async () => {
        const [explore] = await buildWithYaml('Salesforce', (yaml) =>
            withMetrics(
                yaml,
                [
                    '  total_amount_soql:',
                    '    type: sum',
                    '    dialect: soql',
                    '    sql: SUM(Amount)',
                    '',
                ].join('\n'),
            ),
        );

        expect(
            explore.apiSource?.fields[`${explore.name}_total_amount_soql`],
        ).toMatchObject({ apiName: 'SUM(Amount)', dialect: 'soql' });
    });
});
