import assertUnreachable from '../utils/assertUnreachable';
import { type WeekDay } from '../utils/timeFrames';
import { type ProjectDefaults } from './lightdashProjectConfig';
import { type ProjectGroupAccess } from './projectGroupAccess';
import { type ProjectMemberRole } from './projectMemberRole';

export enum ProjectType {
    DEFAULT = 'DEFAULT',
    PREVIEW = 'PREVIEW',
    /**
     * Sample-data training project. One per organization, created only by
     * internal provisioning. Every org member gets the trainee scope set on
     * it (see `getTrainingProjectScopes` in authorization) so people can be
     * taught controls they do not hold on real projects.
     */
    TRAINING = 'TRAINING',
    /** Backend-provisioned usage metadata project, never user-configurable. */
}

const userCreatableProjectType = {
    [ProjectType.DEFAULT]: true,
    [ProjectType.PREVIEW]: true,
    [ProjectType.TRAINING]: false,
} satisfies Record<ProjectType, boolean>;

export const USER_CREATABLE_PROJECT_TYPES = Object.values(ProjectType).filter(
    (type) => userCreatableProjectType[type],
);

export enum DbtProjectType {
    DBT = 'dbt',
    DBT_CLOUD_IDE = 'dbt_cloud_ide',
    GITHUB = 'github',
    GITLAB = 'gitlab',
    BITBUCKET = 'bitbucket',
    AZURE_DEVOPS = 'azure_devops',
    NONE = 'none',
    MANIFEST = 'manifest',
}

export enum WarehouseTypes {
    BIGQUERY = 'bigquery',
    POSTGRES = 'postgres',
    REDSHIFT = 'redshift',
    SNOWFLAKE = 'snowflake',
    DATABRICKS = 'databricks',
    TRINO = 'trino',
    CLICKHOUSE = 'clickhouse',
    ATHENA = 'athena',
    DUCKDB = 'duckdb',
    FABRIC = 'fabric',
}

/**
 * Warehouse types that support optional personal credentials. BigQuery and
 * Snowflake also require the project to opt in via allowUserCredentials.
 */
export const WAREHOUSE_TYPES_WITH_OPTIONAL_USER_CREDENTIALS: WarehouseTypes[] =
    [
        WarehouseTypes.DATABRICKS,
        WarehouseTypes.TRINO,
        WarehouseTypes.BIGQUERY,
        WarehouseTypes.SNOWFLAKE,
    ];

export const supportsOptionalUserCredentials = (
    warehouseType: WarehouseTypes | undefined,
): boolean =>
    !!warehouseType &&
    WAREHOUSE_TYPES_WITH_OPTIONAL_USER_CREDENTIALS.includes(warehouseType);

export const allowsOptionalUserCredentials = (
    credentials: WarehouseCredentials | undefined,
): boolean =>
    !!credentials &&
    supportsOptionalUserCredentials(credentials.type) &&
    ((credentials.type !== WarehouseTypes.BIGQUERY &&
        credentials.type !== WarehouseTypes.SNOWFLAKE) ||
        credentials.allowUserCredentials === true);

export enum DuckdbConnectionType {
    MOTHERDUCK = 'motherduck',
    DUCKLAKE = 'ducklake',
    EMBEDDED = 'embedded',
    ANALYTICS = 'analytics',
}

export type SshTunnelConfiguration = {
    useSshTunnel?: boolean;
    sshTunnelHost?: string;
    sshTunnelPort?: number;
    sshTunnelUser?: string;
    sshTunnelPublicKey?: string;
    sshTunnelPrivateKey?: string;
};

export enum BigqueryAuthenticationType {
    SSO = 'sso',
    PRIVATE_KEY = 'private_key',
    ADC = 'adc', // Application Default Credentials
    WORKLOAD_IDENTITY_FEDERATION = 'workload_identity_federation',
}
export type BigqueryMaximumBytesBilledByRole = {
    [role in ProjectMemberRole]?: number;
};

export type CreateBigqueryCredentials = {
    type: WarehouseTypes.BIGQUERY;
    project: string;
    dataset: string;
    threads?: number;
    timeoutSeconds: number | undefined;
    priority: 'interactive' | 'batch' | undefined;
    authenticationType?: BigqueryAuthenticationType;
    workloadIdentityProvider?: string;
    workloadIdentityAudience?: string;
    // Index signature (not Record) so tsoa generates additionalProperties and
    // intersection-body validation preserves the keyfile fields.
    keyfileContents: { [key: string]: string }; // used for both sso and private key
    requireUserCredentials?: boolean;
    allowUserCredentials?: boolean;
    retries: number | undefined;
    location: string | undefined;
    maximumBytesBilled: number | undefined;
    // Per-role and AI agent overrides of maximumBytesBilled; 0 means no limit.
    maximumBytesBilledByRole?: BigqueryMaximumBytesBilledByRole;
    agentMaximumBytesBilled?: number;
    /** Show a dry-run bytes estimate in the explorer and SQL runner. */
    estimateQueryBytes?: boolean;
    /** Ask users to confirm before running a query estimated above this. */
    confirmEstimatedBytesAbove?: number;
    /** Refuse AI agent queries whose dry-run estimate is above this. */
    agentMaximumEstimatedBytes?: number;
    startOfWeek?: WeekDay | null;
    dataTimezone?: string;
    executionProject?: string;
    accessUrl?: string;
};
export const sensitiveCredentialsFieldNames = [
    'user',
    'password',
    'keyfileContents',
    'personalAccessToken',
    'privateKey',
    'privateKeyPass',
    'sshTunnelPrivateKey',
    'sslcert',
    'sslkey',
    'sslrootcert',
    'token',
    'refreshToken',
    'oauthClientId',
    'oauthClientSecret',
    'accessKeyId',
    'secretAccessKey',
    'sessionToken',
    'clientSecret',
] as const;
export type SensitiveCredentialsFieldNames =
    (typeof sensitiveCredentialsFieldNames)[number];
export type BigqueryCredentials = Omit<
    CreateBigqueryCredentials,
    SensitiveCredentialsFieldNames
>;

export enum DatabricksAuthenticationType {
    PERSONAL_ACCESS_TOKEN = 'personal_access_token',
    OAUTH_M2M = 'oauth_m2m',
    OAUTH_U2M = 'oauth_u2m',
}

export enum AthenaAuthenticationType {
    ACCESS_KEY = 'access_key',
    IAM_ROLE = 'iam_role',
    // Lightdash's Google workload identity, exchanged for credentials on
    // `assumeRoleArn` with sts:AssumeRoleWithWebIdentity.
    WEB_IDENTITY = 'web_identity',
}

export const usesAwsWebIdentity = (
    credentials:
        | { type: WarehouseTypes; authenticationType?: string }
        | undefined,
) =>
    credentials?.type === WarehouseTypes.ATHENA &&
    credentials.authenticationType === AthenaAuthenticationType.WEB_IDENTITY;

export const usesBigqueryWorkloadIdentity = (
    credentials:
        | { type: WarehouseTypes; authenticationType?: string }
        | undefined,
): credentials is {
    type: WarehouseTypes.BIGQUERY;
    authenticationType: BigqueryAuthenticationType.WORKLOAD_IDENTITY_FEDERATION;
} =>
    credentials?.type === WarehouseTypes.BIGQUERY &&
    credentials.authenticationType ===
        BigqueryAuthenticationType.WORKLOAD_IDENTITY_FEDERATION;

