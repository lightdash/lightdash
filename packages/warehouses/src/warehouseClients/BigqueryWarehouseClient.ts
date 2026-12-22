import {
    BigQuery,
    BigQueryDate,
    BigQueryDatetime,
    BigQueryTime,
    BigQueryTimestamp,
    Dataset,
    DatasetsResponse,
    GetDatasetsOptions,
    Job,
    QueryResultsOptions,
    QueryRowsResponse,
    type BigQueryOptions,
} from '@google-cloud/bigquery';
import bigquery from '@google-cloud/bigquery/build/src/types';
import {
    AnyType,
    assertUnreachable,
    BIGQUERY_TOKEN_ERROR_MESSAGE_MARKER,
    BigqueryAuthenticationType,
    BigqueryDataset,
    BigqueryProject,
    BigqueryProjectRecommendation,
    BigqueryTokenError,
    CreateBigqueryCredentials,
    createNullPrototypeRecord,
    DimensionType,
    getBigqueryKeyfileCredentials,
    getBigqueryUnnestSql,
    getErrorMessage,
    getWarehouseTableType,
    Metric,
    MetricType,
    ParameterError,
    PartitionColumn,
    PartitionGranularity,
    PartitionType,
    replaceCatalogTable,
    sanitizeQueryTagKey,
    sanitizeQueryTagValue,
    setCatalogNativeType,
    setCatalogNestedColumnShape,
    setCatalogTimestampDomain,
    SupportedDbtAdapter,
    TimeIntervalUnit,
    UnnestSql,
    UnnestSqlArgs,
    WarehouseConnectionError,
    WarehouseQueryError,
    WarehouseResults,
    WarehouseTypes,
    type ResultNumericKind,
    type TablePartitioning,
    type TimestampDomain,
    type WarehouseExecutionStats,
    type WarehouseNestedColumnShape,
    type WarehouseQueryEstimate,
} from '@lightdash/common';
import {
    WarehouseCatalog,
    WarehouseExecuteAsyncQuery,
    WarehouseExecuteAsyncQueryArgs,
    WarehouseTableSchema,
} from '../types';
import { coerceTagToString } from '../utils/coerceTagToString';
import {
    DEFAULT_BATCH_SIZE,
    processPromisesInBatches,
} from '../utils/processPromisesInBatches';
import { normalizeUnicode } from '../utils/sql';
import { createRowBatchProcessor } from '../utils/streamRows';
import WarehouseBaseClient from './WarehouseBaseClient';
import WarehouseBaseSqlBuilder from './WarehouseBaseSqlBuilder';

export const BIGQUERY_RESULTS_PAGE_SIZE = 5000;
const BIGQUERY_CONVERSION_BATCH_SIZE = 64;

const MAX_RECOMMENDATION_PROJECTS = 8;
const MAX_RECOMMENDATION_REGIONS_PER_PROJECT = 3;

export enum BigqueryFieldType {
    STRING = 'STRING',
    INTEGER = 'INTEGER',
    BYTES = 'BYTES',
    INT64 = 'INT64',
    FLOAT = 'FLOAT',
    FLOAT64 = 'FLOAT64',
    BOOLEAN = 'BOOLEAN',
    BOOL = 'BOOL',
    TIMESTAMP = 'TIMESTAMP',
    DATE = 'DATE',
    TIME = 'TIME',
    DATETIME = 'DATETIME',
    GEOGRAPHY = 'GEOGRAPHY',
    NUMERIC = 'NUMERIC',
    BIGNUMERIC = 'BIGNUMERIC',
    RECORD = 'RECORD',
    STRUCT = 'STRUCT',
    ARRAY = 'ARRAY',
}

type BigqueryDecimal = {
    c: number[];
    e: number;
    s: number;
    toFixed: () => string;
};

const isBigqueryDecimal = (value: unknown): value is BigqueryDecimal =>
    typeof value === 'object' &&
    value !== null &&
    'e' in value &&
    Number.isInteger(value.e) &&
    's' in value &&
    (value.s === 1 || value.s === -1) &&
    'toFixed' in value &&
    typeof value.toFixed === 'function' &&
    'c' in value &&
    Array.isArray(value.c) &&
    value.c.length > 0 &&
    value.c.every((digit) => typeof digit === 'number');

const isBigqueryTemporal = (
    cell: unknown,
): cell is BigQueryDate | BigQueryTimestamp | BigQueryDatetime | BigQueryTime =>
    cell instanceof BigQueryDate ||
    cell instanceof BigQueryTimestamp ||
    cell instanceof BigQueryDatetime ||
    cell instanceof BigQueryTime;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype;

// STRUCT and ARRAY values arrive as plain objects/arrays whose leaves are the
// same SDK wrappers as top-level cells, so leaves are normalised before the
// whole value is serialised.
const normaliseNestedValue = (value: AnyType): AnyType => {
    if (Array.isArray(value)) {
        return value.map(normaliseNestedValue);
    }
    if (isBigqueryTemporal(value)) {
        return value.value;
    }
    if (isBigqueryDecimal(value)) {
        return Number(value.toFixed());
    }
    if (isPlainObject(value)) {
        return Object.fromEntries(
            Object.entries(value).map(([key, nested]) => [
                key,
                normaliseNestedValue(nested),
            ]),
        );
    }
    return value;
};

const parseCell = (cell: AnyType) => {
    if (
        cell === undefined ||
        cell === null ||
        typeof cell === 'boolean' ||
        typeof cell === 'number'
    ) {
        return cell;
    }

    if (isBigqueryTemporal(cell)) {
        return new Date(cell.value);
    }

    if (isBigqueryDecimal(cell)) {
        return Number(cell.toFixed());
    }

    if (Array.isArray(cell) || isPlainObject(cell)) {
        return JSON.stringify(normaliseNestedValue(cell));
    }

    return `${cell}`;
};

export const getBigqueryTimestampDomain = (
    type: string | undefined,
): TimestampDomain | undefined => {
    switch (type) {
        case BigqueryFieldType.DATETIME:
            return 'naive';
        case BigqueryFieldType.TIMESTAMP:
            return 'aware';
        default:
            return undefined;
    }
};

const mapFieldType = (type: string | undefined): DimensionType => {
    switch (type) {
        case BigqueryFieldType.DATE:
            return DimensionType.DATE;
        case BigqueryFieldType.DATETIME:
        case BigqueryFieldType.TIMESTAMP:
        case BigqueryFieldType.TIME:
            return DimensionType.TIMESTAMP;
        case BigqueryFieldType.INTEGER:
        case BigqueryFieldType.FLOAT:
        case BigqueryFieldType.FLOAT64:
        case BigqueryFieldType.BYTES:
        case BigqueryFieldType.INT64:
        case BigqueryFieldType.NUMERIC:
        case BigqueryFieldType.BIGNUMERIC:
            return DimensionType.NUMBER;
        case BigqueryFieldType.BOOL:
        case BigqueryFieldType.BOOLEAN:
            return DimensionType.BOOLEAN;
        default:
            return DimensionType.STRING;
    }
};

