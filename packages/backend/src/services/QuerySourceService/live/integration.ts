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
    toLiveDefaultModel,
    type LiveCatalog,
    type LiveDefaultModel,
} from './catalog/catalog';
import { type LiveExploreDefinition } from './explores/definition';
import { refuseLiveQuery } from './query/refuse';
import type {
    LiveAccessRule,
    LiveCapabilities,
    LiveExtension,
    LiveExtraFields,
    LiveIntegration,
    LiveLimits,
    LiveModel,
    LiveModelExtension,
    LiveRuntime,
} from './types';

/**
 * Checks an integration against the contract. Its request type stays
 * inside it: everything outside sends the query text through `parseLiveRequest`.
 */
export const defineLiveIntegration = <C extends ApiConnectorType, Request>(
    integration: LiveIntegration<C, Request>,
): LiveIntegration<C> => integration as unknown as LiveIntegration<C>;

/** An explore's fields, as an extension gives them for a declared explore. */
export const pickLiveFields = ({
    dimensions,
    metrics,
}: LiveExtraFields): LiveExtraFields => ({ dimensions, metrics });

/**
 * The explores and fields an integration's extension adds, built the same
 * way as declared ones: each scanned table joined with its models, or its
 * default model when it has none, and each declared model's added fields
 * joined with its table and the columns the scan added to it. Throws on a
 * model over a table the scan didn't find, or fields for a model the
 * integration doesn't declare: a mistake in the integration.
 */
const buildLiveExtension = (
    catalog: LiveCatalog,
    models: readonly LiveDefaultModel[],
    extension: LiveModelExtension,
): LiveExtension => {
    const tables = extension.catalog?.tables ?? [];
    const added = extension.catalog?.columns ?? {};
    const scannedModels = extension.models ?? [];
    const lost = scannedModels.filter(
        (model) => !tables.some(({ name }) => name === model.table),
    );
    if (lost.length > 0) {
        throw new Error(
            `Live models over tables the scan didn't find: ${lost.map(({ name }) => name).join(', ')}`,
        );
    }
    const fields = Object.entries(extension.fields ?? {}).map(
        ([name, extra]): [string, LiveExtraFields] => {
            const model = models.find((declared) => declared.name === name);
            const table = catalog.tables.find(
                (declared) => declared.name === model?.table,
            );
            if (!model || !table) {
                throw new Error(
                    `Live fields for model "${name}", which the integration doesn't declare`,
                );
            }
            const columns = Object.hasOwn(added, table.name)
                ? added[table.name]
                : [];
            return [
                name,
                pickLiveFields(
                    buildLiveExploreDefinition(
                        { ...table, columns: [...table.columns, ...columns] },
                        {
                            ...model,
                            dimensions: [
                                ...model.dimensions,
                                ...(extra.dimensions ?? []),
                            ],
                            metrics: [
                                ...model.metrics,
                                ...(extra.metrics ?? []),
                            ],
                        },
                    ),
                ),
            ];
        },
    );
    const explores = tables.flatMap((table) => {
        const own = scannedModels.filter((model) => model.table === table.name);
        return (own.length > 0 ? own : [toLiveDefaultModel(table)]).map(
            (model) => buildLiveExploreDefinition(table, model),
        );
    });
    return {
        ...(extension.catalog ? { catalog: extension.catalog } : {}),
        ...(extension.fields ? { fields: Object.fromEntries(fields) } : {}),
        explores,
    };
};

/**
 * An integration's model: its catalog, and the default models over the
 * catalog's tables, which the core builds into its explores. A model that
 * reads the vendor's schema adds `scan`, which returns what the vendor
 * answered, `metadata`, which states the parts kept of it, and `extend`,
 * which receives those and states, in catalog terms, the tables and
 * columns the scan found and the models and fields over them.
 */
export const defineLiveModel = <C extends ApiConnectorType, Metadata>({
    catalog,
    models,
    ...scanning
}: {
    catalog: LiveCatalog;
    models: readonly LiveDefaultModel[];
} & (
    | { scan?: undefined; metadata?: undefined; extend?: undefined }
    | {
          scan: (args: {
              settings: ApiSourceOf<C>;
              runtime: LiveRuntime;
              previous: Metadata | null;
          }) => Promise<unknown>;
          metadata: z.ZodType<Metadata>;
          extend: (metadata: Metadata) => LiveModelExtension;
      }
)): LiveModel<C> => {
    const { extend } = scanning;
    return {
        catalog,
        explores: buildLiveExploreDefinitions(catalog, models),
        ...(extend
            ? {
                  scan: scanning.scan,
                  metadata: scanning.metadata,
                  extend: (metadata: Metadata) =>
                      buildLiveExtension(catalog, models, extend(metadata)),
              }
            : {}),
    } as unknown as LiveModel<C>;
};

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
    return parsed.success ? model.extend(parsed.data) : null;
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