export type CreateDatabricksCredentials = {
    type: WarehouseTypes.DATABRICKS;
    catalog?: string;
    // this supposed to be a `schema` but changing it will break for existing customers
    database: string;
    serverHostName: string;
    httpPath: string;
    authenticationType?: DatabricksAuthenticationType;
    personalAccessToken?: string; // Optional when using OAuth
    refreshToken?: string; // Refresh token for OAuth, used to generate a new access token
    token?: string; // Access token for OAuth, has a low expiry time (1 hour)
    oauthClientId?: string; // OAuth M2M client ID (Service Principal)
    oauthClientSecret?: string; // OAuth M2M client secret (Service Principal)
    // Public OAuth app (PKCE, no secret) users sign in with on this project
    userOauthClientId?: string;
    requireUserCredentials?: boolean;
    startOfWeek?: WeekDay | null;
    dataTimezone?: string;
    compute?: Array<{
        name: string;
        httpPath: string;
    }>;
};
export type DatabricksCredentials = Omit<
    CreateDatabricksCredentials,
    SensitiveCredentialsFieldNames
>;

export type SslConfiguration = {
    sslmode?: string;
    sslcertFileName?: string;
    sslcert?: string | null; // file content
    sslkeyFileName?: string;
    sslkey?: string | null; // file content
    sslrootcertFileName?: string;
    sslrootcert?: string | null; // file content
};

export type CreatePostgresCredentials = SshTunnelConfiguration &
    SslConfiguration & {
        type: WarehouseTypes.POSTGRES;
        host: string;
        user: string;
        password: string;
        requireUserCredentials?: boolean;
        port: number;
        dbname: string;
        schema: string;
        threads?: number;
        keepalivesIdle?: number;
        searchPath?: string;
        role?: string;
        startOfWeek?: WeekDay | null;
        dataTimezone?: string;
        timeoutSeconds?: number;
    };
export type PostgresCredentials = Omit<
    CreatePostgresCredentials,
    SensitiveCredentialsFieldNames
>;
export type CreateTrinoCredentials = {
    type: WarehouseTypes.TRINO;
    host: string;
    user: string;
    password: string;
    requireUserCredentials?: boolean;
    port: number;
    dbname: string;
    schema: string;
    http_scheme: string;
    source?: string;
    startOfWeek?: WeekDay | null;
    dataTimezone?: string;
};
export type TrinoCredentials = Omit<
    CreateTrinoCredentials,
    SensitiveCredentialsFieldNames
>;
export type CreateClickhouseCredentials = {
    type: WarehouseTypes.CLICKHOUSE;
    host: string;
    user: string;
    password: string;
    requireUserCredentials?: boolean;
    port: number;
    schema: string;
    secure?: boolean;
    startOfWeek?: WeekDay | null;
    dataTimezone?: string;
    timeoutSeconds?: number;
};
export type ClickhouseCredentials = Omit<
    CreateClickhouseCredentials,
    SensitiveCredentialsFieldNames
>;

export type CreateAthenaCredentials = {
    type: WarehouseTypes.ATHENA;
    region: string;
    database: string;
    schema: string;
    s3StagingDir: string;
    s3DataDir?: string;
    authenticationType?: AthenaAuthenticationType;
    accessKeyId?: string;
    secretAccessKey?: string;
    sessionToken?: string;
    assumeRoleArn?: string;
    assumeRoleExternalId?: string;
    // Web identity auth: the token audience the role's trust policy pins as
    // accounts.google.com:oaud. Generated by Lightdash for one organization
    // and checked against that organization whenever it is used.
    webIdentityAudience?: string;
    workGroup?: string;
    threads?: number;
    numRetries?: number;
    requireUserCredentials?: boolean;
    startOfWeek?: WeekDay | null;
    dataTimezone?: string;
};

export type AthenaCredentials = Omit<
    CreateAthenaCredentials,
    SensitiveCredentialsFieldNames
>;

export enum FabricAuthenticationType {
    SERVICE_PRINCIPAL = 'service_principal',
}

export type CreateFabricCredentials = {
    type: WarehouseTypes.FABRIC;
    // SQL connection string host, e.g. xxxx.datawarehouse.fabric.microsoft.com
    host: string;
    port: number;
    database: string;
    schema: string;
    authenticationType: FabricAuthenticationType;
    tenantId: string;
    clientId: string;
    clientSecret: string;
    requireUserCredentials?: boolean;
    startOfWeek?: WeekDay | null;
    dataTimezone?: string;
    timeoutSeconds?: number;
};

export type FabricCredentials = Omit<
    CreateFabricCredentials,
    SensitiveCredentialsFieldNames
>;

export type CreateDuckdbMotherduckCredentials = {
    type: WarehouseTypes.DUCKDB;
    connectionType: DuckdbConnectionType.MOTHERDUCK;
    database: string;
    schema: string;
    token: string;
    threads?: number;
    requireUserCredentials?: boolean;
    startOfWeek?: WeekDay | null;
    dataTimezone?: string;
};
export type DuckdbMotherduckCredentials = Omit<
    CreateDuckdbMotherduckCredentials,
    SensitiveCredentialsFieldNames
>;

export type CreateDuckdbEmbeddedCredentials = {
    type: WarehouseTypes.DUCKDB;
    connectionType: DuckdbConnectionType.EMBEDDED;
    dataset: string;
    /** Set from the project's stored playground bundle version, never saved with the credentials. */
    bundleVersion?: string;
    requireUserCredentials?: boolean;
    dataTimezone?: string;
    startOfWeek?: number;
    schema?: string;
};
export type DuckdbEmbeddedCredentials = CreateDuckdbEmbeddedCredentials;

/** An identifier only: storage locations and credentials belong to the backend. */
export type DuckdbAnalyticsCredentials = {
    type: WarehouseTypes.DUCKDB;
    connectionType: DuckdbConnectionType.ANALYTICS;
    database: 'memory';
    schema: 'main';
    requireUserCredentials?: false;
    dataTimezone?: string;
    startOfWeek?: number;
};

export enum DucklakeCatalogType {
    POSTGRES = 'postgres',
    SQLITE = 'sqlite',
    DUCKDB = 'duckdb',
}

export enum DucklakeDataPathType {
    S3 = 's3',
    GCS = 'gcs',
    AZURE = 'azure',
    LOCAL = 'local',
}

export type CreateDucklakeCatalogPostgres = {
    type: DucklakeCatalogType.POSTGRES;
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
};
export type DucklakeCatalogPostgres = Omit<
    CreateDucklakeCatalogPostgres,
    'user' | 'password'
>;

export type CreateDucklakeCatalogSqlite = {
    type: DucklakeCatalogType.SQLITE;
    path: string;
};
export type DucklakeCatalogSqlite = CreateDucklakeCatalogSqlite;

export type CreateDucklakeCatalogDuckdb = {
    type: DucklakeCatalogType.DUCKDB;
    path: string;
};
export type DucklakeCatalogDuckdb = CreateDucklakeCatalogDuckdb;

export type CreateDucklakeCatalog =
    | CreateDucklakeCatalogPostgres
    | CreateDucklakeCatalogSqlite
    | CreateDucklakeCatalogDuckdb;

export type DucklakeCatalog =
    | DucklakeCatalogPostgres
    | DucklakeCatalogSqlite
    | DucklakeCatalogDuckdb;

