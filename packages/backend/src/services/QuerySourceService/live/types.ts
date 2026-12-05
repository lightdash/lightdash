import type {
    ApiConnectorType,
    ApiSourceCapabilities,
    ApiSourceOf,
    DimensionType,
    Explore,
    ExternalConnectionAuthType,
    FieldId,
    LiveSourceTestFact,
    MetricQuery,
    TimeFrames,
    WarehouseSqlBuilder,
} from '@lightdash/common';
import type { Agent } from 'https';
import type { z } from 'zod';
import type {
    LiveCatalog,
    LiveCatalogColumn,
    LiveCatalogTable,
    LiveColumnDescriber,
    LiveDefaultModel,
    LiveTableDescriber,
} from './catalog/catalog';
import type {
    LiveCompiledRequest,
    LiveDimensionDefinition,
    LiveExploreDefinition,
    LiveMetricDefinition,
    LivePeriodFormat,
} from './explores/definition';
import { type LqlSemantics } from './lql/semantics';
import { type LqlDialect } from './lql/translate';
import type {
    LiveIntegrationKind,
    LiveIntegrationSpec,
    LiveRateLimits,
} from './spec/types';
import type { StorageFormat } from './storage/formats/format';
import type { StorageSystem } from './storage/system';

/**
 * One external API Lightdash queries live, in parts read top to bottom:
 * how a source connects, what it offers (its catalog), how Lightdash
 * presents that (its models), and how a query runs. Write one with `defineLiveIntegration` and list it in
 * `registry.ts`.
 *
 * Integrations hold no state. A function that takes `runtime` may call the
 * API; every other function is pure. The service owns credentials, rate
 * limits, what each source's last Refresh found, and field edits.
 */
export type LiveIntegration<
    C extends ApiConnectorType = ApiConnectorType,
    Request = unknown,
> = {
    connector: C;
    label: string;
    connection: LiveConnection<C>;
    /** What a source offers and how to query it: the facts. */
    catalog: LiveCatalogSource<C>;
    /** How Lightdash presents the catalog as explores. */
    models: LiveModels;
    /** Built by `defineLiveIntegration` from `catalog` and `models`; the core reads it. */
    model: LiveModel<C>;
    query: LiveQuery<C, Request>;
    spec: LiveIntegrationSpec;
    /** Set on an integration that reads files: see `defineStorageIntegration`. */
    storage?: LiveStorage<C>;
};

/** What an admin enters, what a source may call, and how its sign-in is checked. */
export type LiveConnection<C extends ApiConnectorType = ApiConnectorType> = {
    /** The shape stored on the connection. */
    settings: z.ZodType<ApiSourceOf<C>>;
    /** The hosts a source may call; several when the API has regions. */
    origins: readonly [string, ...string[]];
    /**
     * For APIs on a host of each customer's own (a Salesforce My Domain):
     * whether a source may call `origin`. `origins` then only names the
     * shape in errors.
     */
    acceptsOrigin?: (origin: string) => boolean;
    /**
     * What a source may call on its origin, whatever its stored connection
     * says. `explores` are the source's explores, built from what its last
     * Refresh stored (`model.explores` before the first), so an explore's
     * own paths can be allowed by its `apiName`.
     */
    access: (
        settings: ApiSourceOf<C>,
        explores: readonly LiveExploreDefinition[],
    ) => LiveAccess;
    /** Throws a ParameterError when the connection signs in the wrong way. */
    checkAuth: (connection: LiveConnectionCheck) => void;
    /** Throws a ParameterError naming the setting the admin has to change. */
    validate?: (settings: ApiSourceOf<C>) => void;
    /**
     * Says what a source reads, for the AI agent. `targetLabel` is the name
     * the connection picker showed, absent on sources connected without one.
     */
    describeTarget: (args: {
        settings: ApiSourceOf<C>;
        origin: string;
        targetLabel: string | null;
    }) => string;
    /**
     * Reads the setup dialog's test response into what an admin checks: the
     * account it reached and a few counts. Null when the body is not the
     * test's shape; omitted, a 2xx reads as plain "Connected to <label>".
     */
    summarizeTest?: (
        body: unknown,
        settings: ApiSourceOf<C>,
    ) => LiveTestSummary | null;
    /**
     * The one request the setup test sends, written from the source's
     * settings. With it, an admin's test sends this request whatever the
     * dialog asked for, and answers with the check alone, without the API's
     * body or headers. For APIs whose token reads more than the source may.
     * A saved secret is tested with the saved settings only, so a test of
     * edited settings needs the secret again.
     * Omitted, the test sends the dialog's request and returns the answer.
     */
    testRequest?: (settings: ApiSourceOf<C>) => LiveHttpRequest;
};