// NUMERIC is (38, 9) unless declared; BIGNUMERIC fits a DuckDB decimal only when its declared precision does
export const getBigqueryNumericKind = (field: {
    type?: string;
    precision?: string;
    scale?: string;
}): ResultNumericKind | null => {
    const declared = (value: string | undefined): number | null =>
        value !== undefined && value !== '' ? Number(value) : null;
    const declaredScale = declared(field.scale);
    const declaredPrecision = declared(field.precision);
    switch (field.type) {
        case BigqueryFieldType.INTEGER:
        case BigqueryFieldType.INT64:
            return { kind: 'integer' };
        case BigqueryFieldType.FLOAT:
        case BigqueryFieldType.FLOAT64:
            return { kind: 'float' };
        case BigqueryFieldType.NUMERIC:
            return { kind: 'decimal', scale: declaredScale ?? 9 };
        case BigqueryFieldType.BIGNUMERIC:
            return declaredScale !== null &&
                declaredPrecision !== null &&
                declaredPrecision <= 38
                ? { kind: 'decimal', scale: declaredScale }
                : null;
        default:
            return null;
    }
};

type TableSchema = {
    fields: SchemaFields[];
};

type SchemaFields = Required<
    Pick<bigquery.ITableFieldSchema, 'name' | 'type'>
> &
    Pick<bigquery.ITableFieldSchema, 'mode' | 'fields'>;

const isSchemaFields = (
    rawSchemaFields: bigquery.ITableFieldSchema[],
): rawSchemaFields is SchemaFields[] =>
    rawSchemaFields.every((field) => field.type && field.name);

const isTableSchema = (schema: bigquery.ITableSchema): schema is TableSchema =>
    !!schema && !!schema.fields && isSchemaFields(schema.fields);

const BIGQUERY_REPEATED_MODE = 'REPEATED';

const isRecordType = (type: string) =>
    type === BigqueryFieldType.RECORD || type === BigqueryFieldType.STRUCT;

type FlattenedSchemaField = {
    path: string;
    type: string;
    shape: WarehouseNestedColumnShape | undefined;
};

/**
 * Walks nested RECORD fields depth-first, emitting every node under its dotted
 * path. A record node is kept alongside its children so the container column
 * still resolves; the shape says whether it is a struct, an array, or both.
 */
const flattenSchemaFields = (
    fields: bigquery.ITableFieldSchema[],
    prefix = '',
): FlattenedSchemaField[] =>
    fields.flatMap((field) => {
        if (!field.name || !field.type) return [];
        const path = prefix ? `${prefix}.${field.name}` : field.name;
        const repeated = field.mode === BIGQUERY_REPEATED_MODE;
        const record = isRecordType(field.type);
        const node: FlattenedSchemaField = {
            path,
            type: field.type,
            shape: repeated || record ? { repeated, record } : undefined,
        };
        return record
            ? [node, ...flattenSchemaFields(field.fields ?? [], path)]
            : [node];
    });

const parseRow = (row: Record<string, AnyType>[]) =>
    Object.fromEntries(
        Object.entries(row).map(([name, value]) => [name, parseCell(value)]),
    );

type BigqueryError = {
    errors: bigquery.IErrorProto[];
};

export class BigquerySqlBuilder extends WarehouseBaseSqlBuilder {
    readonly type = WarehouseTypes.BIGQUERY;

    getAdapterType(): SupportedDbtAdapter {
        return SupportedDbtAdapter.BIGQUERY;
    }

    getMetricSql(sql: string, metric: Metric): string {
        switch (metric.type) {
            case MetricType.PERCENTILE:
                return `APPROX_QUANTILES(${sql}, 100)[OFFSET(${
                    metric.percentile ?? 50
                })]`;
            case MetricType.MEDIAN:
                return `APPROX_QUANTILES(${sql}, 100)[OFFSET(50)]`;
            default:
                return super.getMetricSql(sql, metric);
        }
    }

    getFieldQuoteChar(): string {
        return '`';
    }

    getFloatingType(): string {
        return 'FLOAT64';
    }

    escapeString(value: string): string {
        if (typeof value !== 'string') {
            return value;
        }

        return (
            normalizeUnicode(value)
                // BigQuery uses backslash escaping for single quotes
                .replaceAll('\\', '\\\\')
                .replaceAll("'", "\\'")
                .replaceAll('"', '\\"')
                // Remove null bytes
                .replaceAll('\0', '')
        );
    }

    castToTimestamp(date: Date): string {
        // BigQuery uses TIMESTAMP function with ISO 8601 format
        return `TIMESTAMP('${date.toISOString()}')`;
    }

    castToDate(date: Date): string {
        // BigQuery does not coerce between DATE and TIMESTAMP
        return `DATE '${date.toISOString().slice(0, 10)}'`;
    }

    castToNaiveTimestamp(date: Date): string {
        // DATETIME is BigQuery's zoneless timestamp type
        return `DATETIME '${date.toISOString().slice(0, 19).replace('T', ' ')}'`;
    }

    getIntervalSql(value: number, unit: TimeIntervalUnit): string {
        // BigQuery uses INTERVAL with value and keyword unit (no quotes)
        const unitStr = BigquerySqlBuilder.intervalUnitsSingular[unit];
        return `INTERVAL ${value} ${unitStr}`;
    }

    getTimestampDiffSeconds(
        startTimestampSql: string,
        endTimestampSql: string,
    ): string {
        // BigQuery uses TIMESTAMP_DIFF function
        return `TIMESTAMP_DIFF(${endTimestampSql}, ${startTimestampSql}, SECOND)`;
    }

    getMedianSql(valueSql: string): string {
        // BigQuery uses APPROX_QUANTILES for median
        return `APPROX_QUANTILES(${valueSql}, 100)[OFFSET(50)]`;
    }

    buildArray(elements: string[]): string {
        // BigQuery array construction syntax
        return `[${elements.join(', ')}]`;
    }

    buildArrayAgg(expression: string, orderBy?: string): string {
        // BigQuery uses ARRAY_AGG function
        if (orderBy) {
            return `ARRAY_AGG(${expression} ORDER BY ${orderBy})`;
        }
        return `ARRAY_AGG(${expression})`;
    }

    getUnnestSql(args: UnnestSqlArgs): UnnestSql {
        return getBigqueryUnnestSql(args);
    }
}

type UnknownRecord = { [key: string]: unknown };

type GoogleOauthTokenError = {
    error: string;
    errorDescription: string | undefined;
    errorSubtype: string | undefined;
};

const isRecord = (value: unknown): value is UnknownRecord =>
    typeof value === 'object' && value !== null;