export type CreateDucklakeDataPathS3 = {
    type: DucklakeDataPathType.S3;
    url: string;
    endpoint?: string;
    region?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    forcePathStyle?: boolean;
    useSsl?: boolean;
};
export type DucklakeDataPathS3 = Omit<
    CreateDucklakeDataPathS3,
    'accessKeyId' | 'secretAccessKey'
>;

export type CreateDucklakeDataPathGcs = {
    type: DucklakeDataPathType.GCS;
    url: string;
    hmacKeyId?: string;
    hmacSecret?: string;
};
export type DucklakeDataPathGcs = Omit<
    CreateDucklakeDataPathGcs,
    'hmacKeyId' | 'hmacSecret'
>;

export type CreateDucklakeDataPathAzure = {
    type: DucklakeDataPathType.AZURE;
    url: string;
    connectionString?: string;
    accountName?: string;
    accountKey?: string;
};
export type DucklakeDataPathAzure = Omit<
    CreateDucklakeDataPathAzure,
    'connectionString' | 'accountKey'
>;

export type CreateDucklakeDataPathLocal = {
    type: DucklakeDataPathType.LOCAL;
    path: string;
};
export type DucklakeDataPathLocal = CreateDucklakeDataPathLocal;

export type CreateDucklakeDataPath =
    | CreateDucklakeDataPathS3
    | CreateDucklakeDataPathGcs
    | CreateDucklakeDataPathAzure
    | CreateDucklakeDataPathLocal;

export type DucklakeDataPath =
    | DucklakeDataPathS3
    | DucklakeDataPathGcs
    | DucklakeDataPathAzure
    | DucklakeDataPathLocal;

export type CreateDuckdbDucklakeCredentials = {
    type: WarehouseTypes.DUCKDB;
    connectionType: DuckdbConnectionType.DUCKLAKE;
    catalog: CreateDucklakeCatalog;
    dataPath: CreateDucklakeDataPath;
    schema: string;
    catalogAlias?: string;
    threads?: number;
    requireUserCredentials?: boolean;
    startOfWeek?: WeekDay | null;
    dataTimezone?: string;
};

export type DuckdbDucklakeCredentials = Omit<
    CreateDuckdbDucklakeCredentials,
    'catalog' | 'dataPath'
> & {
    catalog: DucklakeCatalog;
    dataPath: DucklakeDataPath;
};

export type CreateDuckdbCredentials =
    | CreateDuckdbMotherduckCredentials
    | CreateDuckdbDucklakeCredentials
    | CreateDuckdbEmbeddedCredentials
    | DuckdbAnalyticsCredentials;

export type DuckdbCredentials =
    | DuckdbMotherduckCredentials
    | DuckdbDucklakeCredentials
    | DuckdbEmbeddedCredentials
    | DuckdbAnalyticsCredentials;

/**
 * Normalize legacy credential values at decrypt time so callers receive a
 * valid discriminated union without requiring data migrations.
 * Also normalize omitted values before validating and saving credentials.
 */
export const normalizeWarehouseCredentials = <
    T extends CreateWarehouseCredentials,
>(
    credentials: T,
): T => {
    if (usesBigqueryWorkloadIdentity(credentials)) {
        return {
            ...credentials,
            keyfileContents: credentials.keyfileContents || {},
            workloadIdentityAudience:
                credentials.workloadIdentityAudience === ''
                    ? undefined
                    : credentials.workloadIdentityAudience,
        };
    }

    if (
        credentials.type === WarehouseTypes.DUCKDB &&
        (credentials as { connectionType?: DuckdbConnectionType })
            .connectionType === undefined
    ) {
        return {
            ...credentials,
            connectionType: DuckdbConnectionType.MOTHERDUCK,
        };
    }

    if (credentials.type === WarehouseTypes.SNOWFLAKE) {
        const { timeoutSeconds } = credentials as {
            timeoutSeconds?: number | string | null;
        };
        if (timeoutSeconds === '' || timeoutSeconds === null) {
            return { ...credentials, timeoutSeconds: undefined };
        }
    }

    return credentials;
};

/**
 * Top-level sensitive-field stripping does not reach into the nested
 * catalog/dataPath objects, so call this after the generic strip to
 * scrub nested credentials from a CreateDuckdbDucklakeCredentials.
 */
export const stripDucklakeNestedSensitive = (
    credentials: CreateDuckdbDucklakeCredentials,
): DuckdbDucklakeCredentials => {
    const stripCatalog = (catalog: CreateDucklakeCatalog): DucklakeCatalog => {
        switch (catalog.type) {
            case DucklakeCatalogType.POSTGRES: {
                const { user, password, ...rest } = catalog;
                return rest;
            }
            case DucklakeCatalogType.SQLITE:
            case DucklakeCatalogType.DUCKDB:
                return catalog;
            default:
                return catalog;
        }
    };
    const stripDataPath = (
        dataPath: CreateDucklakeDataPath,
    ): DucklakeDataPath => {
        switch (dataPath.type) {
            case DucklakeDataPathType.S3: {
                const { accessKeyId, secretAccessKey, ...rest } = dataPath;
                return rest;
            }
            case DucklakeDataPathType.GCS: {
                const { hmacKeyId, hmacSecret, ...rest } = dataPath;
                return rest;
            }
            case DucklakeDataPathType.AZURE: {
                const { connectionString, accountKey, ...rest } = dataPath;
                return rest;
            }
            case DucklakeDataPathType.LOCAL:
                return dataPath;
            default:
                return dataPath;
        }
    };
    return {
        ...credentials,
        catalog: stripCatalog(credentials.catalog),
        dataPath: stripDataPath(credentials.dataPath),
    };
};

export enum RedshiftAuthenticationType {
    PASSWORD = 'password',
    IAM = 'iam',
    IAM_BROWSER = 'iam_browser',
}

export type CreateRedshiftCredentials = SshTunnelConfiguration & {
    type: WarehouseTypes.REDSHIFT;
    host: string;
    user: string;
    // password is required for password auth and unused (minted by AWS) for
    // IAM auth. `user` is the login user for password auth and the requested
    // DB user for provisioned IAM (empty for serverless, which derives it).
    password?: string;
    requireUserCredentials?: boolean;
    port: number;
    dbname: string;
    schema: string;
    threads?: number;
    keepalivesIdle?: number;
    sslmode?: string;
    ra3Node?: boolean;
    startOfWeek?: WeekDay | null;
    dataTimezone?: string;
    timeoutSeconds?: number;
    // IAM authentication (mint short-lived DB credentials from AWS)
    authenticationType?: RedshiftAuthenticationType;
    region?: string;
    // Provisioned clusters use GetClusterCredentials with a cluster identifier;
    // serverless workgroups use GetCredentials with a workgroup name.
    isServerless?: boolean;
    clusterIdentifier?: string;
    workgroupName?: string;
    autoCreate?: boolean;
    dbGroups?: string[];
    // AWS identity used to call the credential APIs
    accessKeyId?: string;
    secretAccessKey?: string;
    sessionToken?: string;
    assumeRoleArn?: string;
    assumeRoleExternalId?: string;
    awsSsoStartUrl?: string;
    awsSsoRegion?: string;
    awsSsoAccountId?: string;
    awsSsoRoleName?: string;
};
export type RedshiftCredentials = Omit<
    CreateRedshiftCredentials,
    SensitiveCredentialsFieldNames
