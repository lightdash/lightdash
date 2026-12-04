import {
    assertLiveSourceModelBinding,
    compileLightdashModels,
    DEFAULT_SPOTLIGHT_CONFIG,
    getDefaultExplorePrefix,
    getItemMap,
    isExploreError,
    SupportedDbtAdapter,
} from '@lightdash/common';
import { parseLightdashModel } from '@lightdash/common/lightdash/loader';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { parse } from 'yaml';
import { connectLiveSource } from '../liveSource.mock';
import { getLiveIntegration } from '../registry';
import { buildLiveExplores } from './build';
import { getLiveFieldEditKey, type LiveSourceFieldEdits } from './fields';
import { answerBy, LIVE_SOURCES } from './liveSources.fixtures';
import { getLiveSourceCatalog, getLiveSourceModels } from './source';
import { renderLiveSourceModels, toLiveSourceModelYaml } from './yaml';

const refreshed = async ({
    name,
    apiSource,
    answers,
}: (typeof LIVE_SOURCES)[number]) => {
    const sourceName = getDefaultExplorePrefix(apiSource.connector, name);
    const metadata = await connectLiveSource(
        getLiveIntegration(apiSource.connector),
        apiSource,
        answerBy(answers),
    ).scan();
    const scan = { at: '2026-01-01T00:00:00Z', metadata };
    // Every field in use, so every id a chart can store is rendered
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
    return {
        sourceName,
        state: { scan, fields, explores: {}, aiHint: null },
    };
};