const readString = (record: UnknownRecord, key: string): string | undefined => {
    const value = record[key];
    return typeof value === 'string' ? value : undefined;
};

export const getGoogleOauthTokenError = (
    error: unknown,
): GoogleOauthTokenError | undefined => {
    if (!isRecord(error)) return undefined;
    const response = isRecord(error.response) ? error.response : undefined;
    const status = response?.status ?? error.status;
    if (status !== 400) return undefined;
    const data =
        response && isRecord(response.data) ? response.data : undefined;
    if (!data) return undefined;
    const code = readString(data, 'error');
    if (code === undefined) return undefined;
    return {
        error: code,
        errorDescription: readString(data, 'error_description'),
        errorSubtype: readString(data, 'error_subtype'),
    };
};

export type BigqueryExternalAccountCredentials = {
    type: 'external_account';
    audience: string;
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt';
    token_url: 'https://sts.googleapis.com/v1/token';
    subject_token_supplier: { getSubjectToken: () => Promise<string> };
};

export type BigqueryWarehouseClientOptions = {
    bigqueryExternalAccount?: BigqueryExternalAccountCredentials;
    allowedBigqueryApiEndpointHosts?: readonly string[];
    agentSession?: boolean;
    agentJobControls?: boolean;
};

const isPartitionGranularity = (
    value: string | undefined,
): value is PartitionGranularity =>
    Object.values<string | undefined>(PartitionGranularity).includes(value);

const getTablePartitioningFromMetadata = (
    metadata: bigquery.ITable,
): TablePartitioning | null => {
    const requiresPartitionFilter = Boolean(
        metadata.requirePartitionFilter ??
        metadata.timePartitioning?.requirePartitionFilter,
    );
    if (metadata.timePartitioning) {
        return {
            partitionColumn: {
                // No field means ingestion-time partitioning.
                field: metadata.timePartitioning.field ?? '_PARTITIONTIME',
                partitionType: PartitionType.DATE,
            },
            granularity: isPartitionGranularity(metadata.timePartitioning.type)
                ? metadata.timePartitioning.type
                : null,
            requiresPartitionFilter,
        };
    }
    if (metadata.rangePartitioning?.field) {
        return {
            partitionColumn: {
                field: metadata.rangePartitioning.field,
                partitionType: PartitionType.RANGE,
            },
            granularity: null,
            requiresPartitionFilter,
        };
    }
    return null;
};

// Lets service identities query Drive-backed external tables (e.g. Google Sheets) shared with them.
const BIGQUERY_SERVICE_IDENTITY_SCOPES = [
    'https://www.googleapis.com/auth/drive.readonly',
];

export class BigqueryWarehouseClient extends WarehouseBaseClient<CreateBigqueryCredentials> {
    private static readonly MAX_LABELS = 64;

    private static readonly AGENT_IDENTITY_LABEL_KEYS = [
        'agent_surface',
        'agent_client',
        'agent_uuid',
        'user_uuid',
    ];

    // Kept ahead of other labels so attribution survives the label limit.
    private static readonly PRIORITY_LABEL_KEYS = [
        'agent',
        ...BigqueryWarehouseClient.AGENT_IDENTITY_LABEL_KEYS,
    ];

    client: BigQuery;

    private readonly agentJobControls: boolean;

    constructor(
        credentials: CreateBigqueryCredentials,
        options?: BigqueryWarehouseClientOptions,
    ) {
        super(
            credentials,
            new BigquerySqlBuilder(credentials.startOfWeek),
            options,
        );
        this.agentJobControls = options?.agentJobControls ?? false;
        try {
            BigqueryWarehouseClient.assertAllowedApiEndpoint(
                credentials,
                options?.allowedBigqueryApiEndpointHosts,
            );
            this.client = new BigQuery({
                projectId: credentials.executionProject || credentials.project,
                // empty string is not a valid value for location
                location: credentials.location || undefined,
                maxRetries: credentials.retries,
                apiEndpoint: credentials.accessUrl || undefined,

                ...BigqueryWarehouseClient.getAuthenticationOptions(
                    credentials,
                    options,
                ),
            });
        } catch (e: unknown) {
            throw new WarehouseConnectionError(
                `Failed connection to ${credentials.project} in ${
                    credentials.location
                }. ${getErrorMessage(e)}`,
            );
        }
    }

    private static usesOwnServiceAccountKey(
        credentials: CreateBigqueryCredentials,
    ): boolean {
        switch (credentials.authenticationType) {
            case BigqueryAuthenticationType.PRIVATE_KEY:
            case undefined:
                return (
                    getBigqueryKeyfileCredentials(credentials.keyfileContents)
                        .type === 'service_account'
                );
            case BigqueryAuthenticationType.SSO:
            case BigqueryAuthenticationType.ADC:
            case BigqueryAuthenticationType.WORKLOAD_IDENTITY_FEDERATION:
                return false;
            default:
                return assertUnreachable(
                    credentials.authenticationType,
                    'Unknown BigQuery authentication type',
                );
        }
    }

    static assertAllowedApiEndpoint(
        credentials: CreateBigqueryCredentials,
        allowedHosts: readonly string[] = [],
    ): void {
        const accessUrl = credentials.accessUrl?.trim();
        if (
            !accessUrl ||
            BigqueryWarehouseClient.usesOwnServiceAccountKey(credentials)
        ) {
            return;
        }
        let url: URL;
        try {
            url = new URL(
                /^\w+:\/\//.test(accessUrl)
                    ? accessUrl
                    : `https://${accessUrl}`,
            );
        } catch {
            throw new WarehouseConnectionError(
                'BigQuery API endpoint is not a valid URL.',
            );
        }
        const hostname = url.hostname.toLowerCase();
        const isGoogleApiHost =
            hostname === 'googleapis.com' ||
            hostname.endsWith('.googleapis.com');
        const isInstanceAllowedHost = allowedHosts.some(
            (allowedHost) => allowedHost.trim().toLowerCase() === hostname,
        );
        if (
            url.protocol !== 'https:' ||
            url.username ||
            url.password ||
            (!isGoogleApiHost && !isInstanceAllowedHost)
        ) {
            throw new WarehouseConnectionError(
                'A custom BigQuery API endpoint must be an https googleapis.com host or a host this instance allows, unless the connection uses a service account key.',
            );
        }
    }

