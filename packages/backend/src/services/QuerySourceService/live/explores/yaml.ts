import {
    DimensionType,
    type ApiConnectorType,
    type DbtModelLightdashMetric,
    type LightdashModel,
    type LightdashModelDimension,
    type TimeFrames,
} from '@lightdash/common';
import { stringify } from 'yaml';
import { getLiveExploreName } from './build';
import {
    type LiveDimensionDefinition,
    type LiveExploreDefinition,
    type LiveMetricDefinition,
} from './definition';
import {
    applyLiveSourceFieldEdits,
    getLiveExploreEdit,
    getLiveModelEdits,
    isLiveExploreInUse,
} from './fields';
import { getLiveSourceModels, type LiveSourceFieldState } from './source';

/**
 * A live source's semantic layer YAML: one native Lightdash model per
 * explore in use, reading a table of the live source's catalog. Explore
 * names and field ids are today's, so saved charts keep working:
 *
 * - `name` is the explore name, `live_source` the source's name in the
 *   project and `sql_from` the catalog table
 * - each field reads `${TABLE}.<column key>`; a ratio metric is
 *   `${numerator} / NULLIF(${denominator}, 0)` over its two metrics
 * - a date's coarser grains are its `time_intervals`, without `DAY`: the
 *   date is its own day. A grain Lightdash would name otherwise stays a
 *   dimension of its own, and a date without grains has `time_intervals: OFF`
 * - fields and explores switched off are left out, except a metric a ratio
 *   in use reads, which stays `hidden`; admin edits to labels,
 *   descriptions, AI hints and groups are applied
 */

/** One rendered model file of a live source. */
export type LiveSourceModelFile = {
    /** The model name, which names the file: `<model>.yml`. */
    model: string;
    exploreName: string;
    yaml: string;
};

/** Leaves out absent and empty values, so the YAML holds only what is set. */
const compact = <T extends object>(value: T): T =>
    Object.fromEntries(
        Object.entries(value).filter(
            ([, nested]) =>
                nested !== undefined &&
                nested !== '' &&
                !(Array.isArray(nested) && nested.length === 0),
        ),
    ) as T;

const toColumnSql = (
    definition: LiveExploreDefinition,
    field: LiveDimensionDefinition | LiveMetricDefinition,
) => {
    if (field.column === undefined) {
        throw new Error(
            `Live model "${definition.name}": field "${field.name}" reads no catalog column`,
        );
    }
    return `\${TABLE}.${field.column}`;
};

const DATE_TYPES: string[] = [DimensionType.DATE, DimensionType.TIMESTAMP];

const toDimensions = (
    definition: LiveExploreDefinition,
): LightdashModelDimension[] => {
    const dateNames = new Set(
        definition.dimensions
            .filter(({ type }) => DATE_TYPES.includes(type))
            .map(({ name }) => name),
    );
    // A coarser grain of a date in the model, named as Lightdash names the
    // date's time interval, `<date>_<grain>`. Any other grain stays a
    // dimension of its own, so its id doesn't change.
    const isTimeInterval = ({ name, timeInterval }: LiveDimensionDefinition) =>
        timeInterval !== undefined &&
        timeInterval.base !== name &&
        dateNames.has(timeInterval.base) &&
        name === `${timeInterval.base}_${timeInterval.grain.toLowerCase()}`;
    const intervals = definition.dimensions
        .filter(isTimeInterval)
        .reduce<Map<string, TimeFrames[]>>((byBase, { timeInterval }) => {
            if (!timeInterval) return byBase;
            const { base, grain } = timeInterval;
            return byBase.set(base, [...(byBase.get(base) ?? []), grain]);
        }, new Map());
    return definition.dimensions
        .filter((dimension) => !isTimeInterval(dimension))
        .map((dimension) =>
            compact({
                name: dimension.name,
                label: dimension.label,
                description: dimension.description,
                type: dimension.type,
                sql: toColumnSql(definition, dimension),
                // A date without grains of its own gets none of Lightdash's
                time_intervals:
                    intervals.get(dimension.name) ??
                    (DATE_TYPES.includes(dimension.type)
                        ? ('OFF' as const)
                        : undefined),
                groups: dimension.groups,
                ai_hint: dimension.aiHint,
            }),
        );
};

