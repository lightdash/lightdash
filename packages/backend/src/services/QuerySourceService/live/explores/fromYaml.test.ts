import { getDefaultExplorePrefix, type Explore } from '@lightdash/common';
import { connectLiveSource } from '../liveSource.mock';
import { getLiveIntegration } from '../registry';
import { buildLiveExplores } from './build';
import { assertLiveQuery } from './definition';
import { getLiveFieldEditKey, type LiveSourceFieldEdits } from './fields';
import { answerBy, LIVE_SOURCES } from './liveSources.fixtures';
import { getLiveSourceModels } from './source';
import { type LiveSourceStoredModels } from './stored';
import { renderLiveSourceModels } from './yaml';

const CONNECTION_UUID = '03386598-7a51-45b2-b1f9-5ef55bd09016';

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
    // Every field in use, so every id a chart can store is built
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
        state: { scan, fields, explores: {}, aiHint: 'Source hint' },
    };
};

const build = (
    source: (typeof LIVE_SOURCES)[number],
    sourceName: string,
    state: Awaited<ReturnType<typeof refreshed>>['state'],
    storedModels?: LiveSourceStoredModels,
) =>
    buildLiveExplores({
        connectionUuid: CONNECTION_UUID,
        sourceName,
        name: source.name,
        apiSource: source.apiSource,
        state,
        storedModels,
        aiHint: ['Target', 'Source hint'],
    });

/** Every generated model stored as it is generated. */
const storeGenerated = (
    source: (typeof LIVE_SOURCES)[number],
    sourceName: string,
    state: Awaited<ReturnType<typeof refreshed>>['state'],
): LiveSourceStoredModels =>
    Object.fromEntries(
        renderLiveSourceModels({
            connector: source.apiSource.connector,
            sourceName,
            state,
        }).map(({ model, yaml }) => [model, { yaml, lastEdit: null }]),
    );

const findSource = (name: string) => {
    const source = LIVE_SOURCES.find((each) => each.name === name);
    if (!source) throw new Error(`No ${name} fixture`);
    return source;
};

const getField = (explore: Explore, name: string) => {
    const table = explore.tables[explore.baseTable];
    return table.dimensions[name] ?? table.metrics[name];
};