    private static getAuthenticationOptions(
        credentials: CreateBigqueryCredentials,
        options: BigqueryWarehouseClientOptions | undefined,
    ): Pick<BigQueryOptions, 'credentials' | 'scopes'> {
        switch (credentials.authenticationType) {
            case BigqueryAuthenticationType.ADC:
                // Support ADC via workforce identity federation / external_account configuration.
                // In this case we should rely on ADC at runtime and not pass explicit credentials.
                return { scopes: BIGQUERY_SERVICE_IDENTITY_SCOPES };
            case BigqueryAuthenticationType.WORKLOAD_IDENTITY_FEDERATION:
                if (!options?.bigqueryExternalAccount) {
                    throw new WarehouseConnectionError(
                        'BigQuery workload identity federation credentials are unavailable.',
                    );
                }
                return {
                    credentials: options.bigqueryExternalAccount,
                    scopes: BIGQUERY_SERVICE_IDENTITY_SCOPES,
                };
            case BigqueryAuthenticationType.PRIVATE_KEY:
            case BigqueryAuthenticationType.SSO:
            case undefined: {
                const keyfileCredentials = getBigqueryKeyfileCredentials(
                    credentials.keyfileContents,
                );
                // User refresh tokens keep the scopes granted at consent.
                return keyfileCredentials.type === 'authorized_user'
                    ? { credentials: keyfileCredentials }
                    : {
                          credentials: keyfileCredentials,
                          scopes: BIGQUERY_SERVICE_IDENTITY_SCOPES,
                      };
            }
            default:
                return assertUnreachable(
                    credentials.authenticationType,
                    'Unknown BigQuery authentication type',
                );
        }
    }

    static isBigqueryError(error: unknown): error is BigqueryError {
        return error !== null && typeof error === 'object' && 'errors' in error;
    }

    private usesUserRefreshToken(): boolean {
        switch (this.credentials.authenticationType) {
            case BigqueryAuthenticationType.ADC:
            case BigqueryAuthenticationType.WORKLOAD_IDENTITY_FEDERATION:
                return false;
            case BigqueryAuthenticationType.PRIVATE_KEY:
            case BigqueryAuthenticationType.SSO:
            case undefined:
                return (
                    this.credentials.keyfileContents?.type === 'authorized_user'
                );
            default:
                return assertUnreachable(
                    this.credentials.authenticationType,
                    'Unknown BigQuery authentication type',
                );
        }
    }

    private translateGoogleOauthTokenError(error: unknown): Error | undefined {
        const tokenError = getGoogleOauthTokenError(error);
        if (tokenError?.error !== 'invalid_grant') {
            return undefined;
        }
        const details = [
            tokenError.errorDescription
                ? `invalid_grant: ${tokenError.errorDescription}`
                : 'invalid_grant',
            ...(tokenError.errorSubtype ? [tokenError.errorSubtype] : []),
        ].join('; ');

        if (this.usesUserRefreshToken()) {
            return new BigqueryTokenError(
                `${BIGQUERY_TOKEN_ERROR_MESSAGE_MARKER} (${details}). Reconnect your BigQuery account in personal settings.`,
            );
        }
        return new WarehouseConnectionError(
            `Google rejected the BigQuery credentials (${details}).`,
        );
    }

    private throwIfGoogleOauthTokenError(error: unknown): void {
        const translated = this.translateGoogleOauthTokenError(error);
        if (translated) {
            throw translated;
        }
    }

    /**
     * Sanitize label key and values.
     * Keys and values can contain only lowercase letters, numeric characters, underscores, and dashes. All characters must use UTF-8 encoding, and international characters are allowed.
     * But also, keys can't be longer than 60 characters, or empty.
     *
     * Defensive String() coercion: the TS type promises `Record<string, string>`
     * but callers (warehouse `queryTags`) can drift — a non-string value here
     * would crash the whole job at `.toLowerCase()`, taking down every
     * downstream sync/query. The warn log surfaces the rogue key so the
     * source can be fixed.
     */
    static sanitizeLabelsWithValues(
        labels?: Record<string, string>,
    ): Record<string, string> | undefined {
        if (!labels) return undefined;
        const entries = Object.entries(labels);
        const isPriority = (key: string) =>
            BigqueryWarehouseClient.PRIORITY_LABEL_KEYS.includes(key);
        const orderedEntries = [
            ...entries.filter(([key]) => isPriority(key)),
            ...entries.filter(
                ([key]) =>
                    !isPriority(key) && !key.startsWith('user_attribute_'),
            ),
            ...entries.filter(([key]) => key.startsWith('user_attribute_')),
        ];
        return Object.fromEntries(
            orderedEntries
                .slice(0, BigqueryWarehouseClient.MAX_LABELS)
                .map(([key, value]) => [
                    sanitizeQueryTagKey(key),
                    sanitizeQueryTagValue(
                        coerceTagToString(value, {
                            caller: 'BigqueryWarehouseClient.sanitizeLabelsWithValues',
                            key,
                        }),
                    ),
                ]),
        );
    }

    static getFieldsFromResponse(response: QueryRowsResponse[2] | undefined) {
        return (response?.schema?.fields || []).reduce<
            WarehouseResults['fields']
        >((acc, field) => {
            if (field.name) {
                const numericKind = getBigqueryNumericKind(field);
                return {
                    ...acc,
                    [field.name]: {
                        type: mapFieldType(field.type),
                        ...(numericKind ? { numericKind } : {}),
                    },
                };
            }
            return acc;
        }, {});
    }

    private async createJob(
        query: string,
        options: {
            values?: AnyType[];
            tags?: Record<string, string>;
            timezone?: string;
            maximumBytesBilled?: number;
            dryRun?: boolean;
        },
    ) {
        const maximumBytesBilled =
            options.maximumBytesBilled ?? this.credentials.maximumBytesBilled;
        const tags = options?.tags;
        const labels = BigqueryWarehouseClient.sanitizeLabelsWithValues(tags);
        const identityLabels =
            this.agentJobControls && tags
                ? (BigqueryWarehouseClient.sanitizeLabelsWithValues(
                      Object.fromEntries(
                          BigqueryWarehouseClient.AGENT_IDENTITY_LABEL_KEYS.filter(
                              (key) => tags[key] !== undefined,
                          ).map((key) => [key, tags[key]]),
                      ),
                  ) ?? {})
                : {};
        return this.client.createQueryJob({
            query,
            params: options?.values,
            useLegacySql: false,
            ...(this.agentJobControls || options.dryRun
                ? { useQueryCache: false }
                : {}),
            ...(options.dryRun ? { dryRun: true } : {}),
            // BigQuery has no session timezone; the `time_zone` connection
            // property is the per-job equivalent — naive DATETIME coercions
            // and offset-less literals are read in this zone.
            connectionProperties: options?.timezone
                ? [{ key: 'time_zone', value: options.timezone }]
                : undefined,
            maximumBytesBilled: maximumBytesBilled
                ? `${maximumBytesBilled}`
                : undefined,
            priority: this.credentials.priority,
            jobTimeoutMs:
                this.credentials.timeoutSeconds &&
                this.credentials.timeoutSeconds * 1000,
            labels: this.agentJobControls
                ? {
                      agent: 'true',
                      ...identityLabels,
                      ...Object.fromEntries(
                          Object.entries(labels ?? {})
                              .filter(
                                  ([key]) =>
                                      key !== 'agent' &&
                                      !Object.hasOwn(identityLabels, key),
                              )
                              .slice(
                                  0,
                                  BigqueryWarehouseClient.MAX_LABELS -
                                      1 -
                                      Object.keys(identityLabels).length,
                              ),
                      ),
                  }
                : labels,
        });
    }