>;

// TODO use enum instead
export enum SnowflakeAuthenticationType {
    PASSWORD = 'password',
    PRIVATE_KEY = 'private_key',
    SSO = 'sso',
    EXTERNAL_BROWSER = 'external_browser',
    /** CLI-only interactive browser sign-in; never persisted as a project credential */
    OAUTH_AUTHORIZATION_CODE = 'oauth_authorization_code',
    NONE = 'none',
}

export type CreateSnowflakeCredentials = {
    type: WarehouseTypes.SNOWFLAKE;
    account: string;
    user: string;
    password?: string;
    requireUserCredentials?: boolean;
    allowUserCredentials?: boolean;
    requireAgentSession?: boolean;
    privateKey?: string;
    privateKeyPass?: string;
    authenticationType?: SnowflakeAuthenticationType;
    refreshToken?: string; // Refresh token for sso, this is used to generate a new access token
    token?: string; // Access token for sso, this has a low expiry time
    role?: string;
    database: string;
    warehouse: string;
    schema: string;
    threads?: number;
    clientSessionKeepAlive?: boolean;
    queryTag?: string;
    accessUrl?: string;
    startOfWeek?: WeekDay | null;
    dataTimezone?: string;
    quotedIdentifiersIgnoreCase?: boolean;
    disableTimestampConversion?: boolean; // Disable timestamp conversion to UTC - only disable if all timestamp values are already in UTC
    timeoutSeconds?: number;
    override?: boolean;
    organizationWarehouseCredentialsUuid?: string;
};
export type SnowflakeCredentials = Omit<
    CreateSnowflakeCredentials,
    SensitiveCredentialsFieldNames
>;
export type CreateWarehouseCredentials =
    | CreateRedshiftCredentials
    | CreateBigqueryCredentials
    | CreatePostgresCredentials
    | CreateSnowflakeCredentials
    | CreateDatabricksCredentials
    | CreateTrinoCredentials
    | CreateClickhouseCredentials
    | CreateAthenaCredentials
    | CreateDuckdbCredentials
    | CreateFabricCredentials;
// Secrets the settings form never loads back may be omitted; the saved
// values are merged in, as on save.
type WithOptionalSecrets<T> = Omit<T, SensitiveCredentialsFieldNames> &
    Partial<T>;
export type CreateWarehouseCredentialsWithOptionalSecrets =
    | WithOptionalSecrets<CreateRedshiftCredentials>
    | WithOptionalSecrets<CreateBigqueryCredentials>
    | WithOptionalSecrets<CreatePostgresCredentials>
    | WithOptionalSecrets<CreateSnowflakeCredentials>
    | WithOptionalSecrets<CreateDatabricksCredentials>
    | WithOptionalSecrets<CreateTrinoCredentials>
    | WithOptionalSecrets<CreateClickhouseCredentials>
    | WithOptionalSecrets<CreateAthenaCredentials>
    | WithOptionalSecrets<CreateDuckdbMotherduckCredentials>
    | WithOptionalSecrets<CreateDuckdbDucklakeCredentials>
    | WithOptionalSecrets<CreateDuckdbEmbeddedCredentials>
    | WithOptionalSecrets<DuckdbAnalyticsCredentials>
    | WithOptionalSecrets<CreateFabricCredentials>;

const isSensitiveCredentialsFieldName = (
    key: string,
): key is SensitiveCredentialsFieldNames =>
    (sensitiveCredentialsFieldNames as readonly string[]).includes(key);

// The settings form sends an empty string for every secret the user left
// untouched. Dropping those yields a body that only carries typed secrets.
export const omitEmptySecrets = (
    credentials: CreateWarehouseCredentials,
): CreateWarehouseCredentialsWithOptionalSecrets =>
    Object.fromEntries(
        Object.entries(credentials).filter(
            ([key, value]) =>
                !(isSensitiveCredentialsFieldName(key) && value === ''),
        ),
    ) as CreateWarehouseCredentialsWithOptionalSecrets;

export const isMissingBigqueryKeyfile = (
    credentials: CreateWarehouseCredentialsWithOptionalSecrets,
): boolean =>
    credentials.type === WarehouseTypes.BIGQUERY &&
    (credentials.authenticationType === undefined ||
        credentials.authenticationType ===
            BigqueryAuthenticationType.PRIVATE_KEY) &&
    !credentials.keyfileContents;

// Reverses omitEmptySecrets once saved secrets are merged in: string secrets
// still absent go back to the empty string the form would have sent, so the
// warehouse client fails the way a save would. A BigQuery key has no such
// empty form; callers check isMissingBigqueryKeyfile first.
export const fillOmittedSecrets = (
    credentials: CreateWarehouseCredentialsWithOptionalSecrets,
): CreateWarehouseCredentials => {
    switch (credentials.type) {
        case WarehouseTypes.REDSHIFT:
        case WarehouseTypes.SNOWFLAKE:
            return { ...credentials, user: credentials.user ?? '' };
        case WarehouseTypes.POSTGRES:
        case WarehouseTypes.TRINO:
        case WarehouseTypes.CLICKHOUSE:
            return {
                ...credentials,
                user: credentials.user ?? '',
                password: credentials.password ?? '',
            };
        case WarehouseTypes.BIGQUERY:
            return {
                ...credentials,
                keyfileContents: credentials.keyfileContents ?? {},
            };
        case WarehouseTypes.DATABRICKS:
        case WarehouseTypes.ATHENA:
            return credentials;
        case WarehouseTypes.DUCKDB:
            switch (credentials.connectionType) {
                case DuckdbConnectionType.MOTHERDUCK:
                    return { ...credentials, token: credentials.token ?? '' };
                case DuckdbConnectionType.DUCKLAKE:
                case DuckdbConnectionType.EMBEDDED:
                case DuckdbConnectionType.ANALYTICS:
                    return credentials;
                default:
                    return assertUnreachable(
                        credentials,
                        'Unknown DuckDB connection type',
                    );
            }
        case WarehouseTypes.FABRIC:
            return {
                ...credentials,
                clientSecret: credentials.clientSecret ?? '',
            };
        default:
            return assertUnreachable(credentials, 'Unknown warehouse type');
    }
};

export type WarehouseCredentials =
    | SnowflakeCredentials
    | RedshiftCredentials
    | PostgresCredentials
    | BigqueryCredentials
    | DatabricksCredentials
    | TrinoCredentials
    | ClickhouseCredentials
    | AthenaCredentials
    | DuckdbCredentials
    | FabricCredentials;

// Snowflake's dbt translator wraps timestamps with CONVERT_TIMEZONE('UTC', col)
// unless `disableTimestampConversion` opts out of that wrap.
export const isTimestampConversionEnabled = (
    credentials: CreateWarehouseCredentials | WarehouseCredentials,
): boolean =>
    credentials.type === WarehouseTypes.SNOWFLAKE &&
    !credentials.disableTimestampConversion;

// Returns the timezone the column data is in when the query runs.
export const getColumnTimezone = (
    credentials: CreateWarehouseCredentials | WarehouseCredentials,
): string => {
    if (isTimestampConversionEnabled(credentials)) {
        return 'UTC';
    }
    return credentials.dataTimezone ?? 'UTC';
};