/** The fields stored metadata adds to one declared explore. */
export type LiveExtraFields = {
    dimensions: LiveDimensionDefinition[];
    metrics: LiveMetricDefinition[];
};

/**
 * What stored metadata adds to a source, built: more fields for the
 * explores the code declares, explores only the vendor has, and the
 * catalog behind both. It can't change or remove anything declared.
 */
export type LiveExtension = {
    /**
     * More fields for a declared explore, by its `name`. A field named
     * like one the explore declares is left out.
     */
    fields?: Record<string, LiveExtraFields>;
    /**
     * Explores only the vendor has, each with its `apiName` and a `name`
     * made from it.
     */
    explores?: LiveExploreDefinition[];
    /**
     * What the scan adds to the catalog: the tables behind `explores`, and
     * more columns for declared tables, by table name. A column keyed like
     * a declared one is left out.
     */
    catalog?: {
        tables?: LiveCatalogTable[];
        columns?: Record<string, LiveCatalogColumn[]>;
    };
};

/** What stored metadata adds to a catalog. It can't change or remove anything declared. */
export type LiveCatalogExtension = {
    /** The tables only the vendor has, each with its `apiName` and a `name` made from it. */
    tables?: LiveCatalogTable[];
    /**
     * More columns for declared tables, by table name. A column keyed like
     * a declared one is left out; one keyed as a declared field is named
     * gets a numeric suffix on its field name.
     */
    columns?: Record<string, LiveCatalogColumn[]>;
};

/**
 * An integration's catalog: the tables every source has, and for an API
 * with a schema of its own, how a Refresh reads the rest. `scan` reads what
 * the vendor's workspace has, the core stores the parts `metadata` keeps,
 * and `extend` turns them into more tables and columns on every build, so
 * a deploy changes every source without calling any API. `scan`,
 * `metadata` and `extend` come together or not at all. It never names a
 * model or a field. Write one with `defineLiveCatalog`.
 */
export type LiveCatalogSource<
    C extends ApiConnectorType = ApiConnectorType,
    Metadata = unknown,
> = {
    /**
     * How the vendor answers: `reports` when the API computes totals at a
     * grain, `records` when it returns rows, `sql` when it runs a query
     * language.
     */
    kind: LiveIntegrationKind;
    /** The tables every source has, with their columns and rules. */
    tables: LiveCatalogTable[];
} & (
    | { scan?: undefined; metadata?: undefined; extend?: undefined }
    | {
          /**
           * Reads what the vendor's workspace has now, as plain JSON in
           * the vendor's terms. The service runs it on Refresh and stores
           * the parts `metadata` keeps.
           */
          scan: (args: {
              settings: ApiSourceOf<C>;
              runtime: LiveRuntime;
              /** The metadata the last Refresh stored; null before the first. */
              previous: Metadata | null;
          }) => Promise<unknown>;
          /**
           * The parts of a scan the catalog reads, with their types. A
           * Refresh stores only these, and the core checks stored metadata
           * against it before `extend` reads it, so metadata an older
           * version stored in another shape reads as none until the next
           * Refresh. Only ever add optional keys to it, so what sources
           * already stored still fits.
           */
          metadata: z.ZodType<Metadata>;
          /** The tables and columns the stored metadata adds. */
          extend: (metadata: Metadata) => LiveCatalogExtension;
      }
);