describe('live source explores built from stored YAML', () => {
    test.each(LIVE_SOURCES)(
        '$name builds the same explores from its generated YAML, stored',
        async (source) => {
            const { sourceName, state } = await refreshed(source);
            const stored = storeGenerated(source, sourceName, state);

            expect(Object.keys(stored).length).toBeGreaterThan(0);
            expect(build(source, sourceName, state, stored)).toEqual(
                build(source, sourceName, state),
            );
        },
    );

    it('shows a label edited in the stored YAML', async () => {
        const source = findSource('Google Analytics');
        const { sourceName, state } = await refreshed(source);
        const stored = storeGenerated(source, sourceName, state);
        const [model] = Object.keys(stored);
        stored[model] = {
            ...stored[model],
            yaml: stored[model].yaml.replace(
                /label: Sessions\n/,
                'label: Visits\n',
            ),
        };

        const [explore] = build(source, sourceName, state, stored);

        expect(getField(explore, 'sessions')?.label).toBe('Visits');
        expect(
            getField(build(source, sourceName, state)[0], 'sessions')?.label,
        ).toBe('Sessions');
    });

    it('regroups a metric as its catalog column does, whatever its type', async () => {
        const source = findSource('Google Analytics');
        const { sourceName, state } = await refreshed(source);
        const stored = storeGenerated(source, sourceName, state);
        const [model] = Object.keys(stored);
        // Types the save check refuses, to show the build doesn't read them
        const retype = (yaml: string, metric: string, type: string) =>
            yaml.replace(
                new RegExp(`(\n  ${metric}:\n(?: {4}.*\n)*? {4}type: )\\w+`),
                `$1${type}`,
            );
        stored[model] = {
            ...stored[model],
            yaml: retype(
                retype(stored[model].yaml, 'event_count', 'max'),
                'sessions',
                'sum',
            ),
        };

        const [explore] = build(source, sourceName, state, stored);
        const rule = (name: string) =>
            explore.apiSource?.fields[`${explore.name}_${name}`];

        expect(getField(explore, 'event_count')).toMatchObject({
            type: 'max',
        });
        expect(rule('event_count')?.regroup).toEqual({
            aggregation: 'additive',
        });
        expect(getField(explore, 'sessions')).toMatchObject({ type: 'sum' });
        expect(rule('sessions')?.regroup).toEqual({
            aggregation: 'non_additive',
        });
    });

    it('computes a field locally that reads no catalog column from the fields it reads', async () => {
        const source = findSource('Google Analytics');
        const { sourceName, state } = await refreshed(source);
        const stored = storeGenerated(source, sourceName, state);
        const [model] = Object.keys(stored);
        stored[model] = {
            ...stored[model],
            yaml: stored[model].yaml.replace(
                /\nmetrics:\n/,
                '\nmetrics:\n  doubled:\n    type: number\n    sql: ${sessions} * 2\n',
            ),
        };

        const [explore] = build(source, sourceName, state, stored);

        expect(getField(explore, 'doubled')).toBeDefined();
        expect(explore.apiSource?.fields[`${explore.name}_doubled`]).toEqual({
            apiName: 'doubled',
            filterOperators: [],
            regroup: { aggregation: 'non_additive' },
            local: { sql: '${sessions} * 2' },
        });
    });

    it('computes a second field locally over a column another field reads, through that field', async () => {
        const source = findSource('Google Analytics');
        const { sourceName, state } = await refreshed(source);
        const stored = storeGenerated(source, sourceName, state);
        const [model] = Object.keys(stored);
        stored[model] = {
            ...stored[model],
            yaml: stored[model].yaml.replace(
                /\nmetrics:\n/,
                '\nmetrics:\n  events_again:\n    type: sum\n    sql: ${TABLE}.event_count\n',
            ),
        };

        const [explore] = build(source, sourceName, state, stored);

        expect(
            explore.apiSource?.fields[`${explore.name}_events_again`]?.local,
        ).toEqual({ sql: '${event_count}' });
        expect(
            explore.apiSource?.fields[`${explore.name}_event_count`]?.local,
        ).toBeUndefined();
    });

    it('reads a column no field of the YAML reads through its generated field, hidden', async () => {
        const source = findSource('Google Analytics');
        const { sourceName, state } = await refreshed(source);
        const stored = storeGenerated(source, sourceName, state);
        const [model] = Object.keys(stored);
        stored[model] = {
            ...stored[model],
            yaml: stored[model].yaml
                .replace(/ {2}- name: city\n(?: {4}.*\n)*/, '')
                .replace(
                    /\ndimensions:\n/,
                    '\ndimensions:\n  - name: city_upper\n    type: string\n    sql: UPPER(${TABLE}.city)\n',
                ),
        };

        const [explore] = build(source, sourceName, state, stored);

        expect(getField(explore, 'city')).toMatchObject({ hidden: true });
        expect(
            explore.apiSource?.fields[`${explore.name}_city_upper`]?.local,
        ).toEqual({ sql: 'UPPER(${city})' });
    });

    it('keeps a field whose column the catalog dropped, refused as missing upstream', async () => {
        const source = findSource('Google Analytics');
        const { sourceName, state } = await refreshed(source);
        const stored = storeGenerated(source, sourceName, state);
        const [model] = Object.keys(stored);
        stored[model] = {
            ...stored[model],
            yaml: stored[model].yaml.replace(
                /\ndimensions:\n/,
                '\ndimensions:\n  - name: gone\n    type: string\n    sql: ${TABLE}.gone_column\n',
            ),
        };

        const [explore] = build(source, sourceName, state, stored);
        const gone = `${explore.name}_gone`;

        expect(getField(explore, 'gone')).toBeDefined();
        expect(explore.apiSource?.fields[gone]).toMatchObject({
            missingUpstream: 'gone_column',
        });
        expect(() =>
            assertLiveQuery(explore, {
                exploreName: explore.name,
                dimensions: [gone],
                metrics: [],
                filters: {},
                sorts: [],
                limit: 10,
                tableCalculations: [],
            }),
        ).toThrow(
            /reads column "gone_column", which Google Analytics no longer has/,
        );
    });

    it('uses the generated model when the stored YAML no longer parses', async () => {
        const source = findSource('Google Analytics');
        const { sourceName, state } = await refreshed(source);
        const stored = storeGenerated(source, sourceName, state);
        const [model] = Object.keys(stored);
        stored[model] = { yaml: 'not: [a model', lastEdit: null };

        expect(build(source, sourceName, state, stored)).toEqual(
            build(source, sourceName, state),
        );
    });

    it('keeps the date every query filters by when the YAML leaves it out', async () => {
        const source = findSource('Google Analytics');
        const { sourceName, state } = await refreshed(source);
        const [generated] = build(source, sourceName, state);
        const dateFieldId = generated.apiSource?.dateRange?.fieldId;
        if (!dateFieldId) throw new Error('GA4 has no date range');
        const stored = storeGenerated(source, sourceName, state);
        const [model] = Object.keys(stored);
        const dateName = dateFieldId.slice(generated.name.length + 1);
        stored[model] = {
            ...stored[model],
            yaml: stored[model].yaml.replace(
                new RegExp(`  - name: ${dateName}\\n(?: {4}.*\\n)*`),
                '',
            ),
        };

        const [explore] = build(source, sourceName, state, stored);

        expect(getField(explore, dateName)).toBeDefined();
        expect(explore.apiSource?.dateRange?.fieldId).toBe(dateFieldId);
    });
});