export type CreatePostgresLikeCredentials =
    | CreateRedshiftCredentials
    | CreatePostgresCredentials;

export const maybeOverrideWarehouseConnection = <
    T extends WarehouseCredentials,
>(
    connection: T,
    overrides: { schema?: string },
): T => {
    const isBigquery = connection.type === WarehouseTypes.BIGQUERY;
    const overridesSchema = isBigquery
        ? { dataset: overrides.schema }
        : { schema: overrides.schema };
    return {
        ...connection,
        ...(overrides.schema ? overridesSchema : undefined),
    };
};

/**
 * Merges new warehouse credentials with base credentials, preserving advanced settings
 * like requireUserCredentials from the base credentials.
 *
 * This is useful when creating preview projects where we want to use new connection details
 * (like from dbt profiles) but preserve advanced configuration from the parent project.
 */
export const mergeWarehouseCredentials = <
    T extends CreateWarehouseCredentialsWithOptionalSecrets,
>(
    baseCredentials: T,
    newCredentials: T,
    options: { inheritAcrossSnowflakeWarehouses: boolean } = {
        inheritAcrossSnowflakeWarehouses: false,
    },
): T => {
    // If types don't match, return newCredentials as-is (can't merge different warehouse types)
    if (baseCredentials.type !== newCredentials.type) {
        // eslint-disable-next-line no-console
        console.info(
            `Skipping merge of warehouse credentials due to differing types: ${baseCredentials.type} and ${newCredentials.type}`,
        );
        return newCredentials;
    }

    // Edge case: if the warehouse is snowflake but with a different warehouse, return newCredentials as-is
    // This is to avoid enforcing requireUserCredentials on a different snowflake warehouse that might not have SSO enabled or different roles
    if (
        !options.inheritAcrossSnowflakeWarehouses &&
        baseCredentials.type === WarehouseTypes.SNOWFLAKE &&
        newCredentials.type === WarehouseTypes.SNOWFLAKE &&
        baseCredentials.warehouse.toLowerCase().trim() !==
            newCredentials.warehouse.toLowerCase().trim()
    ) {
        // eslint-disable-next-line no-console
        console.info(
            `Skipping merge of Snowflake credentials due to differing warehouse names: ${baseCredentials.warehouse} and ${newCredentials.warehouse}`,
        );
        return newCredentials;
    }

    // Only add non sensitive fields from base credentials to avoid conflicts with authentication methods.
    // assumeRoleArn/assumeRoleExternalId are authentication config tied to the base credentials, so they
    // must not be inherited when the preview supplies its own credentials (otherwise the preview tries to
    // assume the parent's role with credentials that aren't authorized to).
    const keysToExclude = [
        ...sensitiveCredentialsFieldNames,
        'authenticationType',
        'assumeRoleArn',
        'assumeRoleExternalId',
    ];
    const filteredBaseCredentials = Object.fromEntries(
        Object.entries(baseCredentials).filter(
            ([key]) =>
                !keysToExclude.includes(key as SensitiveCredentialsFieldNames),
        ),
    );
    // We will use new credentials for connection, this might contain new authentication method
    // do not include all baseCredentials here, to avoid conflicts on authentication (that will cause a mix of serviceaccounts/sso/passwords)
    const merged = {
        ...filteredBaseCredentials, // We copy most of the base config from the parent project, including advanced settings
        ...newCredentials,
        // Keep requireUserCredentials from base credentials, since this is a security setting and should not be overridden
        requireUserCredentials:
            baseCredentials.requireUserCredentials ||
            newCredentials.requireUserCredentials,
    };

    return merged as T;
};

export interface DbtProjectConfigBase {
    type: DbtProjectType;
}

export type DbtProjectEnvironmentVariable = {
    key: string;
    value: string;
};

export const LIGHTDASH_DBT_PROFILE_ENV_VAR_PREFIX =
    'LIGHTDASH_DBT_PROFILE_VAR_';

const DBT_ENVIRONMENT_VARIABLE_KEY_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Keys that load code into an interpreter or linker, name a program to run, or
// relocate where dbt and git read code and config from.
const BLOCKED_DBT_ENVIRONMENT_VARIABLE_KEYS = new Set([
    'BASH_ENV',
    'BROWSER',
    'CLASSPATH',
    'DBT_DOWNLOADS_DIR',
    'DBT_LOG_PATH',
    'DBT_PACKAGES_INSTALL_PATH',
    'DBT_PROFILES_DIR',
    'DBT_PROJECT_DIR',
    'DBT_TARGET_PATH',
    'EDITOR',
    'GCONV_PATH',
    'HOME',
    'IFS',
    'JAVA_TOOL_OPTIONS',
    'JDK_JAVA_OPTIONS',
    '_JAVA_OPTIONS',
    'LD_AUDIT',
    'LD_LIBRARY_PATH',
    'LD_PRELOAD',
    'LOCPATH',
    'OPENSSL_CONF',
    'OPENSSL_MODULES',
    'PAGER',
    'PATH',
    'PERL5LIB',
    'PERL5OPT',
    'PERLLIB',
    'RUBYLIB',
    'RUBYOPT',
    'SHELL',
    'SHELLOPTS',
    'TEMP',
    'TMP',
    'TMPDIR',
    'VIRTUAL_ENV',
    'VISUAL',
]);

const BLOCKED_DBT_ENVIRONMENT_VARIABLE_KEY_PREFIXES = [
    'BASH_FUNC_',
    'DBT_ENGINE_', // dbt 1.11+ reads this alias of every DBT_ setting before the old name
    'DYLD_',
    'GIT_',
    'NODE_',
    'PIP_',
    'PYTHON',
    'SSH_',
    'XDG_', // git reads $XDG_CONFIG_HOME/git/config, which can name a pager, editor or ssh command
];

// Proxy and CA settings decide where dbt deps fetches from and which
// certificates it trusts, so only the server sets them.
export const DBT_PROXY_ENVIRONMENT_VARIABLE_KEYS = [
    'ALL_PROXY',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
];

export const DBT_CERTIFICATE_AUTHORITY_ENVIRONMENT_VARIABLE_KEYS = [
    'CURL_CA_BUNDLE',
    'REQUESTS_CA_BUNDLE',
    'SSL_CERT_DIR',
    'SSL_CERT_FILE',
];

const BLOCKED_DBT_NETWORK_ENVIRONMENT_VARIABLE_KEYS = new Set([
    ...DBT_PROXY_ENVIRONMENT_VARIABLE_KEYS,
    ...DBT_CERTIFICATE_AUTHORITY_ENVIRONMENT_VARIABLE_KEYS,
    'GNUTLS_SYSTEM_PRIORITY_FILE', // replaces the TLS settings git runs with
    'SSLKEYLOGFILE', // writes TLS session keys to a file
]);

// Matched in any case, as Python reads proxy names.
const isDbtNetworkEnvironmentVariableKey = (key: string): boolean =>
    BLOCKED_DBT_NETWORK_ENVIRONMENT_VARIABLE_KEYS.has(key.toUpperCase());

