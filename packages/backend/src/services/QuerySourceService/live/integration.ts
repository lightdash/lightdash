import {
    ParameterError,
    type ApiConnectorType,
    type ApiSourceOf,
    type CreateExternalConnection,
    type ExternalConnectionAuthType,
} from '@lightdash/common';
import { type z } from 'zod';
import {
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    toLiveDefaultFields,
    toLiveDefaultModel,
    toUniqueLiveColumnKeys,
    type LiveCatalog,
    type LiveCatalogColumn,
    type LiveDefaultModel,
} from './catalog/catalog';
import { type LiveExploreDefinition } from './explores/definition';
import { refuseLiveQuery } from './query/refuse';
import type {
    LiveAccessRule,
    LiveCapabilities,
    LiveCatalogExtension,
    LiveCatalogSource,
    LiveExtension,
    LiveExtraFields,
    LiveIntegration,
    LiveLimits,
    LiveModel,
    LiveModels,
    LiveRuntime,
} from './types';
import { withShortVendorText } from './vendorText';

/**
 * An integration's catalog and models, built for the core. The explores of
 * the declared models are joined with their tables once; what a scan adds
 * is joined on every build: each scanned table with its model, and each
 * declared model with the fields it gains over the columns added to its
 * table.
 */
export const buildLiveModel = <C extends ApiConnectorType>(
    catalog: LiveCatalogSource<C>,
    models: LiveModels,
): LiveModel<C> => {
    const declared: LiveCatalog = {
        kind: catalog.kind,
        tables: catalog.tables,
    };
    const explores = buildLiveExploreDefinitions(declared, models.declared);
    if (!catalog.extend) {
        return { catalog: declared, explores };
    }
    const { scan, metadata, extend } = catalog;
    const { describeTable, describeColumn } = models;
    /** A declared model's name with the fields it gains over columns added to its table. */
    const toExtraFields = (
        model: LiveDefaultModel,
        added: Record<string, LiveCatalogColumn[]>,
    ): [string, LiveExtraFields][] => {
        const declaredTable = catalog.tables.find(
            ({ name }) => name === model.table,
        );
        if (!declaredTable || !Object.hasOwn(added, declaredTable.name)) {
            return [];
        }
        const keys = new Set(declaredTable.columns.map(({ key }) => key));
        const columns = added[declaredTable.name].filter(
            ({ key }) => !keys.has(key),
        );
        const table = {
            ...declaredTable,
            columns: [...declaredTable.columns, ...columns],
        };
        // A declared field can be named unlike its column, so an added
        // column's key can be a declared field's name: it takes a suffix
        const names = new Set(
            [...model.dimensions, ...model.metrics].map(
                (field) => field.name ?? field.column,
            ),
        );
        const toFree = <F extends { column: string }>(field: F) => {
            if (!names.has(field.column)) {
                return field;
            }
            const [name] = toUniqueLiveColumnKeys([field.column], names);
            return { ...field, name };
        };
        const extra = toLiveDefaultFields(table, columns, describeColumn);
        const built = buildLiveExploreDefinition(table, {
            ...model,
            dimensions: [...model.dimensions, ...extra.dimensions.map(toFree)],
            metrics: [...model.metrics, ...extra.metrics.map(toFree)],
        });
        return [
            [
                model.name,
                {
                    dimensions: built.dimensions.slice(model.dimensions.length),
                    metrics: built.metrics.slice(model.metrics.length),
                },
            ],
        ];
    };
    return {
        catalog: declared,
        explores,
        scan,
        metadata,
        extend: (stored: unknown): LiveExtension => {
            const extension = extend(stored);
            const added = extension.columns;
            return {
                catalog: extension,
                ...(added
                    ? {
                          fields: Object.fromEntries(
                              models.declared.flatMap((model) =>
                                  toExtraFields(model, added),
                              ),
                          ),
                      }
                    : {}),
                explores: (extension.tables ?? []).map((table) =>
                    buildLiveExploreDefinition(
                        table,
                        toLiveDefaultModel(table, {
                            table: describeTable,
                            column: describeColumn,
                        }),
                    ),
                ),
            };
        },
    };
};

/**
 * An integration's catalog. One that reads the vendor's schema adds `scan`,
 * which returns what the vendor answered, `metadata`, which states the
 * parts kept of it, and `extend`, which receives those and states the
 * tables and columns they add.
 */
export const defineLiveCatalog = <C extends ApiConnectorType, Metadata = never>(
    catalog: LiveCatalogSource<C, Metadata>,
): LiveCatalogSource<C> => catalog as unknown as LiveCatalogSource<C>;

/**
 * Checks an integration against the contract and builds its explores from
 * its catalog and models. Its request type stays inside it: everything
 * outside sends the query text through `parseLiveRequest`.
 */
export const defineLiveIntegration = <C extends ApiConnectorType, Request>(
    integration: Omit<LiveIntegration<C, Request>, 'model'>,
): LiveIntegration<C> =>
    ({
        ...integration,
        model: buildLiveModel(integration.catalog, integration.models),
    }) as unknown as LiveIntegration<C>;