    private async getJob(id: string, location: string) {
        const [job] = await this.client
            .job(id, {
                location, // Bigquery can't find a job unless we define the location.
            })
            .get({
                autoCreate: false,
            });
        return job;
    }

    static getExecutionStats(
        jobId: string | null,
        statistics: bigquery.IJobStatistics | undefined,
    ): WarehouseExecutionStats {
        const toNumber = (value: string | undefined): number | null => {
            if (value === undefined) return null;
            const parsed = Number(value);
            return Number.isFinite(parsed) ? parsed : null;
        };
        const startTime = toNumber(statistics?.startTime);
        const endTime = toNumber(statistics?.endTime);
        return {
            jobId,
            bytesProcessed: toNumber(
                statistics?.query?.totalBytesProcessed ??
                    statistics?.totalBytesProcessed,
            ),
            bytesBilled: toNumber(statistics?.query?.totalBytesBilled),
            executionTimeMs:
                startTime !== null && endTime !== null
                    ? endTime - startTime
                    : null,
            cacheHit: statistics?.query?.cacheHit ?? null,
        };
    }

    private async getJobResultsMetadata(job: Job) {
        // Get the full api response but we can request zero rows
        const [, , response] = await job.getQueryResults({
            autoPaginate: false, // v. important, without this we wouldn't get the apiResponse object
            maxApiCalls: 1, // only allow one api call - not sure how essential this is
            maxResults: 0, // don't fetch any results
        });
        return response;
    }

    private async streamResults(
        job: Job,
        streamCallback: (
            data: WarehouseResults['rows'],
        ) => void | Promise<void>,
        options: QueryResultsOptions = {},
    ) {
        const processRows = createRowBatchProcessor(parseRow, streamCallback);
        let nextQuery: QueryResultsOptions | null = options;
        while (nextQuery) {
            const [rows, query, response]: QueryRowsResponse =
                // eslint-disable-next-line no-await-in-loop
                await job.getQueryResults({
                    ...nextQuery,
                    autoPaginate: false,
                    maxResults: BIGQUERY_RESULTS_PAGE_SIZE,
                    skipParsing: true,
                });
            if (rows.length > 0) {
                if (!response?.schema) {
                    throw new WarehouseQueryError(
                        'Query response has no schema',
                    );
                }
                for (
                    let offset = 0;
                    offset < rows.length;
                    offset += BIGQUERY_CONVERSION_BATCH_SIZE
                ) {
                    // eslint-disable-next-line no-underscore-dangle
                    const converted = BigQuery.mergeSchemaWithRows_(
                        response.schema,
                        rows.slice(
                            offset,
                            offset + BIGQUERY_CONVERSION_BATCH_SIZE,
                        ),
                        {
                            wrapIntegers: options.wrapIntegers ?? false,
                            parseJSON: options.parseJSON ?? false,
                        },
                    );
                    // eslint-disable-next-line no-await-in-loop
                    await processRows(converted);
                }
            }
            nextQuery = query ?? null;
        }
    }

    async streamQuery(
        query: string,
        streamCallback: (data: WarehouseResults) => void | Promise<void>,
        options: {
            values?: AnyType[];
            tags?: Record<string, string>;
            timezone?: string;
            maximumBytesBilled?: number;
        },
    ): Promise<void> {
        try {
            const [job] = await this.createJob(query, options);

            const resultsMetadata = await this.getJobResultsMetadata(job);

            const fields =
                BigqueryWarehouseClient.getFieldsFromResponse(resultsMetadata);

            await this.streamResults(job, (chunk) =>
                streamCallback({ fields, rows: chunk }),
            );
        } catch (e: unknown) {
            this.throwIfGoogleOauthTokenError(e);
            if (BigqueryWarehouseClient.isBigqueryError(e)) {
                const responseError: bigquery.IErrorProto | undefined =
                    e?.errors[0];
                if (responseError) {
                    throw this.parseError(responseError, query);
                }
            }
            throw e;
        }
    }

    static async getTableMetadata(
        dataset: Dataset,
        table: string,
    ): Promise<[string, string, string, TableSchema]> {
        const [metadata] = await dataset.table(table).getMetadata();

        return [
            dataset.projectId,
            dataset.id!,
            table,
            isTableSchema(metadata?.schema) ? metadata.schema : { fields: [] },
        ];
    }

    async getCatalog(
        requests: {
            database: string;
            schema: string;
            table: string;
        }[],
    ) {
        const tablesMetadata = await processPromisesInBatches(
            requests,
            DEFAULT_BATCH_SIZE,
            async ({ database, schema, table }) => {
                const dataset: Dataset = new Dataset(this.client, schema, {
                    projectId: database,
                });

                return BigqueryWarehouseClient.getTableMetadata(
                    dataset,
                    table,
                ).catch((e) => {
                    this.throwIfGoogleOauthTokenError(e);
                    // BigQuery reports a table the credentials can't read as
                    // "denied (or it may not exist)", so treat it like 404:
                    // the model compiles without warehouse types instead of
                    // failing the whole project. Other 403s (rate limit,
                    // quota, API disabled) still fail the refresh.
                    if (e?.code === 404) {
                        return undefined;
                    }
                    if (
                        e?.code === 403 &&
                        BigqueryWarehouseClient.isBigqueryError(e) &&
                        e.errors.some(({ reason }) => reason === 'accessDenied')
                    ) {
                        console.warn(
                            `Skipping table metadata for '${database}.${schema}.${table}': ${getErrorMessage(
                                e,
                            )}`,
                        );
                        return undefined;
                    }
                    throw new WarehouseConnectionError(
                        `Failed to fetch table metadata for '${database}.${schema}.${table}'. ${getErrorMessage(
                            e,
                        )}`,
                    );
                });
            },
        );

        return tablesMetadata.reduce<WarehouseCatalog>((acc, result) => {
            if (result) {
                const [database, schema, table, tableSchema] = result;
                const columns = replaceCatalogTable(
                    acc,
                    database,
                    schema,
                    table,
                );
                flattenSchemaFields(tableSchema.fields).forEach(
                    ({ path, type, shape }) => {
                        columns[path] = mapFieldType(type);
                        setCatalogTimestampDomain(
                            acc,
                            database,
                            schema,
                            table,
                            path,
                            getBigqueryTimestampDomain(type),
                        );
                        setCatalogNestedColumnShape(
                            acc,
                            database,
                            schema,
                            table,
                            path,
                            shape,
                        );
                    },
                );
            }

            return acc;
        }, createNullPrototypeRecord());
    }