/**
 * An integration's models: how Lightdash presents its catalog as explores.
 * They read only the catalog, never the vendor's metadata, so every model
 * names a table and every field a column.
 */
export type LiveModels = {
    /**
     * The models every source has, each with its fixed name and the
     * catalog table it reads. The first one's field edits are stored under
     * bare field names. Empty for an integration whose tables all come
     * from a scan.
     */
    declared: readonly LiveDefaultModel[];
    /**
     * What the integration says of the model of a table a scan found,
     * over the table's default model (`toLiveDefaultModel`).
     */
    describeTable?: LiveTableDescriber;
    /**
     * What it says of the field of a column a scan found, over the
     * column's default field (`toLiveDefaultFields`): a scanned table's
     * columns, and the ones a scan adds to a declared table.
     */
    describeColumn?: LiveColumnDescriber;
    /**
     * A scanned table's starting model, built from its default: the model
     * a new table gets once, then saved and edited like any other. For an
     * integration whose tables all share one shape of model, as storage
     * tables do. This is the one place that decides a starting model, so
     * where it is saved can change without touching its callers.
     */
    startingModel?: (
        model: LiveDefaultModel,
        table: LiveCatalogTable,
    ) => LiveDefaultModel;
};

/**
 * An integration's catalog and models, built for the core: the declared
 * catalog and the explores of the declared models, and for an integration
 * that scans, `extend`, which builds what stored metadata adds.
 * `defineLiveIntegration` builds it; nothing writes one by hand.
 */
export type LiveModel<C extends ApiConnectorType = ApiConnectorType> = {
    /**
     * The tables every source has, with their columns and rules. The
     * planner and live query SQL read it; `explores` are built over it.
     */
    catalog: LiveCatalog;
    /**
     * The explores every source has, each with its fixed name and the
     * catalog table it reads. The first one's field edits are stored under
     * bare field names. Empty for an integration whose explores all come
     * from `extend`.
     */
    explores: readonly LiveExploreDefinition[];
} & (
    | { scan?: undefined; metadata?: undefined; extend?: undefined }
    | {
          /**
           * Reads what the vendor's workspace has now, as plain JSON in
           * the vendor's terms. The service runs it on Refresh and stores
           * the parts `metadata` keeps.
           */
          scan: (args: {
              settings: ApiSourceOf<C>;
              runtime: LiveRuntime;
              /** The metadata the last Refresh stored, in `metadata`'s shape; null before the first. */
              previous: unknown;
          }) => Promise<unknown>;
          /**
           * The parts of a scan the model reads, with their types. A
           * Refresh stores only these, and the core checks stored metadata
           * against it before `extend` reads it, so metadata an older
           * version stored in another shape reads as none until the next
           * Refresh. Only ever add optional keys to it, so what sources
           * already stored still fits.
           */
          metadata: z.ZodType<unknown>;
          /**
           * What the stored metadata adds, built: the catalog's extension,
           * and the explores and fields the models give over it. The core
           * calls it on every build.
           */
          extend: (metadata: unknown) => LiveExtension;
      }
);

/** How a metric query becomes calls and rows. */
export type LiveQuery<
    C extends ApiConnectorType = ApiConnectorType,
    Request = unknown,