const MODEL_NAME_MAX_LENGTH = 40;

/**
 * A model name from a vendor's stable id, for an explore only the vendor
 * has: `Invoice__c` → `invoice__c`, cut to 40 characters.
 */
export const toLiveModelName = (apiName: string): string => {
    const slug = apiName
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^[_0-9]+|_+$/g, '');
    return (slug.length > 0 ? slug : 'explore').slice(0, MODEL_NAME_MAX_LENGTH);
};

/** Whether a name can be the model part of an explore name. */
export const isLiveModelName = (name: string): boolean =>
    name.length <= MODEL_NAME_MAX_LENGTH && /^[a-z][a-z0-9_]*$/.test(name);

/**
 * What a Refresh stores of a scan: the parts the model's `metadata` shape
 * keeps. Null when the scan isn't in that shape at all.
 */
export const readLiveMetadata = <C extends ApiConnectorType>(
    model: LiveModel<C>,
    scanned: unknown,
): { metadata: unknown } | null => {
    const parsed = model.metadata?.safeParse(scanned);
    return parsed?.success ? { metadata: parsed.data } : null;
};

/**
 * What a model's `extend` adds for stored metadata. Null when the model
 * doesn't scan, or the metadata isn't in its shape: stored by an older
 * version of the integration, say.
 */
export const extendLiveModel = <C extends ApiConnectorType>(
    model: LiveModel<C>,
    metadata: unknown,
): LiveExtension | null => {
    if (!model.extend) {
        return null;
    }
    const parsed = model.metadata.safeParse(metadata);
    // The one place a scan's texts enter the product: every integration's
    // labels and descriptions are capped here
    return parsed.success
        ? withShortVendorText(model.extend(parsed.data))
        : null;
};

/**
 * Reads a JSON request checked by `schema`. `name` names it in errors, as
 * in "The GA4 report request must be a JSON object".
 */
export const jsonRequest =
    <Request>(name: string, schema: z.ZodType<Request>) =>
    (query: string): Request => {
        let json: unknown;
        try {
            json = JSON.parse(query);
        } catch {
            throw new ParameterError(
                `The ${name} request must be a JSON object`,
            );
        }
        const parsed = schema.safeParse(json);
        if (!parsed.success) {
            const [issue] = parsed.error.issues;
            throw new ParameterError(
                issue.path.length === 0 && issue.code === 'custom'
                    ? issue.message
                    : `Invalid ${name} request at ${
                          issue.path.join('.') || 'the top level'
                      }: ${issue.message}`,
            );
        }
        return parsed.data;
    };

/** Refuses a limit past what one query can read, for APIs that can't cap it. */
export const assertMaxRows = (limit: number, maxRows: number) => {
    if (limit > maxRows) {
        throw refuseLiveQuery(
            'live_source.refused.row_limit',
            `limit must be between 1 and ${maxRows} rows`,
        );
    }
};

/**
 * A source's limits: its own when its settings set them, with
 * `callsPerQuery` filled in from the pages `maxRows` takes.
 */
export const getLiveLimits = <C extends ApiConnectorType>(
    integration: Pick<LiveIntegration<C>, 'query'>,
    settings?: ApiSourceOf<C>,
): LiveLimits & { callsPerQuery: number } => {
    const limits =
        settings && integration.query.limitsFor
            ? integration.query.limitsFor(settings)
            : integration.query.limits;
    return {
        ...limits,
        callsPerQuery:
            limits.callsPerQuery ??
            (limits.pageSize ? Math.ceil(limits.maxRows / limits.pageSize) : 1),
    };
};

/** Reads one query as compile writes it and as an agent may send it raw. */
export const parseLiveRequest = <C extends ApiConnectorType>(
    integration: Pick<LiveIntegration<C>, 'label' | 'query'>,
    query: string,
): unknown =>
    typeof integration.query.request === 'function'
        ? integration.query.request(query)
        : jsonRequest(integration.label, integration.query.request)(query);

/** Every feature the shared check gates, refused. */
export const ALL_PUSHDOWN_REFUSED: LiveCapabilities['pushdown'] = {
    tableCalculations: 'refused',
    customDimensions: 'refused',
    customMetrics: 'refused',
    pivots: 'refused',
    periodOverPeriod: 'refused',
    dateZoom: 'refused',
};

/**
 * What a Reports source runs: the shared check's features refused, except
 * bins, which the local step computes over the vendor's rows.
 */
export const REPORTS_PUSHDOWN: LiveCapabilities['pushdown'] = {
    ...ALL_PUSHDOWN_REFUSED,
    customDimensions: 'local',
};

/** A count in a setup test summary, as in "1,204". */
export const formatTestCount = (count: number) =>
    new Intl.NumberFormat('en-US').format(count);

export const LIVE_RESPONSE_MAX_BYTES = 25 * 1024 * 1024;