export const getDbtEnvironmentVariableKeyError = (
    key: string,
    options: {
        allowLightdashProfileEnvironmentVariables?: boolean;
    } = {},
): string | undefined => {
    if (key.length === 0) {
        return undefined;
    }

    if (!DBT_ENVIRONMENT_VARIABLE_KEY_REGEX.test(key)) {
        return `Environment variable "${key}" must contain only letters, numbers, and underscores, and cannot start with a number`;
    }

    if (
        !options.allowLightdashProfileEnvironmentVariables &&
        key.startsWith(LIGHTDASH_DBT_PROFILE_ENV_VAR_PREFIX)
    ) {
        return `Environment variable "${key}" is reserved for internal use`;
    }

    if (
        BLOCKED_DBT_ENVIRONMENT_VARIABLE_KEYS.has(key) ||
        isDbtNetworkEnvironmentVariableKey(key) ||
        BLOCKED_DBT_ENVIRONMENT_VARIABLE_KEY_PREFIXES.some((prefix) =>
            key.startsWith(prefix),
        )
    ) {
        return `Environment variable "${key}" cannot be used because it can change how dbt or its child processes execute`;
    }

    return undefined;
};

export const isSafeDbtEnvironmentVariableKey = (
    key: string,
    options: {
        allowLightdashProfileEnvironmentVariables?: boolean;
    } = {},
): boolean => getDbtEnvironmentVariableKeyError(key, options) === undefined;

export const getInvalidDbtEnvironmentVariableKeys = (
    environment: DbtProjectEnvironmentVariable[] | undefined,
): string[] =>
    (environment ?? [])
        .map(({ key }) => key)
        .filter((key) => getDbtEnvironmentVariableKeyError(key) !== undefined);

export type SafeDbtEnvironmentVariables = {
    environment: Record<string, string>;
    blockedKeys: string[];
};

// Re-applies the write-time rules at execution time, since stored config can
// predate a key being blocked.
export const buildSafeDbtEnvironmentVariables = (
    environment: DbtProjectEnvironmentVariable[] | undefined,
): SafeDbtEnvironmentVariables => {
    const safeEnvironment: Record<string, string> = {};
    const blockedKeys: string[] = [];

    (environment ?? []).forEach(({ key, value }) => {
        if (key.length === 0) {
            return;
        }
        if (isSafeDbtEnvironmentVariableKey(key)) {
            safeEnvironment[key] = value;
        } else {
            blockedKeys.push(key);
        }
    });

    return { environment: safeEnvironment, blockedKeys };
};

export enum SupportedDbtVersions {
    V1_4 = 'v1.4',
    V1_5 = 'v1.5',
    V1_6 = 'v1.6',
    V1_7 = 'v1.7',
    V1_8 = 'v1.8',
    V1_9 = 'v1.9',
    V1_10 = 'v1.10',
    V1_11 = 'v1.11',
    V1_12 = 'v1.12',
}

// Make it an enum to avoid TSOA errors
export enum DbtVersionOptionLatest {
    LATEST = 'latest',
}

export function isDbtVersion110OrHigher(
    version: SupportedDbtVersions | undefined,
): boolean {
    if (!version) {
        return false;
    }
    // Get all enum values as an array in order
    const versions = Object.values(SupportedDbtVersions);
    const v110Index = versions.indexOf(SupportedDbtVersions.V1_10);
    const currentIndex = versions.indexOf(version);

    // If the current version is at or after v1.10 in the enum order
    return currentIndex >= v110Index;
}

export type DbtVersionOption = SupportedDbtVersions | DbtVersionOptionLatest;

const dbtWarehousesExcept = (
    ...unsupported: WarehouseTypes[]
): WarehouseTypes[] =>
    Object.values(WarehouseTypes).filter((w) => !unsupported.includes(w));

/**
 * Warehouse adapters installed for each dbt version in the production image
 * (see the "Installing multiple versions of dbt" block in `/dockerfile`). This
 * is the source of truth for which `(dbt version, warehouse)` combinations
 * Lightdash can actually run, and it gates which version `latest` may point to
 * (see `LATEST_SUPPORTED_DBT_VERSION`).
 *
 * Keep this in sync with `/dockerfile` whenever an adapter is added to or
 * dropped from a version. The exhaustive `Record` forces every new
 * `SupportedDbtVersions` member to declare its adapter coverage.
 */
export const DBT_VERSION_SUPPORTED_WAREHOUSES: Record<
    SupportedDbtVersions,
    WarehouseTypes[]
> = {
    [SupportedDbtVersions.V1_4]: dbtWarehousesExcept(
        WarehouseTypes.ATHENA,
        WarehouseTypes.DUCKDB,
        WarehouseTypes.FABRIC,
    ),
    [SupportedDbtVersions.V1_5]: dbtWarehousesExcept(
        WarehouseTypes.ATHENA,
        WarehouseTypes.DUCKDB,
        WarehouseTypes.FABRIC,
    ),
    [SupportedDbtVersions.V1_6]: dbtWarehousesExcept(
        WarehouseTypes.ATHENA,
        WarehouseTypes.DUCKDB,
        WarehouseTypes.FABRIC,
    ),
    [SupportedDbtVersions.V1_7]: dbtWarehousesExcept(
        WarehouseTypes.ATHENA,
        WarehouseTypes.DUCKDB,
        WarehouseTypes.FABRIC,
    ),
    [SupportedDbtVersions.V1_8]: dbtWarehousesExcept(
        WarehouseTypes.ATHENA,
        WarehouseTypes.FABRIC,
    ),
    // dbt-fabric before 1.11 needs a system ODBC driver the image does not ship
    [SupportedDbtVersions.V1_9]: dbtWarehousesExcept(WarehouseTypes.FABRIC),
    [SupportedDbtVersions.V1_10]: dbtWarehousesExcept(WarehouseTypes.FABRIC),
    [SupportedDbtVersions.V1_11]: dbtWarehousesExcept(),
    [SupportedDbtVersions.V1_12]: dbtWarehousesExcept(),
};

export const getDbtVersionSupportedWarehouses = (
    version: SupportedDbtVersions,
): WarehouseTypes[] => DBT_VERSION_SUPPORTED_WAREHOUSES[version];

export const isWarehouseSupportedByDbtVersion = (
    version: SupportedDbtVersions,
    warehouseType: WarehouseTypes,
): boolean => DBT_VERSION_SUPPORTED_WAREHOUSES[version].includes(warehouseType);

export const LATEST_SUPPORTED_DBT_VERSION: SupportedDbtVersions =
    SupportedDbtVersions.V1_12;

export const getLatestSupportDbtVersion = (): SupportedDbtVersions =>
    LATEST_SUPPORTED_DBT_VERSION;

export const resolveDbtVersion = (
    option: DbtVersionOption,
): SupportedDbtVersions =>
    option === DbtVersionOptionLatest.LATEST
        ? getLatestSupportDbtVersion()
        : option;

export const DefaultSupportedDbtVersion = DbtVersionOptionLatest.LATEST;

export interface DbtProjectCompilerBase extends DbtProjectConfigBase {
    target?: string;
    environment?: DbtProjectEnvironmentVariable[];
    selector?: string;
}

export interface DbtNoneProjectConfig extends DbtProjectCompilerBase {
    type: DbtProjectType.NONE;

    hideRefreshButton?: boolean;
}

export interface DbtManifestProjectConfig extends DbtProjectConfigBase {
    type: DbtProjectType.MANIFEST;
    manifest: string;
    hideRefreshButton: boolean;
}

export interface DbtLocalProjectConfig extends DbtProjectCompilerBase {
    type: DbtProjectType.DBT;
    profiles_dir?: string;
    project_dir?: string;
}