    async getSchemaColumns(
        schemas: { database: string; schema: string }[],
    ): Promise<WarehouseCatalog> {
        const rows = await Promise.all(
            schemas.map(async ({ database, schema }) => {
                const [columns] = await this.client
                    .query(
                        `SELECT table_name, column_name, data_type
                         FROM \`${database}.${schema}.INFORMATION_SCHEMA.COLUMNS\`
                         ORDER BY table_name, ordinal_position`,
                    )
                    .catch((e: unknown) => {
                        this.throwIfGoogleOauthTokenError(e);
                        throw e;
                    });
                return columns.map((column) => ({
                    table_catalog: database,
                    table_schema: schema,
                    table_name: column.table_name,
                    column_name: column.column_name,
                    // The view spells types as SQL does: NUMERIC(10, 2), ARRAY<STRING>.
                    data_type: String(column.data_type).replace(/[<(].*$/, ''),
                }));
            }),
        );
        return this.parseWarehouseCatalog(
            rows.flat(),
            mapFieldType,
            getBigqueryTimestampDomain,
        );
    }

    async getAllTables() {
        try {
            return await this.getAllTablesFromClient();
        } catch (e: unknown) {
            this.throwIfGoogleOauthTokenError(e);
            throw e;
        }
    }

    private async getAllTablesFromClient() {
        // The client defaults to the execution project, which only bills
        // jobs; tables live in the connection's project.
        const [datasets] = await this.client.getDatasets({
            projectId: this.credentials.project,
        });
        const datasetTablesResponses = await Promise.all(
            datasets.map((d) => d.getTables()),
        );

        const datasetMetadata = await Promise.all(
            datasets.map(async (dataset) => {
                try {
                    const [rows] = await this.client.query(`
                        SELECT table_name, column_name, data_type
                        FROM \`${dataset.projectId}.${dataset.id}.INFORMATION_SCHEMA.COLUMNS\`
                        WHERE is_partitioning_column = "YES"
                    `);
                    return {
                        datasetId: dataset.id,
                        partitionColumns: rows,
                    };
                } catch (error) {
                    console.error(
                        `Error fetching partition info for dataset ${
                            dataset.id
                        }: ${getErrorMessage(error)}`,
                    );
                    return {
                        datasetId: dataset.id,
                        partitionColumns: [],
                    };
                }
            }),
        );

        return datasetTablesResponses.flatMap(([tables]) =>
            tables.map((t) => {
                const datasetPartitionInfo = datasetMetadata.find(
                    (d) => d.datasetId === t.dataset.id,
                );
                const tablePartitionInfo =
                    datasetPartitionInfo?.partitionColumns.find(
                        (pc) => pc.table_name === t.id,
                    );
                const partitionColumn: PartitionColumn | undefined =
                    tablePartitionInfo
                        ? {
                              field: tablePartitionInfo.column_name,
                              partitionType:
                                  tablePartitionInfo.data_type ===
                                  BigqueryFieldType.INT64
                                      ? PartitionType.RANGE
                                      : PartitionType.DATE,
                          }
                        : undefined;

                return {
                    database: t.dataset.projectId,
                    schema: t.dataset.id!,
                    table: t.id!,
                    tableType: getWarehouseTableType(t.metadata?.type),
                    partitionColumn,
                };
            }),
        );
    }

    async getTablePartitioning(
        tableName: string,
        schema: string,
        database: string,
    ): Promise<TablePartitioning | null> {
        const dataset = new Dataset(this.client, schema, {
            projectId: database,
        });
        try {
            const [metadata] = await dataset.table(tableName).getMetadata();
            return getTablePartitioningFromMetadata(metadata);
        } catch (e: unknown) {
            this.throwIfGoogleOauthTokenError(e);
            throw e;
        }
    }

    async getFields(
        tableName: string,
        schema: string,
        database?: string,
    ): Promise<WarehouseCatalog> {
        const dataset: Dataset = new Dataset(this.client, schema, {
            projectId: database,
        });
        const [tableCatalog, tableSchema, table, metadataSchema] =
            await BigqueryWarehouseClient.getTableMetadata(
                dataset,
                tableName,
            ).catch((e: unknown) => {
                this.throwIfGoogleOauthTokenError(e);
                throw e;
            });
        const flattenedFields = flattenSchemaFields(metadataSchema.fields);
        const catalog = this.parseWarehouseCatalog(
            flattenedFields.map(({ path, type }) => ({
                table_catalog: tableCatalog,
                table_schema: tableSchema,
                table_name: table,
                column_name: path,
                data_type: type,
            })),
            mapFieldType,
            getBigqueryTimestampDomain,
        );
        flattenedFields.forEach(({ path, type, shape }) => {
            setCatalogNestedColumnShape(
                catalog,
                tableCatalog,
                tableSchema,
                table,
                path,
                shape,
            );
            if (type && mapFieldType(type) === DimensionType.TIMESTAMP) {
                setCatalogNativeType(
                    catalog,
                    tableCatalog,
                    tableSchema,
                    table,
                    path,
                    type,
                );
            }
        });
        return catalog;
    }

    parseError(error: bigquery.IErrorProto, query: string = '') {
        // if the error has no reason, return a generic error
        if (!error?.reason) {
            return new WarehouseQueryError(getErrorMessage(error));
        }
        switch (error?.reason) {
            case 'accessDenied':
                if (error.message?.includes('Drive credentials')) {
                    return new WarehouseQueryError(
                        `${error.message} ${
                            this.usesUserRefreshToken()
                                ? 'Tables backed by Google Drive files need a service account connection that the file is shared with.'
                                : 'Share the Google Drive file with the account used by this connection.'
                        }`,
                    );
                }
                return new WarehouseQueryError(
                    error?.message || 'Bigquery warehouse error: access denied',
                );

            // if query is mistyped
            case 'invalidQuery':
                // if the location is in query and the end of the message looks like "at [line:char]"
                if (error?.message && error?.location === 'query') {
                    // The query will look something like this:
                    // 'WITH user_sql AS (
                    //     SELECT * FROM `lightdash-database-staging`.`e2e_jaffle_shop`.`users`;
                    // ) select * from user_sql limit 500';
                    // We want to check for the first part of the query, if so strip the first and last lines
                    const queryMatch = query.match(
                        /(?:WITH\s+[a-zA-Z_]+\s+AS\s*\()\s*?/i,
                    );
                    // also match the line number and character number in the error message
                    const lineMatch = error.message.match(/at \[(\d+):(\d+)\]/);
                    if (lineMatch) {
                        // parse out line number and character number
                        let lineNumber = Number(lineMatch[1]) || undefined;
                        const charNumber = Number(lineMatch[2]) || undefined;
                        // if query match, subtract the number of lines from the line number
                        if (queryMatch && lineNumber && lineNumber > 1) {
                            lineNumber -= 1;
                        }
                        // re-inject the line and character number into the error message
                        const message = error.message.replace(
                            /at \[\d+:\d+\]/,
                            `at [${lineNumber}:${charNumber}]`,
                        );
                        // return a new error with the line and character number in data object
                        return new WarehouseQueryError(message, {
                            lineNumber,
                            charNumber,
                        });
                    }
                    break;
                }
                break;

            case 'stopped':
                return new WarehouseQueryError(
                    `BigQuery job was stopped. ${
                        error?.message ||
                        'This may be due to configuration issues such as maximum bytes billed limit, job timeout, or query cancellation. Please check your connection settings.'
                    }`,
                );

            case 'invalid':
                return new WarehouseQueryError(
                    `BigQuery configuration is invalid. ${
                        error?.message ||
                        'Please verify your connection settings and other advanced options.'
                    }`,
                );

            case 'quotaExceeded':
                return new WarehouseQueryError(
                    `BigQuery quota exceeded. ${
                        error?.message ||
                        'You may have reached your query quota, slots quota, or other BigQuery limits. Please check your BigQuery quotas and usage.'
                    }`,
                );

            case 'rateLimitExceeded':
                return new WarehouseQueryError(
                    `BigQuery rate limit exceeded. ${
                        error?.message ||
                        'Please wait a moment and try again, or consider reducing query frequency.'
                    }`,
                );

            default:
                break;
        }
        console.error(
            `Unknown bigquery warehouse error reason: ${JSON.stringify(
                error,
                null,
                2,
            )}`,
        );
        return new WarehouseQueryError(
            `Bigquery warehouse error: ${error?.reason}${
                error?.message ? ` - ${error.message}` : ''
            }`,
        );
    }

    async estimateQuery({
        sql,
        values,
        tags,
        timezone,
    }: WarehouseExecuteAsyncQueryArgs): Promise<WarehouseQueryEstimate> {
        try {
            const [job] = await this.createJob(sql, {
                values,
                tags,
                timezone,
                dryRun: true,
            });
            const totalBytesProcessed = Number(
                job.metadata?.statistics?.totalBytesProcessed ?? 0,
            );
            return {
                totalBytesProcessed: Number.isFinite(totalBytesProcessed)
                    ? totalBytesProcessed
                    : 0,
            };
        } catch (e: unknown) {
            this.throwIfGoogleOauthTokenError(e);
            if (BigqueryWarehouseClient.isBigqueryError(e)) {
                const responseError: bigquery.IErrorProto | undefined =
                    e?.errors[0];
                if (responseError) {
                    throw this.parseError(responseError, sql);
                }
            }
            throw e;
        }
    }

    async getQueryFields(
        sql: string,
        { tags, values }: { tags: Record<string, string>; values?: AnyType[] },
    ): Promise<WarehouseResults['fields']> {
        try {
            const [job] = await this.createJob(sql, {
                values,
                tags,
                dryRun: true,
            });
            return BigqueryWarehouseClient.getFieldsFromResponse(
                job.metadata?.statistics?.query,
            );
        } catch (e: unknown) {
            this.throwIfGoogleOauthTokenError(e);
            if (BigqueryWarehouseClient.isBigqueryError(e)) {
                const responseError: bigquery.IErrorProto | undefined =
                    e?.errors[0];
                if (responseError) {
                    throw this.parseError(responseError, sql);
                }
            }
            throw e;
        }
    }

    async executeAsyncQuery(
        {
            sql,
            values,
            tags,
            timezone,
            maximumBytesBilled,
        }: WarehouseExecuteAsyncQueryArgs,
        resultsStreamCallback?: (
            rows: WarehouseResults['rows'],
            fields: WarehouseResults['fields'],
        ) => void,
    ): Promise<WarehouseExecuteAsyncQuery> {
        try {
            const queryPhaseStart = performance.now();
            const [job] = await this.createJob(sql, {
                tags,
                timezone,
                maximumBytesBilled,
            });

            if (!job.id) {
                throw new WarehouseQueryError(
                    'Missing BigQuery job ID. Please contact support.',
                );
            }

            if (!job.location) {
                throw new WarehouseQueryError(
                    'Missing BigQuery job location. Please contact support.',
                );
            }

            await this.awaitJobCompletion(job);

            const resultsMetadata = await this.getJobResultsMetadata(job);
            const queryMs = performance.now() - queryPhaseStart;
            const startTime = job.metadata?.statistics?.startTime;
            const endTime = job.metadata?.statistics?.endTime;
            const totalRows: number = resultsMetadata?.totalRows
                ? parseInt(resultsMetadata.totalRows, 10)
                : 1;
            const fields =
                BigqueryWarehouseClient.getFieldsFromResponse(resultsMetadata);

            // If a callback is provided, stream the results to the callback
            let fetchMs = 0;
            if (resultsStreamCallback) {
                const fetchPhaseStart = performance.now();
                await this.streamResults(job, (row) =>
                    resultsStreamCallback(row, fields),
                );
                fetchMs = performance.now() - fetchPhaseStart;
            }

            return {
                queryId: job.id,
                queryMetadata: {
                    type: WarehouseTypes.BIGQUERY,
                    jobLocation: job.location,
                },
                totalRows,
                durationMs: startTime && endTime ? endTime - startTime : 0,
                phaseTimings: { query: queryMs, fetch: fetchMs },
                executionStats: BigqueryWarehouseClient.getExecutionStats(
                    job.id,
                    job.metadata?.statistics,
                ),
            };
        } catch (e: unknown) {
            this.throwIfGoogleOauthTokenError(e);
            if (BigqueryWarehouseClient.isBigqueryError(e)) {
                const responseError: bigquery.IErrorProto | undefined =
                    e?.errors[0];
                if (responseError) {
                    throw this.parseError(responseError, sql);
                }
            }
            throw e;
        }
    }

    private async awaitJobCompletion(job: Job): Promise<void> {
        return new Promise((resolve, reject) => {
            job.on('complete', () => {
                resolve();
            });
            job.on('error', (error) => {
                reject(error);
            });
        });
    }

    /** Lists datasets with a service account key; a metadata call, no queries run */
    static async getDatasetsWithKeyfile(
        keyfileContents: Record<string, unknown>,
    ): Promise<BigqueryDataset[]> {
        const credentials = getBigqueryKeyfileCredentials(keyfileContents);
        const projectId = keyfileContents.project_id;
        if (typeof projectId !== 'string') {
            throw new ParameterError('The key file has no project_id');
        }
        const [datasets] = await new BigQuery({
            projectId,
            credentials,
        }).getDatasets({ autoPaginate: false, maxResults: 1000 });
        return datasets.map((dataset) => ({
            projectId: dataset.projectId ?? projectId,
            location: dataset.location,
            datasetId: dataset.id!,
            sizeBytes: null,
        }));
    }

    static async getDatabases(
        projectId: string,
        refresh_token: string,
        bigqueryClient: {
            getDatasets: () => Promise<DatasetsResponse>;
            query: (query: string) => Promise<QueryRowsResponse>;
        } = new BigQuery({
            projectId,
            credentials: {
                type: 'authorized_user',
                client_id: process.env.AUTH_GOOGLE_OAUTH2_CLIENT_ID,
                client_secret: process.env.AUTH_GOOGLE_OAUTH2_CLIENT_SECRET,
                refresh_token,
            },
        }),
    ): Promise<BigqueryDataset[]> {
        const datasets = await bigqueryClient.getDatasets();
        const databases = await Promise.all(
            datasets[0].map(async (dataset, index) => {
                let sizeBytes: number | null = null;
                if (index < 25) {
                    try {
                        const [rows] = await bigqueryClient.query(
                            `SELECT SUM(size_bytes) AS sizeBytes FROM \`${dataset.projectId}.${dataset.id}.__TABLES__\``,
                        );
                        const size = Number(rows[0]?.sizeBytes);
                        sizeBytes = Number.isFinite(size) ? size : null;
                    } catch {
                        sizeBytes = null;
                    }
                }

                return {
                    projectId: dataset.projectId,
                    location: dataset.location,
                    datasetId: dataset.id!,
                    sizeBytes,
                };
            }),
        );
        return databases;
    }

    static async getProjectRecommendation(
        projects: BigqueryProject[],
        refreshToken: string,
        bigqueryClientFactory: (projectId: string) => {
            getDatasets: (
                options: GetDatasetsOptions,
            ) => Promise<DatasetsResponse>;
            query: (options: {
                query: string;
                location: string;
            }) => Promise<QueryRowsResponse>;
        } = (projectId) => {
            const client = new BigQuery({
                projectId,
                credentials: {
                    type: 'authorized_user',
                    client_id: process.env.AUTH_GOOGLE_OAUTH2_CLIENT_ID,
                    client_secret: process.env.AUTH_GOOGLE_OAUTH2_CLIENT_SECRET,
                    refresh_token: refreshToken,
                },
            });
            return {
                getDatasets: (options) => client.getDatasets(options),
                query: (options) =>
                    client.query(options.query, { location: options.location }),
            };
        },
    ): Promise<BigqueryProjectRecommendation> {
        const projectScores = await Promise.all(
            projects
                .slice(0, MAX_RECOMMENDATION_PROJECTS)
                .map(async ({ projectId }) => {
                    try {
                        const client = bigqueryClientFactory(projectId);
                        const [datasets] = await client.getDatasets({
                            autoPaginate: false,
                            maxResults: 1000,
                        });
                        const locationsByQualifier = new Map<string, string>();
                        datasets.forEach((dataset) => {
                            if (dataset.location) {
                                locationsByQualifier.set(
                                    dataset.location.toLowerCase(),
                                    dataset.location,
                                );
                            }
                        });
                        const locations = Array.from(
                            locationsByQualifier.entries(),
                        ).slice(0, MAX_RECOMMENDATION_REGIONS_PER_PROJECT);

                        const regionScores = await Promise.all(
                            locations.map(async ([qualifier, location]) => {
                                try {
                                    const [rows] = await client.query({
                                        query: `SELECT table_schema, SUM(total_logical_bytes) AS total_bytes FROM \`${projectId}\`.\`region-${qualifier}\`.INFORMATION_SCHEMA.TABLE_STORAGE GROUP BY table_schema`,
                                        location,
                                    });
                                    let largestDatasetSize: number | null =
                                        null;
                                    rows.forEach((row) => {
                                        const size = Number(row.total_bytes);
                                        if (
                                            Number.isFinite(size) &&
                                            (largestDatasetSize === null ||
                                                size > largestDatasetSize)
                                        ) {
                                            largestDatasetSize = size;
                                        }
                                    });
                                    return {
                                        error: false,
                                        sizeBytes: largestDatasetSize,
                                    };
                                } catch {
                                    return { error: true, sizeBytes: null };
                                }
                            }),
                        );

                        if (regionScores.some(({ error }) => error)) {
                            return { projectId, sizeBytes: null };
                        }

                        const sizeBytes = regionScores.reduce<number | null>(
                            (largestSize, regionScore) =>
                                regionScore.sizeBytes !== null &&
                                (largestSize === null ||
                                    regionScore.sizeBytes > largestSize)
                                    ? regionScore.sizeBytes
                                    : largestSize,
                            null,
                        );
                        return { projectId, sizeBytes };
                    } catch {
                        return { projectId, sizeBytes: null };
                    }
                }),
        );

        const recommendation = projectScores.reduce<{
            projectId: string | null;
            sizeBytes: number | null;
        }>(
            (largestProject, projectScore) =>
                projectScore.sizeBytes !== null &&
                (largestProject.sizeBytes === null ||
                    projectScore.sizeBytes > largestProject.sizeBytes)
                    ? projectScore
                    : largestProject,
            { projectId: null, sizeBytes: null },
        );

        return { projectId: recommendation.projectId };
    }

    static async getProjects(accessToken: string): Promise<BigqueryProject[]> {
        // Use BigQuery REST API directly instead of the SDK because:
        // - The SDK requires a projectId to instantiate, but we need to list all accessible projects first
        // - getDatabases above uses the SDK because it already has a projectId to query datasets within
        // https://cloud.google.com/bigquery/docs/reference/rest/v2/projects/list
        const fetchPage = async (
            pageToken?: string,
        ): Promise<BigqueryProject[]> => {
            const url = new URL(
                'https://bigquery.googleapis.com/bigquery/v2/projects',
            );
            url.searchParams.set('maxResults', '1000');
            if (pageToken) {
                url.searchParams.set('pageToken', pageToken);
            }

            const response = await fetch(url.toString(), {
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                },
            });

            if (!response.ok) {
                const errorText = await response.text();
                // Log full error for debugging but return sanitized message to user
                // eslint-disable-next-line no-console
                console.error(
                    `BigQuery projects API error (HTTP ${response.status}): ${errorText}`,
                );
                throw new WarehouseConnectionError(
                    `Failed to list BigQuery projects (HTTP ${response.status})`,
                );
            }

            const data = (await response.json()) as {
                projects?: Array<{
                    id: string;
                    friendlyName?: string;
                }>;
                nextPageToken?: string;
            };

            const projects: BigqueryProject[] = (data.projects ?? []).map(
                (p) => ({
                    projectId: p.id,
                    friendlyName: p.friendlyName ?? null,
                }),
            );

            if (data.nextPageToken) {
                const nextPageProjects = await fetchPage(data.nextPageToken);
                return [...projects, ...nextPageProjects];
            }

            return projects;
        };

        return fetchPage();
    }
}