/** What a source can reach, whatever its stored connection says. */
export type LiveAccessRules = Required<
    Pick<
        CreateExternalConnection,
        | 'allowedPathPrefixes'
        | 'allowedMethods'
        | 'allowedContentTypes'
        | 'timeoutMs'
        | 'responseMaxBytes'
    >
> &
    Pick<CreateExternalConnection, 'customHeaders'>;

/**
 * The fixed part of a rule's path, which covers every path it allows: up to
 * its first `{name}` segment.
 */
const getStaticPathPrefix = (path: string) => {
    const segments = path.split('/');
    const templated = segments.findIndex((segment) => /^\{.+\}$/.test(segment));
    return templated === -1
        ? path
        : segments.slice(0, templated).join('/') || '/';
};

/**
 * What a source can reach, as the connection stores it. The proxy checks a
 * live source's requests against its rules (`findAccessRule`); these lists
 * only cover them, a path prefix per rule.
 */
export const getLiveAccessRules = <C extends ApiConnectorType>(
    integration: LiveIntegration<C>,
    settings: ApiSourceOf<C>,
    explores: readonly LiveExploreDefinition[] = integration.model.explores,
): LiveAccessRules => {
    const access = integration.connection.access(settings, explores);
    const unique = <T>(values: T[]) => [...new Set(values)];
    return {
        allowedPathPrefixes: unique(
            access.rules.map(({ path }) => getStaticPathPrefix(path)),
        ),
        allowedMethods: unique(access.rules.map(({ method }) => method)),
        allowedContentTypes: ['application/json'],
        timeoutMs: integration.query.limits.timeoutMs,
        responseMaxBytes: LIVE_RESPONSE_MAX_BYTES,
        ...(access.headers !== undefined
            ? { customHeaders: access.headers }
            : {}),
    };
};

export type LiveConnectionSettings<
    C extends ApiConnectorType = ApiConnectorType,
> = {
    apiSource: ApiSourceOf<C>;
    type: ExternalConnectionAuthType;
    origin: string;
    oauthTokenUrl?: string | null;
};

/** Throws a ParameterError naming what the admin has to change. */
export const validateLiveConnection = <C extends ApiConnectorType>(
    integration: LiveIntegration<C>,
    { apiSource, type, origin, oauthTokenUrl }: LiveConnectionSettings<C>,
) => {
    integration.connection.validate?.(apiSource);
    const {
        connection: { origins, acceptsOrigin },
        label,
    } = integration;
    const trimmed = origin.replace(/\/+$/, '');
    const isAccepted = acceptsOrigin
        ? acceptsOrigin(trimmed)
        : origins.includes(trimmed);
    if (!isAccepted) {
        throw new ParameterError(
            `${label} connections must use ${origins.join(' or ')}`,
        );
    }
    integration.connection.checkAuth({ type, origin, oauthTokenUrl });
};

/**
 * A request a source may send to read data: `path` and the paths under it,
 * or only `path` itself when `exact`. A `{name}` segment matches any one
 * segment; `entry` names the explore model the rule serves.
 */
export const readRule = (
    method: LiveAccessRule['method'],
    path: string,
    { exact, entry }: { exact?: boolean; entry?: string } = {},
): LiveAccessRule => ({
    method,
    path,
    effect: 'read',
    ...(exact ? { exact: true } : {}),
    ...(entry !== undefined ? { entry } : {}),
});

const isTemplateSegment = (segment: string) => /^\{.+\}$/.test(segment);

/** Whether `path` is the rule's path, or under it unless the rule is exact. */
const matchesRulePath = (rule: LiveAccessRule, path: string): boolean => {
    if (!rule.exact && !rule.path.split('/').some(isTemplateSegment)) {
        return (
            path === rule.path ||
            path.startsWith(
                rule.path.endsWith('/') ? rule.path : `${rule.path}/`,
            )
        );
    }
    const ruleSegments = rule.path.replace(/\/+$/, '').split('/');
    const segments = path.split('/');
    const isTrailingSlashOnly =
        segments.length === ruleSegments.length + 1 && segments.at(-1) === '';
    if (
        segments.length < ruleSegments.length ||
        (rule.exact &&
            segments.length !== ruleSegments.length &&
            !isTrailingSlashOnly)
    ) {
        return false;
    }
    return ruleSegments.every((ruleSegment, index) =>
        isTemplateSegment(ruleSegment)
            ? segments[index] !== ''
            : segments[index] === ruleSegment,
    );
};

/**
 * The rule that lets a source send `request`: the same method, and a path
 * the rule allows (see `readRule`). The proxy refuses anything else.
 */
export const findAccessRule = (
    rules: LiveAccessRule[],
    request: Pick<LiveAccessRule, 'method' | 'path'>,
): LiveAccessRule | undefined =>
    rules.find(
        (rule) =>
            rule.method === request.method &&
            matchesRulePath(rule, request.path),
    );