const toMetrics = (
    definition: LiveExploreDefinition,
    hiddenMetrics: ReadonlySet<string>,
): Record<string, DbtModelLightdashMetric> =>
    Object.fromEntries(
        definition.metrics.map((metric) => {
            const { aggregation } = metric;
            return [
                metric.name,
                compact({
                    label: metric.label,
                    description: metric.description,
                    ...(aggregation?.aggregation === 'ratio'
                        ? {
                              type: 'number',
                              sql: `\${${aggregation.numerator}} / NULLIF(\${${aggregation.denominator}}, 0)`,
                          }
                        : {
                              type: metric.type,
                              sql: toColumnSql(definition, metric),
                          }),
                    format: metric.format,
                    groups: metric.groups,
                    ai_hint: metric.aiHint,
                    hidden: hiddenMetrics.has(metric.name) ? true : undefined,
                }) as DbtModelLightdashMetric,
            ];
        }),
    );

/** The model of one explore definition, with its edits already applied. */
export const toLiveSourceModel = ({
    sourceName,
    definition,
    aiHints,
    hiddenMetrics = new Set(),
}: {
    sourceName: string;
    definition: LiveExploreDefinition;
    /** The admin's source hint, then the explore's own. */
    aiHints: string[];
    /** Metrics switched off that a ratio in use reads: kept, hidden. */
    hiddenMetrics?: ReadonlySet<string>;
}): LightdashModel => {
    if (definition.table === undefined) {
        throw new Error(
            `Live model "${definition.name}" reads no catalog table`,
        );
    }
    return compact({
        type: 'model' as const,
        name: getLiveExploreName(sourceName, definition.name),
        label: definition.label,
        description: definition.description,
        ai_hint: aiHints.length > 1 ? aiHints : aiHints[0],
        live_source: sourceName,
        sql_from: definition.table,
        dimensions: toDimensions(definition),
        metrics: toMetrics(definition, hiddenMetrics),
    });
};

/** A model as YAML text: the same model always gives the same text. */
export const toLiveSourceModelYaml = (model: LightdashModel): string =>
    stringify(model, { lineWidth: 0 });

/** Every explore in use of a live source, as model YAML. */
export const renderLiveSourceModels = ({
    connector,
    sourceName,
    state,
}: {
    connector: ApiConnectorType;
    /** The source's name in the project, which prefixes its explores. */
    sourceName: string;
    state: Pick<
        LiveSourceFieldState,
        'scan' | 'fields' | 'explores' | 'aiHint'
    > &
        Partial<Pick<LiveSourceFieldState, 'legacy'>>;
}): LiveSourceModelFile[] =>
    getLiveSourceModels(connector, state)
        .filter((model) =>
            isLiveExploreInUse(state.explores, model.name, model.onByDefault),
        )
        .map((model) => {
            const exploreEdit = getLiveExploreEdit(state.explores, model.name);
            const edited = applyLiveSourceFieldEdits({
                definition: model.definition,
                edits: getLiveModelEdits(state.fields, model.editModel),
            });
            // A ratio in use still reads its parts, so one switched off stays, hidden
            const kept = new Set(edited.metrics.map(({ name }) => name));
            const parts = new Set(
                edited.metrics.flatMap(({ aggregation }) =>
                    aggregation?.aggregation === 'ratio'
                        ? [aggregation.numerator, aggregation.denominator]
                        : [],
                ),
            );
            const hidden = model.definition.metrics.filter(
                ({ name }) => parts.has(name) && !kept.has(name),
            );
            const definition: LiveExploreDefinition = {
                ...edited,
                metrics: [...edited.metrics, ...hidden],
                label: exploreEdit?.label ?? edited.label,
                // An empty description edit keeps the integration's, as the build does
                description: exploreEdit?.description || edited.description,
            };
            const lightdashModel = toLiveSourceModel({
                sourceName,
                definition,
                // An admin's explore hint replaces the integration's
                aiHints: [
                    state.aiHint,
                    exploreEdit?.aiHint ?? definition.aiHint,
                ].filter((hint): hint is string => Boolean(hint)),
                hiddenMetrics: new Set(hidden.map(({ name }) => name)),
            });
            return {
                model: model.name,
                exploreName: lightdashModel.name,
                yaml: toLiveSourceModelYaml(lightdashModel),
            };
        });