export interface DbtCloudIDEProjectConfig extends DbtProjectConfigBase {
    type: DbtProjectType.DBT_CLOUD_IDE;
    api_key: string;
    environment_id: string;
    discovery_api_endpoint?: string;
    tags?: string[];
    webhook_hmac_secret?: string;
}

export interface DbtGithubProjectConfig extends DbtProjectCompilerBase {
    type: DbtProjectType.GITHUB;
    /** Omitted on existing connections, which continue to build with dbt. */
    semanticLayer?: 'dbt' | 'lightdash';
    authorization_method: 'personal_access_token' | 'installation_id';
    personal_access_token?: string;
    installation_id?: string;
    repository: string;
    branch: string;
    project_sub_path: string;
    host_domain?: string;
}

export interface DbtGitlabProjectConfig extends DbtProjectCompilerBase {
    type: DbtProjectType.GITLAB;
    personal_access_token: string;
    repository: string;
    branch: string;
    project_sub_path: string;
    host_domain?: string;
}

export interface DbtBitBucketProjectConfig extends DbtProjectCompilerBase {
    type: DbtProjectType.BITBUCKET;
    semanticLayer?: 'dbt' | 'lightdash';
    username: string;
    personal_access_token: string;
    repository: string;
    branch: string;
    project_sub_path: string;
    host_domain?: string;
}

export interface DbtAzureDevOpsProjectConfig extends DbtProjectCompilerBase {
    type: DbtProjectType.AZURE_DEVOPS;
    personal_access_token: string;
    organization: string;
    project: string;
    repository: string;
    branch: string;
    project_sub_path: string;
}

export type DbtProjectConfig =
    | DbtLocalProjectConfig
    | DbtCloudIDEProjectConfig
    | DbtGithubProjectConfig
    | DbtBitBucketProjectConfig
    | DbtGitlabProjectConfig
    | DbtAzureDevOpsProjectConfig
    | DbtNoneProjectConfig
    | DbtManifestProjectConfig;

export type DbtBitBucketProjectConfigWithOptionalSecrets = Omit<
    DbtBitBucketProjectConfig,
    'personal_access_token'
> &
    Partial<Pick<DbtBitBucketProjectConfig, 'personal_access_token'>>;

export type DbtProjectConfigWithOptionalSecrets =
    | DbtLocalProjectConfig
    | DbtCloudIDEProjectConfig
    | DbtGithubProjectConfig
    | DbtBitBucketProjectConfig
    | DbtBitBucketProjectConfigWithOptionalSecrets
    | DbtGitlabProjectConfig
    | DbtAzureDevOpsProjectConfig
    | DbtNoneProjectConfig
    | DbtManifestProjectConfig;

/**
 * Where in the warehouse a set of models lives — the two levels of a table
 * reference, whatever a given warehouse calls them (BigQuery project and
 * dataset, Snowflake database and schema, Databricks catalog and schema). A
 * null field means "inherit from the project's warehouse connection".
 */
export type WarehouseLocation = {
    database: string | null;
    schema: string | null;
};

/**
 * One dbt source connected to a project (PROD-7484 multiple dbt sources). The
 * project's own `dbt_connection` is the primary source (precedence 0); when a
 * project has no source rows it runs the single-source path unchanged (N=0
 * short-circuit). `dbtConnection` is the decrypted per-source connection; the
 * source is recompiled from it at deploy/preview time and its manifest merged
 * with the others.
 *
 * `hasCredentialError` is true when the stored connection could not be
 * decrypted (e.g. an encryption secret rotation) — `dbtConnection` is then
 * `null` even though a connection was originally saved. Callers must not let
 * one source's credential error fail an operation over every source (listing,
 * compiling); only an operation that actually needs this source's connection
 * (editing, compiling this one source) should fail, and should name the
 * source when it does.
 */
export type ProjectDbtSource = {
    projectDbtSourceUuid: string;
    projectUuid: string;
    name: string;
    isPrimary: boolean;
    precedence: number;
    dbtConnection: DbtProjectConfig | null;
    warehouseLocation: WarehouseLocation;
    hasCredentialError: boolean;
    createdAt: Date;
    updatedAt: Date;
};

export const DEFAULT_PROJECT_DBT_SOURCE_NAME = 'dbt_project';
export const PROJECT_DBT_SOURCE_NAME_PATTERN = /^[a-zA-Z0-9_]+$/;
export const PROJECT_DBT_SOURCE_NAME_MAX_LENGTH = 64;

export const validateProjectDbtSourceName = (name: string): string | null => {
    if (!name) return 'Name is required';
    if (!PROJECT_DBT_SOURCE_NAME_PATTERN.test(name)) {
        return 'Use only letters, numbers, and underscores';
    }
    if (name.length > PROJECT_DBT_SOURCE_NAME_MAX_LENGTH) {
        return `Name must be ${PROJECT_DBT_SOURCE_NAME_MAX_LENGTH} characters or fewer`;
    }
    if (name.includes('__')) return 'Name cannot contain "__"';
    return null;
};

export type CreateProjectDbtSource = {
    name: string;
    isPrimary: boolean;
    precedence: number;
    dbtConnection: DbtProjectConfig | null;
    warehouseLocation: WarehouseLocation;
};

export type UpdateProjectDbtSource = {
    name?: string;
    precedence?: number;
    dbtConnection?: DbtProjectConfig | null;
    warehouseLocation?: WarehouseLocation;
};

/**
 * Non-sensitive view of a dbt source for API responses — never includes the
 * decrypted connection (which holds credentials). The primary source is
 * synthesised from the project's own dbt_connection. `repository`, `branch` and
 * `projectSubPath` are the git-backed source's identity (null for non-git
 * connections); they are safe to expose — only secrets are stripped.
 *
 * `hasCredentialError` is always `false` for the synthesised primary source.
 * See `ProjectDbtSource` for what it means on an additional source.
 *
 * `warehouseLocation` is where this source's models live in the project's
 * warehouse. For the primary source it is the location the project's warehouse
 * connection already points at.
 */
export type ProjectDbtSourceSummary = {
    projectDbtSourceUuid: string;
    name: string;
    isPrimary: boolean;
    precedence: number;
    type: DbtProjectType | null;
    repository: string | null;
    branch: string | null;
    projectSubPath: string | null;
    warehouseLocation: WarehouseLocation;
    hasCredentialError: boolean;
};

export type ApiCreateProjectDbtSource = {
    name: string;
    dbtConnection: DbtProjectConfig;
    warehouseLocation?: WarehouseLocation;
};

export type ApiProjectDbtSourcesResponse = {
    status: 'ok';
    results: ProjectDbtSourceSummary[];
};

export type ApiProjectDbtSourceResponse = {
    status: 'ok';
    results: ProjectDbtSourceSummary;
};

/**
 * A single dbt source including its connection, with sensitive credentials
 * (tokens, keys) stripped — used to pre-fill the edit form. Secrets left out
 * here are preserved on update via `mergeMissingDbtConfigSecrets`.
 */
export type ProjectDbtSourceWithConnection = ProjectDbtSourceSummary & {
    dbtConnection: DbtProjectConfig | null;
};

export type ApiProjectDbtSourceWithConnectionResponse = {
    status: 'ok';
    results: ProjectDbtSourceWithConnection;
};

