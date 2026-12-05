import {
    getDefaultExplorePrefix,
    ParameterError,
    type LightdashModel,
} from '@lightdash/common';
import { parseLightdashModel } from '@lightdash/common/lightdash/loader';
import { parse, stringify } from 'yaml';
import { connectLiveSource } from '../liveSource.mock';
import { getLiveIntegration } from '../registry';
import { checkLiveSourceModelYaml, getMissingUpstreamFields } from './check';
import { getLiveNativeFields } from './dialect';
import { getLiveFieldEditKey, type LiveSourceFieldEdits } from './fields';
import { answerBy, LIVE_SOURCES } from './liveSources.fixtures';
import { getLiveSourceCatalog, getLiveSourceModels } from './source';
import { renderLiveSourceModels } from './yaml';

const refreshed = async (sourceLabel: string) => {
    const source = LIVE_SOURCES.find(({ name }) => name === sourceLabel);
    if (!source) throw new Error(`No ${sourceLabel} fixture`);
    const { connector } = source.apiSource;
    const sourceName = getDefaultExplorePrefix(connector, source.name);
    const metadata = await connectLiveSource(
        getLiveIntegration(connector),
        source.apiSource,
        answerBy(source.answers),
    ).scan();
    const scan = { at: '2026-01-01T00:00:00Z', metadata };
    // Every field in use, so every metric type an integration pairs is checked
    const fields: LiveSourceFieldEdits = Object.fromEntries(
        getLiveSourceModels(connector, { scan }).flatMap(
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
    const catalog = getLiveSourceCatalog(connector, state);
    const models = getLiveSourceModels(connector, state);
    const files = renderLiveSourceModels({ connector, sourceName, state });
    return files.map((file) => {
        const definition = models.find(
            ({ name }) => name === file.model,
        )?.definition;
        const table = catalog.tables.find(
            ({ name }) => name === definition?.table,
        );
        if (!table) throw new Error(`No table for ${file.model}`);
        const current = parseLightdashModel(parse(file.yaml), file.model);
        const check = (edit: (model: LightdashModel) => LightdashModel) =>
            checkLiveSourceModelYaml({
                yaml: stringify(edit(structuredClone(current))),
                exploreName: file.exploreName,
                sourceName,
                kind: catalog.kind,
                table,
                current,
                integrationLabel: getLiveIntegration(connector).label,
                nativeFields: getLiveNativeFields(connector),
            });
        return { file, table, current, check };
    });
};

const firstFile = async (sourceLabel: string) => {
    const [file] = await refreshed(sourceLabel);
    return file;
};

const withMetric =
    (
        name: string,
        change: Record<string, unknown>,
    ): ((model: LightdashModel) => LightdashModel) =>
    (model) => ({
        ...model,
        metrics: {
            ...model.metrics,
            [name]: { ...model.metrics?.[name], ...change },
        } as LightdashModel['metrics'],
    });

const problemOf = (run: () => unknown): string => {
    try {
        run();
    } catch (error) {
        if (error instanceof ParameterError) return error.message;
        throw error;
    }
    throw new Error('Expected the YAML to be refused');
};

describe('live source model YAML save check', () => {
    test.each(LIVE_SOURCES.map(({ name }) => name))(
        '%s: every generated model passes',
        async (sourceLabel) => {
            const files = await refreshed(sourceLabel);
            expect(files.length).toBeGreaterThan(0);
            files.forEach(({ check }) => {
                expect(() => check((model) => model)).not.toThrow();
            });
        },
    );

    it('keeps the explore name, the live source and the table', async () => {
        const { check, file } = await firstFile('Google Analytics');
        const problem = problemOf(() =>
            check((model) => ({
                ...model,
                name: 'website',
                live_source: 'other',
                sql_from: 'other_table',
            })),
        );
        expect(problem).toContain(`it must stay "${file.exploreName}"`);
        expect(problem).toContain('live_source must be "google_analytics"');
        expect(problem).toContain('sql_from must be "report"');
    });

    it('refuses a field renamed over the same column, but not one removed', async () => {
        const { check } = await firstFile('Google Analytics');
        const renamed = (model: LightdashModel): LightdashModel => {
            const { sessions, ...metrics } = model.metrics ?? {};
            return { ...model, metrics: { ...metrics, visits: sessions } };
        };
        expect(problemOf(() => check(renamed))).toContain(
            'metric "sessions" is renamed to "visits"',
        );
        expect(() =>
            check((model) => {
                const { sessions, ...metrics } = model.metrics ?? {};
                return { ...model, metrics };
            }),
        ).not.toThrow();
    });

    it('refuses a column the table lacks, in plain and custom SQL', async () => {
        const { check } = await firstFile('Google Analytics');
        const problem = problemOf(() =>
            check((model) => ({
                ...model,
                dimensions: [
                    ...model.dimensions,
                    {
                        name: 'made_up',
                        type: 'string',
                        sql: '${TABLE}.made_up',
                    },
                    {
                        name: 'shouting',
                        type: 'string',
                        sql: 'UPPER(${TABLE}.nowhere)',
                    },
                ] as LightdashModel['dimensions'],
            })),
        );
        expect(problem).toContain(
            'dimension "made_up" reads "made_up", which table "report" doesn\'t have',
        );
        expect(problem).toContain(
            'dimension "shouting" reads "nowhere", which table "report" doesn\'t have',
        );
    });

    it('saves custom dimensions and metrics the local step computes', async () => {
        const { check } = await firstFile('Google Analytics');
        expect(() =>
            check((model) => ({
                ...model,
                dimensions: [
                    ...model.dimensions,
                    {
                        name: 'city_upper',
                        type: 'string',
                        sql: 'UPPER(${TABLE}.city)',
                    },
                    {
                        name: 'city_initial',
                        type: 'string',
                        sql: 'LEFT(${city_upper}, 1)',
                    },
                ] as LightdashModel['dimensions'],
                metrics: {
                    ...model.metrics,
                    busiest_day: {
                        type: 'max',
                        sql: '${TABLE}.sessions',
                    },
                    sessions_per_user: {
                        type: 'number',
                        sql: '${sessions} / NULLIF(${total_users}, 0)',
                    },
                } as LightdashModel['metrics'],
            })),
        ).not.toThrow();
    });

    it("saves fields in the integration's own language, which only the vendor runs", async () => {
        const { check } = await firstFile('PostHog');
        expect(() =>
            check((model) => ({
                ...model,
                dimensions: [
                    ...model.dimensions,
                    {
                        name: 'browser_family',
                        type: 'string',
                        dialect: 'hogql',
                        // Reads no catalog column, so no column check applies
                        sql: 'lower(${TABLE}.properties.$browser)',
                    },
                ] as LightdashModel['dimensions'],
                metrics: {
                    ...model.metrics,
                    p90_duration: {
                        type: 'number',
                        dialect: 'HogQL',
                        sql: 'quantile(0.9)(properties.$session_duration)',
                    },
                } as LightdashModel['metrics'],
            })),
        ).not.toThrow();
    });

    it("refuses a language the integration doesn't run, and SOQL it can't read", async () => {
        const posthog = await firstFile('PostHog');
        expect(
            problemOf(() =>
                posthog.check(
                    withMetric('opportunities', {
                        type: 'sum',
                        dialect: 'soql',
                        sql: 'SUM(Amount)',
                    }),
                ),
            ),
        ).toContain(
            'metric "opportunities" is in SOQL, but PostHog YAML is lql or hogql',
        );
        const ga4 = await firstFile('Google Analytics');
        expect(
            problemOf(() =>
                ga4.check(
                    withMetric('visits', {
                        type: 'sum',
                        dialect: 'ga4',
                        sql: 'sessions',
                    }),
                ),
            ),
        ).toContain(
            'metric "visits" is in ga4, but Google Analytics YAML is lql only',
        );
        const salesforce = await firstFile('Salesforce');
        expect(
            problemOf(() =>
                salesforce.check(
                    withMetric('median_amount', {
                        type: 'number',
                        dialect: 'soql',
                        sql: 'MEDIAN(Amount) + 1',
                    }),
                ),
            ),
        ).toContain(
            'metric "median_amount" can\'t run on Salesforce: SOQL fields are a field',
        );
        expect(() =>
            salesforce.check(
                withMetric('total_amount', {
                    type: 'sum',
                    dialect: 'soql',
                    sql: 'SUM(Amount)',
                }),
            ),
        ).not.toThrow();
    });

    it("refuses custom SQL each kind of field can't compute", async () => {
        const { check } = await firstFile('Google Analytics');
        const problem = problemOf(() =>
            check((model) => ({
                ...model,
                dimensions: [
                    ...model.dimensions,
                    {
                        name: 'from_metric',
                        type: 'number',
                        sql: '${sessions} + 1',
                    },
                    { name: 'loop_a', type: 'string', sql: '${loop_b}' },
                    { name: 'loop_b', type: 'string', sql: '${loop_a}' },
                ] as LightdashModel['dimensions'],
                metrics: {
                    ...model.metrics,
                    sum_of_metric: { type: 'sum', sql: '${sessions} * 2' },
                    number_of_column: {
                        type: 'number',
                        sql: 'SUM(${TABLE}.sessions)',
                    },
                    unknown: { type: 'number', sql: '${nothing}' },
                    elsewhere: { type: 'number', sql: '${other.sessions}' },
                    middle: { type: 'median', sql: '${TABLE}.sessions * 2' },
                } as LightdashModel['metrics'],
            })),
        );
        expect(problem).toContain(
            'dimension "from_metric" reads a metric, but a dimension reads only columns and dimensions',
        );
        expect(problem).toContain(
            'metric "sum_of_metric" is type sum, so it aggregates columns and dimensions, not metrics',
        );
        expect(problem).toContain(
            'metric "number_of_column" is type number, so it computes from metrics as ${metric}, not from columns',
        );
        expect(problem).toContain(
            'metric "unknown" reads "nothing", which the model doesn\'t have',
        );
        expect(problem).toContain(
            'metric "elsewhere" reads "other.sessions" from another table, which a live source model can\'t',
        );
        expect(problem).toContain(
            'metric "middle" is type median, which a live source can\'t compute',
        );
        expect(problem).toContain('dimension "loop_a" reads itself');
    });

    it('keeps a column dropped upstream that the saved file read, and flags it', async () => {
        const { check, table, current } = await firstFile('Google Analytics');
        const withoutCity = {
            ...table,
            columns: table.columns.filter(({ key }) => key !== 'city'),
        };

        expect(getMissingUpstreamFields(current, withoutCity)).toEqual([
            'city',
        ]);
        expect(() =>
            checkLiveSourceModelYaml({
                yaml: stringify(current),
                exploreName: current.name,
                sourceName: 'google_analytics',
                kind: 'reports',
                table: withoutCity,
                current,
            }),
        ).not.toThrow();
        expect(() => check((model) => model)).not.toThrow();
    });

    describe('on a Reports table, a metric agrees with its column', () => {
        it('refuses sum over a vendor-only column, naming what it allows', async () => {
            const { check } = await firstFile('Google Analytics');
            expect(
                problemOf(() =>
                    check(withMetric('active_users', { type: 'sum' })),
                ),
            ).toContain(
                `metric "active_users" is type sum, but column "active_users" is the vendor's value and doesn't add up, so it allows any type but sum or count`,
            );
        });

        it('refuses average over a column that adds up', async () => {
            const { check } = await firstFile('Google Analytics');
            expect(
                problemOf(() =>
                    check(withMetric('screen_page_views', { type: 'average' })),
                ),
            ).toContain(
                'metric "screen_page_views" is type average, but column "screen_page_views" adds up, so it allows sum or count',
            );
        });

        it('refuses reading a ratio column directly, and computes a ratio of other metrics', async () => {
            const { check, current } = await firstFile('Meta Ads');
            expect(current.metrics?.ctr?.sql).toBe(
                '${clicks} / NULLIF(${impressions}, 0)',
            );
            expect(
                problemOf(() =>
                    check(withMetric('ctr', { sql: '${TABLE}.ctr' })),
                ),
            ).toContain(
                'column "ctr" is a ratio of "clicks" and "impressions", so it allows only type number',
            );
            expect(() =>
                check(withMetric('ctr', { sql: '${clicks} / ${reach}' })),
            ).not.toThrow();
        });
    });

    it('saves a join to another model of the live source, matching a field of each', async () => {
        const [issues] = (await refreshed('Pylon')).filter(
            ({ file }) => file.model === 'issues',
        );
        if (!issues) throw new Error('No Pylon issues model');
        const join = (sqlOn: string, target = 'pylon_accounts') =>
            checkLiveSourceModelYaml({
                yaml: stringify({
                    ...issues.current,
                    joins: [{ join: target, sql_on: sqlOn }],
                }),
                exploreName: issues.file.exploreName,
                sourceName: 'pylon',
                kind: 'records',
                table: issues.table,
                current: issues.current,
                joinable: ['pylon_accounts'],
            });

        expect(() =>
            join('${pylon_issues.account_id} = ${pylon_accounts.id}'),
        ).not.toThrow();
        expect(
            problemOf(() =>
                join(
                    '${pylon_issues.account_id} = ${pylon_users.id}',
                    'pylon_users',
                ),
            ),
        ).toContain(
            'join "pylon_users" must name another model of this live source: pylon_accounts',
        );
        expect(
            problemOf(() =>
                join('${pylon_issues.account_id} > ${pylon_accounts.id}'),
            ),
        ).toContain(
            'join "pylon_accounts" must match a field of each model, as ${pylon_issues.<field>} = ${pylon_accounts.<field>}',
        );
        expect(
            problemOf(() =>
                join('${pylon_issues.nothing} = ${pylon_accounts.id}'),
            ),
        ).toContain(
            'join "pylon_accounts" matches "nothing", which the model doesn\'t have',
        );
    });

    it('leaves metric types alone on a Records table', async () => {
        const { check } = await firstFile('Salesforce');
        expect(() =>
            check(withMetric('sum_amount', { type: 'average' })),
        ).not.toThrow();
    });

    it('refuses YAML that is not a model', async () => {
        const { file, table } = await firstFile('Google Analytics');
        expect(
            problemOf(() =>
                checkLiveSourceModelYaml({
                    yaml: 'type: model\nname: [',
                    exploreName: file.exploreName,
                    sourceName: 'google_analytics',
                    kind: 'reports',
                    table,
                    current: parseLightdashModel(parse(file.yaml), file.model),
                }),
            ),
        ).toMatch(/^This YAML can't be saved: /);
    });
});