> = {
    /**
     * The request compile writes and an agent may send raw: a zod schema for
     * a JSON body, or a parser for a query language. A parser throws a
     * ParameterError saying what to fix.
     */
    request: z.ZodType<Request> | ((query: string) => Request);
    compile: (args: LiveCompileArgs) => LiveCompiledRequest;
    run: (args: LiveRunArgs<C, Request>) => Promise<LiveRunResult>;
    /** Turns a response outside 2xx into an error that says what to change. */
    toError: (response: LiveHttpResponse, settings: ApiSourceOf<C>) => Error;
    /**
     * The vendor's error codes in a failed response, for server logs. Codes
     * only: messages can echo filter values.
     */
    readErrorCodes?: (body: unknown) => string[];
    capabilities: LiveCapabilities;
    limits: LiveLimits;
    /** A source's own limits, when its settings set them; omitted, every source gets `limits`. */
    limitsFor?: (settings: ApiSourceOf<C>) => LiveLimits;
    /**
     * Time grains the API returns as compact periods (e.g. GA4's YYYYWW);
     * their columns are turned into the period's first day.
     */
    periodFormats?: Partial<Record<TimeFrames, LivePeriodFormat>>;
    /** Defaults to DuckDB, which only runs the compiled explore's SQL shape. */
    warehouseSqlBuilder?: WarehouseSqlBuilder;
    /**
     * On a Records source, a column the vendor counts records in, such as a
     * search's total: a metric reading it is COUNT over the `reads` column.
     * Queried alone, with no dimensions and every filter the vendor's, the
     * vendor answers it in one call; otherwise the local step counts the
     * records.
     */
    recordCount?: { column: string; reads: string };
    /**
     * Set when the vendor's own language groups and totals records, such as
     * SOQL. A query whose every field it computes runs as one request.
     * Otherwise the local step computes the rest: metrics of metrics from
     * the totals the vendor returns, any other field from the records it
     * lists (`listsRecords`), one row each, refused past `limits.maxRows`.
     */
    totalsRecords?: {
        /** Whether the vendor's request computes a field stored YAML composes. */
        expresses: (explore: Explore, fieldId: FieldId) => boolean;
        /** The record field a total reads, by API name: Amount for SUM(Amount). */
        reads: (apiName: string) => string | undefined;
    };
    /**
     * The vendor's SQL dialect, for an integration whose query language is
     * SQL: stored YAML's composed fields translate from LQL into it where
     * the translation means the same, and run in the vendor query.
     */
    lql?: LqlDialect;
    /**
     * What the vendor's query language means by the operators engines
     * disagree on, for an integration whose language is SQL; checked by the
     * grid in `lql/semantics.test.ts` against what the local step means.
     */
    semantics?: LqlSemantics;
};

/**
 * How much one query may do, then how fast a source may call the API. The
 * query fields are ours; the rate limits are the vendor's, and an admin can
 * lower them per source.
 */
export type LiveLimits = LiveRateLimits & {
    /** How long the API lets one call run before failing it. */
    timeoutMs: number;
    /** Most rows one query can return; named in the too-many-rows error. */
    maxRows: number;
    /** Rows one call returns when the API pages; omitted when one call answers the query. */
    pageSize?: number;
    /** Calls one query may make. Omitted, the pages `maxRows` takes at `pageSize`, or 1. */
    callsPerQuery?: number;
};

/**
 * What an integration can do with a metric query. Metric additivity is
 * tagged on each metric and joins these when an explore is built.
 */
export type LiveCapabilities = Omit<ApiSourceCapabilities, 'metrics'>;

export type LiveCompileArgs = {
    explore: Explore;
    metricQuery: MetricQuery;
    timezone: string;
    now: Date;
    /**
     * The local step combines the fetch's rows, so it needs every matching
     * row: past the cap it is refused, as early as the API can tell,
     * instead of read up to the cap and refused then.
     */
    readsEveryRow?: boolean;
    /**
     * Set only on a vendor that totals records itself (`totalsRecords`):
     * list the records instead, one row each, each metric's column the
     * record field it totals, for the local step to total.
     */
    listsRecords?: boolean;
};

export type LiveRunArgs<C extends ApiConnectorType, Request> = {
    settings: ApiSourceOf<C>;
    request: Request;
    /**
     * Rows the query may return, at least 1. It can exceed `limits.maxRows`;
     * `run` caps or refuses it the way its API needs.
     */
    limit: number;
    runtime: LiveRuntime;
};

