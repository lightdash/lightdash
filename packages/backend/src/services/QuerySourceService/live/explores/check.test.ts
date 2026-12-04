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

    it('refuses a column the table lacks and SQL that reads no column', async () => {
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
                        sql: 'UPPER(${TABLE}.city)',
                    },
                ] as LightdashModel['dimensions'],
            })),
        );
        expect(problem).toContain(
            'dimension "made_up" reads "made_up", which table "report" doesn\'t have',
        );
        expect(problem).toContain(
            'dimension "shouting" must read ${TABLE}.<column>',
        );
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

        it('refuses reading a ratio column directly, and a ratio over a vendor-only metric', async () => {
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
            expect(
                problemOf(() =>
                    check(withMetric('ctr', { sql: '${clicks} / ${reach}' })),
                ),
            ).toContain(
                `metric "ctr" divides by or into "reach", which isn't a sum or count over a column that adds up`,
            );
        });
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