describe('live source model YAML', () => {
    test.each(LIVE_SOURCES)(
        '$name renders YAML the loader binds to the live source, and round-trips',
        async (source) => {
            const { connector } = source.apiSource;
            const { sourceName, state } = await refreshed(source);
            const catalog = getLiveSourceCatalog(connector, state);
            const files = renderLiveSourceModels({
                connector,
                sourceName,
                state,
            });

            expect(files.length).toBeGreaterThan(0);
            files.forEach(({ model, yaml }) => {
                const parsed = parseLightdashModel(parse(yaml), model);
                assertLiveSourceModelBinding(parsed, {
                    [sourceName]: catalog.tables.map(({ name }) => name),
                });
                expect(toLiveSourceModelYaml(parsed)).toBe(yaml);
            });
        },
    );

    /** The explores the files compile to as warehouse models, and the ones built today, by visible field id. */
    const compareIds = async (
        source: (typeof LIVE_SOURCES)[number],
        state: Awaited<ReturnType<typeof refreshed>>['state'],
        sourceName: string,
    ) => {
        const { name, apiSource } = source;
        const built = buildLiveExplores({
            connectionUuid: '03386598-7a51-45b2-b1f9-5ef55bd09016',
            sourceName,
            name,
            apiSource,
            state,
        });
        const compiled = await compileLightdashModels({
            models: renderLiveSourceModels({
                connector: apiSource.connector,
                sourceName,
                state,
            }).map(({ model, yaml }) => {
                const { live_source: liveSource, ...parsed } =
                    parseLightdashModel(parse(yaml), model);
                return { ...parsed, sourcePath: `${model}.yml` };
            }),
            warehouseSqlBuilder: warehouseSqlBuilderFromType(
                SupportedDbtAdapter.DUCKDB,
            ),
            lightdashProjectConfig: { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
        });
        const toIds = (explores: typeof compiled) =>
            explores.map((explore) => {
                if (isExploreError(explore)) {
                    throw new Error(
                        `${explore.name}: ${explore.errors.map(({ message }) => message).join('; ')}`,
                    );
                }
                return {
                    name: explore.name,
                    fieldIds: Object.entries(getItemMap(explore))
                        .filter(
                            ([, item]) => !('hidden' in item && item.hidden),
                        )
                        .map(([fieldId]) => fieldId)
                        .sort(),
                };
            });
        return { rendered: toIds(compiled), built: toIds(built) };
    };

    test.each(LIVE_SOURCES)(
        '$name renders today’s explore names and field ids',
        async (source) => {
            const { sourceName, state } = await refreshed(source);
            const { rendered, built } = await compareIds(
                source,
                state,
                sourceName,
            );
            expect(rendered).toEqual(built);
        },
    );

    it('keeps a switched-off metric a ratio in use reads, hidden', async () => {
        const source = LIVE_SOURCES.find(({ name }) => name === 'Meta Ads');
        if (!source) throw new Error('No Meta Ads fixture');
        const { sourceName, state } = await refreshed(source);
        const clicksOff = {
            ...state,
            fields: {
                ...state.fields,
                clicks: { inUse: false, lastEdit: null },
            },
        };
        const [file] = renderLiveSourceModels({
            connector: source.apiSource.connector,
            sourceName,
            state: clicksOff,
        });

        expect(parse(file.yaml).metrics).toMatchObject({
            clicks: { hidden: true },
            ctr: {
                type: 'number',
                sql: '${clicks} / NULLIF(${impressions}, 0)',
            },
        });
        const { rendered, built } = await compareIds(
            source,
            clicksOff,
            sourceName,
        );
        expect(rendered).toEqual(built);
    });

    it('keeps a grain whose date is switched off as a dimension of its own', async () => {
        const source = LIVE_SOURCES.find(({ name }) => name === 'Salesforce');
        if (!source) throw new Error('No Salesforce fixture');
        const { sourceName, state } = await refreshed(source);
        const [model] = getLiveSourceModels(source.apiSource.connector, state);
        const grain = model.definition.dimensions.find(
            ({ name, timeInterval }) =>
                timeInterval !== undefined &&
                name ===
                    `${timeInterval.base}_${timeInterval.grain.toLowerCase()}`,
        );
        if (!grain?.timeInterval) throw new Error('No grain in Salesforce');
        const baseOff = {
            ...state,
            fields: {
                ...state.fields,
                [grain.timeInterval.base]: { inUse: false, lastEdit: null },
            },
        };
        const { rendered, built } = await compareIds(
            source,
            baseOff,
            sourceName,
        );
        expect(rendered).toEqual(built);
        expect(built[0].fieldIds).toContain(`${built[0].name}_${grain.name}`);
    });

    it('applies edits and the source hint, and leaves out what is switched off', async () => {
        const source = LIVE_SOURCES.find(
            ({ name }) => name === 'Google Analytics',
        );
        if (!source) throw new Error('No Google Analytics fixture');
        const { sourceName } = await refreshed(source);
        const [file] = renderLiveSourceModels({
            connector: source.apiSource.connector,
            sourceName,
            state: {
                scan: null,
                aiHint: 'Our main property.',
                explores: {
                    report: { label: 'Website', lastEdit: null },
                },
                fields: {
                    sessions: { label: 'Visits', lastEdit: null },
                    country: { inUse: false, lastEdit: null },
                    city: { group: 'Place', lastEdit: null },
                },
            },
        });

        const model = parse(file.yaml);
        expect(model).toMatchObject({
            name: 'google_analytics_report',
            label: 'Website',
            live_source: 'google_analytics',
            sql_from: 'report',
            ai_hint: ['Our main property.', expect.any(String)],
            metrics: { sessions: { label: 'Visits' } },
        });
        const dimensions = new Map(
            model.dimensions.map((dimension: { name: string }) => [
                dimension.name,
                dimension,
            ]),
        );
        expect(dimensions.has('country')).toBe(false);
        expect(dimensions.get('city')).toMatchObject({ groups: ['Place'] });
        expect(dimensions.get('date')).toMatchObject({
            type: 'date',
            sql: '${TABLE}.date',
            time_intervals: ['WEEK', 'MONTH', 'YEAR'],
        });
        expect(dimensions.has('date_week')).toBe(false);
    });
});