export type LiveColumn = {
    name: string;
    type: DimensionType;
};

export type LiveRunResult = {
    columns: LiveColumn[];
    rows: Record<string, unknown>[];
    /** True when the API had rows past the ones read. */
    hasMoreRows: boolean;
    /** Bytes the API reports reading; omit when it doesn't report them. */
    bytesRead?: number;
};

/**
 * The only way an integration reaches its API. The service attaches the
 * connection's credentials and applies its rate limits; integrations never
 * see either.
 */
export type LiveRuntime = {
    /** Sends one call; a status outside 2xx throws the integration's `toError`. */
    send(request: LiveHttpRequest): Promise<LiveHttpResponse>;
    /**
     * Sends one call and returns its body, checked against `response`. A
     * status outside 2xx throws the integration's `toError`.
     */
    fetch<T>(request: LiveHttpRequest, response: z.ZodType<T>): Promise<T>;
    /**
     * For a storage integration: runs SQL over the source's tables, each
     * read from a copy of its file at the file's current version. The
     * service sets it; other integrations never get it.
     */
    storage?: LiveStorageRuntime;
    /**
     * For a storage integration whose vendor SDK makes its own requests,
     * such as S3's: the source's secret and a vetted https agent. The
     * service sets it; HTTP integrations never get it.
     */
    storageHost?: LiveStorageHost;
};

export type LiveStorageHost = {
    /** The source's stored secret, such as an S3 secret access key. */
    readSecret: () => Promise<string | null>;
    /**
     * An https agent pinned to the URL's host, refusing private addresses
     * as every live source call does.
     */
    httpsAgent: (url: string) => Promise<Agent>;
    /** Largest file read, in bytes. */
    maxFileBytes: number;
    /** How long one request may take, as for the source's HTTP calls. */
    timeoutMs: number;
};

export type LiveStorageRuntime = {
    query: (args: { sql: string; limit: number }) => Promise<LiveRunResult>;
};

/**
 * What a storage integration reads files with: its vendor's files, and the
 * formats it reads. The service reads it to write copies.
 */
export type LiveStorage<C extends ApiConnectorType = ApiConnectorType> = {
    system: StorageSystem<C>;
    formats: readonly StorageFormat[];
};

export type LiveHttpRequest = {
    method: 'GET' | 'POST';
    /** Path on the API's origin, e.g. /api/projects/1/query/ */
    path: string;
    query?: Record<string, string>;
    /** A query string sent exactly as given, for APIs whose syntax must stay unencoded. */
    rawQuery?: string;
    body: unknown;
    /**
     * A file download: the response body is a Buffer of the file's bytes,
     * up to the storage file limit, following one redirect to a signed
     * download URL.
     */
    binary?: boolean;
};

export type LiveTestSummary = {
    summary: string;
    facts: LiveSourceTestFact[];
};

export type LiveHttpResponse = {
    status: number;
    /** Header names in lowercase. */
    headers: Record<string, string>;
    /** Parsed JSON, the raw text when the body is not JSON, or a Buffer for a `binary` request. */
    body: unknown;
};

export type LiveConnectionCheck = {
    type: ExternalConnectionAuthType;
    origin: string;
    /** Absent until someone signs in, as on a source created from a file. */
    oauthTokenUrl?: string | null;
};

/**
 * One request a source may send. Only reads exist. A `{name}` segment
 * matches any one segment; an `exact` path matches itself only, any other
 * path also covers the paths under it, segment by segment.
 */
export type LiveAccessRule = {
    method: 'GET' | 'POST';
    path: string;
    effect: 'read';
    exact?: true;
    /** The explore model the rule serves; recorded, not checked yet. */
    entry?: string;
};

export type LiveAccess = {
    rules: LiveAccessRule[];
    /** Headers the service sends with every request; null clears stored ones. */
    headers?: Record<string, string> | null;
};