export type ApiUpdateProjectDbtSource = {
    name?: string;
    dbtConnection?: DbtProjectConfigWithOptionalSecrets;
    warehouseLocation?: WarehouseLocation;
};

/**
 * Whether a role on this project counts towards the org-wide AI admin pages.
 * Preview and training access is a copy taken at creation, so it can be stale.
 */
export const isAiAdminScopedProjectType = (type: ProjectType): boolean => {
    switch (type) {
        case ProjectType.DEFAULT:
            return true;
        case ProjectType.PREVIEW:
        case ProjectType.TRAINING:
            return false;
        default:
            return assertUnreachable(type, `Unknown project type ${type}`);
    }
};

export const isGitProjectType = (
    connection: DbtProjectConfig,
): connection is
    | DbtGithubProjectConfig
    | DbtBitBucketProjectConfig
    | DbtGitlabProjectConfig =>
    [
        DbtProjectType.GITHUB,
        DbtProjectType.GITLAB,
        DbtProjectType.BITBUCKET,
    ].includes(connection.type);

const isRemoteType = (
    connection: DbtProjectConfig,
): connection is DbtLocalProjectConfig | DbtCloudIDEProjectConfig =>
    [DbtProjectType.DBT, DbtProjectType.DBT_CLOUD_IDE].includes(
        connection.type,
    );

export const maybeOverrideDbtConnection = <T extends DbtProjectConfig>(
    connection: T,
    overrides: {
        branch?: string;
        environment?: DbtProjectEnvironmentVariable[];
        manifest?: string;
    },
): T => {
    // If manifest is provided, create a MANIFEST connection type
    if (overrides.manifest) {
        return {
            type: DbtProjectType.MANIFEST,
            manifest: overrides.manifest,
            hideRefreshButton: true,
        } as T;
    }

    return {
        ...connection,
        ...(isGitProjectType(connection) && overrides.branch
            ? { branch: overrides.branch }
            : undefined),
        ...(!isRemoteType(connection) &&
        overrides.environment &&
        overrides.environment.length > 0
            ? { environment: overrides.environment }
            : undefined),
    };
};

export type ConnectionRoute = 'single' | 'multi';

export type Project = {
    organizationUuid: string;
    projectUuid: string;
    slug?: string;
    name: string;
    type: ProjectType;
    dbtConnection: DbtProjectConfig;
    warehouseConnection?: WarehouseCredentials;
    pinnedListUuid?: string;
    upstreamProjectUuid?: string;
    dbtVersion: DbtVersionOption;
    schedulerTimezone: string;
    queryTimezone: string | null;
    useProjectTimezoneInFilters: boolean;
    schedulerFailureNotifyRecipients: boolean;
    schedulerFailureIncludeContact: boolean;
    schedulerFailureContactOverride: string | null;
    createdByUserUuid: string | null;
    organizationWarehouseCredentialsUuid?: string;
    hasDefaultUserSpaces: boolean;
    projectDefaults?: ProjectDefaults;
    colorPaletteUuid: string | null;
    expiresAt: Date | null;
    provisioningSource?: string | null;
    agentSqlScope: AgentSqlScope | null;
    connectionRoute?: ConnectionRoute;
};

export type ProjectSummary = Pick<
    Project,
    | 'name'
    | 'projectUuid'
    | 'slug'
    | 'organizationUuid'
    | 'type'
    | 'upstreamProjectUuid'
    | 'createdByUserUuid'
    | 'provisioningSource'
>;

export type ApiProjectResponse = {
    status: 'ok';
    results: Project;
};

export type EnsurePlaygroundProjectResults = {
    projectUuid: string;
    created: boolean;
};

/** The training project an org admin enabled Learn with (CS-257). */
export type EnableLearnResults = {
    projectUuid: string;
    created: boolean;
};

export type ApiEnableLearnResponse = {
    status: 'ok';
    results: EnableLearnResults;
};

/**
 * What a learner can do, anywhere (CS-267): every scope they hold through
 * their organization role, any organization-level custom roles, and every
 * project role they hold directly or through a group. The library shows the
 * features in this set and keeps the rest behind a toggle.
 */
export type LearnAccess = {
    scopes: string[];
};

export type ApiLearnAccessResponse = {
    status: 'ok';
    results: LearnAccess;
};

export const playgroundProjectTriggers = [
    'invite_expert',
    'get_started',
] as const;

export type PlaygroundProjectTrigger =
    (typeof playgroundProjectTriggers)[number];

export type EnsurePlaygroundProjectRequest = {
    trigger?: PlaygroundProjectTrigger;
};

/** A learner's own throwaway copy of the training project, made for one walkthrough. */
export type CreateTrainingPreviewResults = {
    projectUuid: string;
    expiresAt: Date | null;
    /** The learner's live copy was handed back, with what earlier walkthroughs left in it. */
    reused: boolean;
};

export type ApiCreateTrainingPreviewResponse = {
    status: 'ok';
    results: CreateTrainingPreviewResults;
};

export type ApiEnsurePlaygroundProjectResponse = {
    status: 'ok';
    results: EnsurePlaygroundProjectResults;
};

export type UpdateProjectDetails = Partial<Pick<Project, 'name'>>;

export type ApiGetProjectGroupAccesses = {
    status: 'ok';
    results: ProjectGroupAccess[];
};

export type IdContentMapping = {
    id: number | string;
    newId: number | string;
};

export type PreviewContentMapping = {
    charts: IdContentMapping[];
    chartVersions: IdContentMapping[];
    spaces: IdContentMapping[];
    dashboards: IdContentMapping[];
    dashboardVersions: IdContentMapping[];
    savedSql: IdContentMapping[];
    savedSqlVersions: IdContentMapping[];
    aiAgents: IdContentMapping[];
};

export type UpdateSchedulerSettings = {
    schedulerTimezone?: string;
    schedulerFailureNotifyRecipients?: boolean;
    schedulerFailureIncludeContact?: boolean;
    schedulerFailureContactOverride?: string | null;
};

export type UpdateQueryTimezoneSettings = {
    queryTimezone?: string | null;
    useProjectTimezoneInFilters?: boolean;
};

/**
 * Restricts which part of the warehouse the AI agent may read via raw SQL.
 *
 * Null (or an empty `schemas` list) means unrestricted — the agent can reach
 * anything the project's warehouse connection can reach, which is the
 * behaviour for every project that has not configured a scope.
 *
 * This is a correctness control rather than a security boundary: raw SQL
 * already requires `manage SqlRunner`, so the same data is reachable through
 * the SQL Runner regardless. It exists so an agent can be kept off schemas a
 * customer knows are wrong to answer from, such as a retired dbt project
 * living in the same catalog as the current one.
 */
export type AgentSqlScope = {
    /** Schemas the agent may read. Empty means every schema is allowed. */
    schemas: string[];
    /** Catalogs/databases the agent may read. Empty means any catalog. */
    catalogs?: string[];
    /**
     * Schemas the agent may never read. Takes precedence over the allow list.
     *
     * Denying is often the better fit: an allow list goes stale the moment a
     * new schema is created (the agent silently cannot see the new models),
     * whereas "everything except the retired project" keeps working as the
     * warehouse grows.
     */
    deniedSchemas?: string[];
    /** Catalogs/databases the agent may never read. Takes precedence. */
    deniedCatalogs?: string[];
};

export type UpdateAgentSqlScope = {
    agentSqlScope: AgentSqlScope | null;
};
