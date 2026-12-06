import {
    ApiConnectorType,
    assertUnreachable,
    DimensionType,
    getEffectiveItemType,
    getItemId,
    getItemMap,
    isDimension,
    isMetric,
    mergeApiSourceDateRules,
    SupportedDbtAdapter,
    UnexpectedServerError,
    type CompiledExploreJoin,
    type DbtModelJoin,
    type Explore,
    type ExternalConnectionApiSource,
    type ItemsMap,
    type LiveSourceAccessRule,
    type MetricQuery,
    type ResultColumns,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { createHash } from 'crypto';
import { isPlainObject, memoize } from 'es-toolkit/compat';
import { type LiveCatalog } from '../catalog/catalog';
import { translateLqlFields } from '../lql/translate';
import { getLiveIntegration, isLiveIntegrationRegistered } from '../registry';
import { type LiveCapabilities } from '../types';
import {
    buildLiveExplore,
    getApiName,
    getLiveRequestLimit,
    type CompiledLiveQuery,
    type LiveExploreDefinition,
    type LivePeriodFormat,
} from './definition';
import {
    applyLiveSourceFieldEdits,
    getLiveExploreEdit,
    getLiveModelEdits,
    isLiveExploreInUse,
    type LiveSourceExploreEdits,
    type LiveSourceFieldEdits,
} from './fields';
import {
    buildStoredLiveExploreDefinition,
    getStoredLiveModelHints,
} from './fromYaml';
import {
    getLiveSourceCatalog,
    getLiveSourceModels,
    type LiveSourceExplore,
    type LiveSourceFieldState,
} from './source';
import {
    parseLiveSourceStoredModel,
    type LiveSourceStoredModels,
} from './stored';

const DEFAULT_SQL_BUILDER = warehouseSqlBuilderFromType(
    SupportedDbtAdapter.DUCKDB,
);

/**
 * The naming contract of live source explores and fields. Saved charts,
 * dashboard filters, scheduled deliveries and field edits store these ids, so
 * they must never change once a customer has content on them:
 *
 * - explore = `<prefix>_<model>`, e.g. `google_analytics_report`
 * - field id = `<explore>_<field>`, e.g. `google_analytics_report_sessions`
 * - the prefix is set once, when a source is created or reattached, and
 *   stored (`liveSourceName`). A deleted source's prefix stays held until a
 *   source reattaches to it, so its charts can't read another target
 * - display names change no id: renaming a source or relabelling a field
 *   keeps every chart working
 * - models are only ever added: today's model of each integration stays
 *   as its permanent wide model
 *
 * `explores/names.test.ts` snapshots every integration's explore names and
 * field ids; a failing snapshot means saved content would break.
 */
export const getLiveExploreName = (
    sourceName: string,
    definitionName: string,
) => `${sourceName}_${definitionName}`;

/** What every source of an integration starts from, before scans and edits. */
export type LiveBaseLayer = {
    baseVersion: number;
    /** The integration's own declaration, shared by every model. */
    capabilities: LiveCapabilities;
    definitions: readonly LiveExploreDefinition[];
};

export const getLiveBaseLayer = (
    connector: ApiConnectorType,
): LiveBaseLayer => {
    const { query, model } = getLiveIntegration(connector);
    return {
        baseVersion: 1,
        capabilities: query.capabilities,
        definitions: model.explores,
    };
};

/** The explore names a source with this name gets today. */
export const getLiveExploreNames = (
    connector: ApiConnectorType,
    sourceName: string,
): string[] =>
    getLiveBaseLayer(connector).definitions.map(({ name }) =>
        getLiveExploreName(sourceName, name),
    );

const buildDefinitionExplore = (
    connector: ApiConnectorType,
    args: Pick<
        Parameters<typeof buildLiveExplore>[0],
        | 'definition'
        | 'exploreName'
        | 'label'
        | 'groupLabel'
        | 'connectionUuid'
        | 'definitionHash'
        | 'aiHint'
        | 'tags'
        | 'vendorSql'
    >,
) => {
    const { baseVersion, capabilities } = getLiveBaseLayer(connector);
    const { semantics } = getLiveIntegration(connector).query;
    return buildLiveExplore({
        ...args,
        // A vendor whose `=` ignores case filters that way everywhere
        ...(semantics?.stringEquality === 'case_insensitive'
            ? { caseSensitive: false as const }
            : {}),
        integration: connector,
        baseVersion,
        capabilities,
        warehouseSqlBuilder:
            getLiveIntegration(connector).query.warehouseSqlBuilder ??
            DEFAULT_SQL_BUILDER,
    });
};

/** JSON with object keys sorted, so a hash can't depend on key order. */
const toStableJson = (value: unknown): string =>
    JSON.stringify(value, (_key, nested: unknown) =>
        isPlainObject(nested)
            ? Object.fromEntries(
                  Object.entries(nested as object).sort(([left], [right]) =>
                      left < right ? -1 : 1,
                  ),
              )
            : nested,
    );

/**
 * What the integration's code builds from one explore definition: its
 * declared fields and the ones the source's metadata adds. The hash comes from
 * the explore built with placeholders for everything else specific to one
 * source (prefix, label, connection, field edits), so it changes when the
 * code's output does, and nobody has to bump a version.
 */
export const getLiveDefinitionHash = memoize(
    (connector: ApiConnectorType, definition: LiveExploreDefinition): string =>
        createHash('sha256')
            .update(
                toStableJson(
                    buildDefinitionExplore(connector, {
                        definition,
                        exploreName: getLiveExploreName(
                            'source',
                            definition.name,
                        ),
                        label: definition.label,
                        groupLabel: 'source',
                        connectionUuid: 'connection',
                        // A placeholder for the source's hints, so a change
                        // to how hints are built still changes the hash
                        aiHint: ['hint', definition.aiHint ?? ''],
                    }),
                ),
            )
            .digest('hex'),
    (connector, definition) => `${connector}:${toStableJson(definition)}`,
);

/** The hash of each explore a source builds, by model name. */
export const getLiveSourceDefinitionHashes = (
    connector: ApiConnectorType,
    state: Pick<LiveSourceFieldState, 'scan' | 'explores'> &
        Partial<Pick<LiveSourceFieldState, 'legacy'>>,
): Record<string, string> =>
    Object.fromEntries(
        getLiveSourceModels(connector, state)
            .filter((model) =>
                isLiveExploreInUse(
                    state.explores,
                    model.name,
                    model.onByDefault,
                ),
            )
            .map((model) => [
                model.name,
                getLiveDefinitionHash(connector, model.definition),
            ]),
    );

/**
 * Field ids stored today that a rebuild would lose, which would break the
 * charts on them. A field an admin took out of use isn't lost.
 */
export const getLostLiveFieldIds = ({
    storedFieldIds,
    rebuilt,
    edits,
    exploreEdits = {},
    storedModels = [],
    sourceName,
    firstModel,
}: {
    storedFieldIds: string[];
    rebuilt: Explore[];
    edits: LiveSourceFieldEdits;
    exploreEdits?: LiveSourceExploreEdits;
    /** Models built from stored YAML, which says which fields they have. */
    storedModels?: string[];
    /** Names the explores of edits keyed `<model>.<name>`. */
    sourceName: string;
    /** The model of the first explore, whose edits have bare keys. */
    firstModel: string | undefined;
}): string[] => {
    // A bare key is the first explore's field; `<model>.<name>` another's
    const toFieldId = (key: string) => {
        const dot = key.indexOf('.');
        return dot === -1
            ? getItemId({
                  table: getLiveExploreName(sourceName, firstModel ?? ''),
                  name: key,
              })
            : getItemId({
                  table: getLiveExploreName(sourceName, key.slice(0, dot)),
                  name: key.slice(dot + 1),
              });
    };
    // Charts on a switched-off explore, or on a field its stored YAML
    // leaves out, lose it on purpose
    const switchedOff = [
        ...Object.keys(exploreEdits).filter(
            (model) => !isLiveExploreInUse(exploreEdits, model),
        ),
        ...storedModels,
    ].map((model) => `${getLiveExploreName(sourceName, model)}_`);
    const kept = new Set([
        ...rebuilt.flatMap(({ apiSource }) =>
            Object.keys(apiSource?.fields ?? {}),
        ),
        ...Object.entries(edits).flatMap(([key, edit]) =>
            edit.inUse === false ? [toFieldId(key)] : [],
        ),
    ]);
    return storedFieldIds.filter(
        (fieldId) =>
            !kept.has(fieldId) &&
            !switchedOff.some((prefix) => fieldId.startsWith(prefix)),
    );
};

/** What the source reads, for the AI agent. Admins can't remove this. */
export const describeLiveTarget = (
    apiSource: ExternalConnectionApiSource,
    origin: string,
    targetLabel: string | null,
): string =>
    getLiveIntegration(apiSource.connector).connection.describeTarget({
        settings: apiSource,
        origin,
        targetLabel,
    });

/**
 * Puts the source's access rule on the explore's base table, where the
 * explore checks read `required_attributes` and `any_attributes`.
 */
const withAccessRule = (
    explore: Explore,
    accessRule: LiveSourceAccessRule | null,
): Explore => {
    const baseTable = explore.tables[explore.baseTable];
    if (!accessRule || !baseTable) return explore;
    const { required, any } = accessRule;
    return {
        ...explore,
        tables: {
            ...explore.tables,
            [explore.baseTable]: {
                ...baseTable,
                ...(Object.keys(required).length > 0
                    ? { requiredAttributes: required }
                    : {}),
                ...(Object.keys(any).length > 0 ? { anyAttributes: any } : {}),
            },
        },
    };
};

const NEVER_CURATED = {
    scan: null,
    fields: {},
    explores: {},
};

/**
 * The definition and hints of a model's stored YAML, over its catalog
 * table; undefined when nothing is stored, or what is stored no longer
 * parses or reads a table the catalog has, so the generated model is used.
 */
const getStoredLiveModel = ({
    storedModels,
    catalog,
    model,
}: {
    storedModels: LiveSourceStoredModels;
    catalog: LiveCatalog | undefined;
    model: LiveSourceExplore;
}) => {
    const saved = Object.hasOwn(storedModels, model.name)
        ? storedModels[model.name]
        : undefined;
    const parsed = saved && parseLiveSourceStoredModel(saved.yaml, model.name);
    const table = catalog?.tables.find(
        ({ name }) => name === model.definition.table,
    );
    if (!parsed || !catalog || !table || parsed.sql_from !== table.name) {
        return undefined;
    }
    return {
        definition: buildStoredLiveExploreDefinition({
            model: parsed,
            kind: catalog.kind,
            table,
            generated: model.definition,
        }),
        aiHints: getStoredLiveModelHints(parsed),
        joins: parsed.joins ?? [],
    };
};

/**
 * An explore with the tables its stored YAML joins: each another explore
 * of the same live source, whose table and field rules it takes on. A join
 * naming an explore the source doesn't build is left out.
 */
const withLiveJoins = (
    explore: Explore,
    joins: DbtModelJoin[],
    explores: Explore[],
): Explore => {
    const joined = joins.flatMap((join) => {
        const other = explores.find(({ name }) => name === join.join);
        return other && other.name !== explore.name ? [{ join, other }] : [];
    });
    if (joined.length === 0 || !explore.apiSource) return explore;
    return {
        ...explore,
        tables: {
            ...explore.tables,
            ...Object.fromEntries(
                joined.map(({ other }) => [
                    other.baseTable,
                    other.tables[other.baseTable],
                ]),
            ),
        },
        joinedTables: [
            ...explore.joinedTables,
            ...joined.map(({ join, other }): CompiledExploreJoin => ({
                table: other.baseTable,
                sqlOn: join.sql_on,
                compiledSqlOn: '',
                ...(join.type ? { type: join.type } : {}),
                ...(join.relationship
                    ? { relationship: join.relationship }
                    : {}),
                ...(join.always ? { always: join.always } : {}),
                ...(join.hidden ? { hidden: join.hidden } : {}),
            })),
        ],
        apiSource: {
            ...explore.apiSource,
            fields: {
                ...explore.apiSource.fields,
                ...Object.assign(
                    {},
                    ...joined.map(({ other }) => other.apiSource?.fields ?? {}),
                ),
            },
        },
    };
};

/**
 * The explores a live source answers metric queries with: every
 * explore that is on, declared or found by a Refresh alike. An explore
 * with stored YAML is built from it over the source's catalog; any other
 * from its generated model, with its field edits and its label,
 * description and AI hint overrides.
 */
export const buildLiveExplores = ({
    connectionUuid,
    sourceName,
    name: label,
    apiSource,
    state = NEVER_CURATED,
    storedModels = {},
    aiHint,
    accessRule = null,
    tags,
    vendorSql,
    onlyStored = false,
    alsoStored = false,
}: {
    connectionUuid: string;
    sourceName: string;
    name: string;
    apiSource: ExternalConnectionApiSource;
    /** What the source stored: its last Refresh and its edits. Omitted, a source never refreshed or edited. */
    state?: Pick<LiveSourceFieldState, 'scan' | 'fields' | 'explores'> &
        Partial<Pick<LiveSourceFieldState, 'legacy'>>;
    /** The model YAML people saved, by model name. */
    storedModels?: LiveSourceStoredModels;
    /** The target first, then the admin's source hint; each explore's own hint follows. */
    aiHint?: string[];
    /** Who can query the source; copied onto each explore's base table. */
    accessRule?: LiveSourceAccessRule | null;
    /** The source's tags, carried by each of its explores. */
    tags?: string[];
    /** Composed fields' SQL in the vendor's dialect, from `translateLiveComposedSql`; omitted, they stay local. */
    vendorSql?: Record<string, string | null>;
    /** Build only the models with stored YAML, as when the source's models are kept in Semantic Studio. */
    onlyStored?: boolean;
    /** Also build every model with stored YAML, in use or not, while the source moves its models to Semantic Studio. */
    alsoStored?: boolean;
}): Explore[] => {
    const { connector } = apiSource;
    const models = getLiveSourceModels(connector, state).filter((model) => {
        const hasStored = Object.hasOwn(storedModels, model.name);
        if (onlyStored) return hasStored;
        return (
            (alsoStored && hasStored) ||
            isLiveExploreInUse(state.explores, model.name, model.onByDefault)
        );
    });
    const catalog = models.some(({ name }) => Object.hasOwn(storedModels, name))
        ? getLiveSourceCatalog(connector, state)
        : undefined;
    const joinsByExplore = new Map<string, DbtModelJoin[]>();
    const explores = models.map((model) => {
        // A deploy rebuilds a source whose code output changed
        const definitionHash = getLiveDefinitionHash(
            connector,
            model.definition,
        );
        const stored = getStoredLiveModel({
            storedModels,
            catalog,
            model,
        });
        if (stored) {
            if (stored.joins.length > 0) {
                joinsByExplore.set(
                    getLiveExploreName(sourceName, model.name),
                    stored.joins,
                );
            }
            return withAccessRule(
                buildDefinitionExplore(connector, {
                    definition: stored.definition,
                    exploreName: getLiveExploreName(sourceName, model.name),
                    label: stored.definition.label,
                    groupLabel: label,
                    connectionUuid,
                    definitionHash,
                    // The source hints, then the model's own, each once
                    aiHint: [
                        ...new Set([...(aiHint ?? []), ...stored.aiHints]),
                    ],
                    tags,
                    vendorSql,
                }),
                accessRule,
            );
        }
        const exploreEdit = getLiveExploreEdit(state.explores, model.name);
        const definition = applyLiveSourceFieldEdits({
            definition: model.definition,
            edits: getLiveModelEdits(state.fields, model.editModel),
        });
        return withAccessRule(
            buildDefinitionExplore(connector, {
                definition: exploreEdit?.description
                    ? {
                          ...definition,
                          description: exploreEdit.description,
                      }
                    : definition,
                exploreName: getLiveExploreName(sourceName, model.name),
                // Every explore is named by its model and grouped under the
                // source, even when the source has only one
                label: exploreEdit?.label ?? definition.label,
                groupLabel: label,
                connectionUuid,
                definitionHash,
                // An admin's hint replaces the integration's
                aiHint: [
                    ...(aiHint ?? []),
                    ...[exploreEdit?.aiHint ?? definition.aiHint].filter(
                        (hint): hint is string => Boolean(hint),
                    ),
                ],
                tags,
            }),
            accessRule,
        );
    });
    // Joined tables are other explores of the source, as built
    return explores.map((explore) =>
        withLiveJoins(
            explore,
            joinsByExplore.get(explore.name) ?? [],
            explores,
        ),
    );
};

/**
 * Compiles a metric query on a live source explore into its
 * integration's request. Callers refuse the query first, with
 * `assertLiveQuery` or the local-step-aware check, so it runs once.
 */
export const compileLiveMetricQuery = ({
    explore,
    metricQuery,
    timezone,
    now,
    readsEveryRow,
    listsRecords,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    timezone: string;
    now: Date;
    /** See `LiveCompileArgs.readsEveryRow`. */
    readsEveryRow?: boolean;
    /** See `LiveCompileArgs.listsRecords`. */
    listsRecords?: boolean;
}): CompiledLiveQuery => {
    const { apiSource } = explore;
    if (!apiSource) {
        throw new UnexpectedServerError(
            `"${explore.name}" isn't a live source explore`,
        );
    }
    const {
        query: { compile, limits, periodFormats },
    } = getLiveIntegration(apiSource.integration);
    const {
        query,
        localSorts = [],
        localFilters = [],
        fieldIdsByColumn = Object.fromEntries(
            [...metricQuery.dimensions, ...metricQuery.metrics].map(
                (fieldId) => [getApiName(apiSource, fieldId), fieldId],
            ),
        ),
    } = compile({
        explore,
        // Compiled as checked: a range written as two rules runs as one
        metricQuery: mergeApiSourceDateRules(apiSource, metricQuery),
        timezone,
        now,
        ...(readsEveryRow ? { readsEveryRow } : {}),
        ...(listsRecords ? { listsRecords } : {}),
    });
    const getPeriodColumns = (formats: typeof periodFormats & object) => {
        const columnByFieldId = new Map(
            Object.entries(fieldIdsByColumn).map(([column, fieldId]) => [
                fieldId,
                column,
            ]),
        );
        const itemsMap = getItemMap(explore);
        return Object.fromEntries(
            metricQuery.dimensions.flatMap((fieldId) => {
                const item = itemsMap[fieldId];
                const format =
                    item && isDimension(item) && item.timeInterval
                        ? formats[item.timeInterval]
                        : undefined;
                const column = columnByFieldId.get(fieldId);
                return format && column ? [[column, format]] : [];
            }),
        );
    };
    return {
        query,
        // Rows filtered on our side are read up to the cap, as sorted ones are
        requestLimit: getLiveRequestLimit(
            metricQuery.limit,
            localFilters.length > 0 ? localFilters : localSorts,
            limits.maxRows,
        ),
        limit: metricQuery.limit,
        fieldIdsByColumn,
        localSorts,
        localFilters,
        ...(periodFormats
            ? { periodColumns: getPeriodColumns(periodFormats) }
            : {}),
    };
};

const DAY_MS = 86_400_000;

/** The first day of a compact period such as 202644 (ISO week), 202610 or 2026. */
export const toPeriodStart = (
    value: unknown,
    format: LivePeriodFormat,
): unknown => {
    const text = String(value);
    const pad = (number: number) => String(number).padStart(2, '0');
    switch (format) {
        case 'year':
            return /^\d{4}$/.test(text) ? `${text}-01-01` : value;
        case 'year_month':
            return /^\d{6}$/.test(text)
                ? `${text.slice(0, 4)}-${text.slice(4)}-01`
                : value;
        case 'iso_week': {
            if (!/^\d{6}$/.test(text)) {
                return value;
            }
            // ISO week 1 holds January 4th; weeks start on Monday
            const year = Number(text.slice(0, 4));
            const week = Number(text.slice(4));
            const january4 = Date.UTC(year, 0, 4);
            const weekOneMonday =
                january4 - ((new Date(january4).getUTCDay() + 6) % 7) * DAY_MS;
            const monday = new Date(weekOneMonday + (week - 1) * 7 * DAY_MS);
            return `${monday.getUTCFullYear()}-${pad(
                monday.getUTCMonth() + 1,
            )}-${pad(monday.getUTCDate())}`;
        }
        default:
            return assertUnreachable(format, 'Unknown period format');
    }
};

/**
 * A result column's type: a dimension's own, or a metric's, where a minimum
 * or maximum of a date stays a date.
 */
export const toResultColumnType = (
    field: ItemsMap[string] | undefined,
    fields: ItemsMap,
): DimensionType => {
    if (!field) return DimensionType.NUMBER;
    if (isDimension(field)) return field.type;
    // Custom metrics carry their base dimension's type
    if (isMetric(field) && field.baseDimensionType) {
        return field.baseDimensionType;
    }
    const type = getEffectiveItemType(field, fields);
    return type === DimensionType.DATE || type === DimensionType.TIMESTAMP
        ? type
        : DimensionType.NUMBER;
};

/** The connector's rows as result rows keyed by field id, limited. */
export const toLiveResult = ({
    compiled,
    rows,
    fields,
}: {
    compiled: CompiledLiveQuery;
    rows: Record<string, unknown>[];
    fields: ItemsMap;
}): { rows: Record<string, unknown>[]; columns: ResultColumns } => {
    const columnEntries = Object.entries(compiled.fieldIdsByColumn);
    const periodColumns = compiled.periodColumns ?? {};
    const resultRows = rows.map((row) =>
        Object.fromEntries(
            columnEntries.map(([column, fieldId]) => {
                const value = row[column] ?? null;
                const format = periodColumns[column];
                return [
                    fieldId,
                    format && value !== null
                        ? toPeriodStart(value, format)
                        : value,
                ];
            }),
        ),
    );
    const columns: ResultColumns = Object.fromEntries(
        columnEntries.map(([, fieldId]) => {
            const field = fields[fieldId];
            return [
                fieldId,
                { reference: fieldId, type: toResultColumnType(field, fields) },
            ];
        }),
    );
    return {
        rows: resultRows.slice(0, compiled.limit),
        columns,
    };
};

/** A stored live source, as much of it as names its explores. */
export type StoredLiveSourceExplores = {
    /** The source's display name. */
    name: string;
    sourceName: string;
    connector: ApiConnectorType;
    state: Pick<LiveSourceFieldState, 'scan' | 'explores'>;
};

/**
 * The source and label of a live explore that is off, when the explore name
 * is one, so a chart on it can say so instead of "not found".
 */
export const findSwitchedOffLiveExplore = (
    sources: StoredLiveSourceExplores[],
    exploreName: string,
): { sourceName: string; exploreLabel: string } | undefined =>
    sources
        .filter(({ connector }) => isLiveIntegrationRegistered(connector))
        .flatMap((source) =>
            getLiveSourceModels(source.connector, source.state)
                .filter(
                    (model) =>
                        getLiveExploreName(source.sourceName, model.name) ===
                            exploreName &&
                        !isLiveExploreInUse(
                            source.state.explores,
                            model.name,
                            model.onByDefault,
                        ),
                )
                .map((model) => ({
                    sourceName: source.name,
                    exploreLabel:
                        getLiveExploreEdit(source.state.explores, model.name)
                            ?.label ?? model.definition.label,
                })),
        )
        .at(0);

/**
 * The vendor's translation of each composed field's LQL across the
 * explores built without one, for `buildLiveExplores`' `vendorSql`. An
 * integration with no LQL dialect gets none, so its fields stay local.
 */
export const translateLiveComposedSql = async (
    explores: Explore[],
): Promise<Record<string, string | null>> => {
    const [apiSource] = explores.flatMap((explore) =>
        explore.apiSource ? [explore.apiSource] : [],
    );
    const dialect =
        apiSource && getLiveIntegration(apiSource.integration).query.lql;
    if (!dialect) return {};
    const sqls = explores.flatMap((explore) =>
        Object.values(explore.apiSource?.fields ?? {}).flatMap(({ local }) =>
            local ? [local.sql] : [],
        ),
    );
    return sqls.length > 0 ? translateLqlFields(sqls, dialect) : {};
};
