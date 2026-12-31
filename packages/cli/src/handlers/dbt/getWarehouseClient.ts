import {
    ApiWarehouseTablesFields,
    assertUnreachable,
    AthenaAuthenticationType,
    CreateSnowflakeCredentials,
    CreateWarehouseCredentials,
    DatabricksAuthenticationType,
    DuckdbConnectionType,
    FabricAuthenticationType,
    getErrorMessage,
    isSupportedDbtAdapterType,
    isWeekDay,
    LightdashError,
    MAX_WAREHOUSE_TABLES_FIELDS_LOOKUP,
    ParseError,
    SupportedDbtAdapter,
    WarehouseCatalog,
    WarehouseTableSchema,
    WarehouseTypes,
} from '@lightdash/common';
import {
    exchangeDatabricksOAuthCredentials,
    SnowflakeWarehouseClient,
    warehouseClientFromCredentials,
} from '@lightdash/warehouses';
import crypto from 'crypto';
import { chunk } from 'es-toolkit/compat';
import execa from 'execa';
import path from 'path';
import { getConfig } from '../../config';
import {
    getAgentConnectionChildEnvironment,
    getAgentConnectionSelection,
} from '../../credentials';
import {
    loadDbtTarget,
    warehouseCredentialsFromDbtTarget,
} from '../../dbt/profile';
import {
    DATABRICKS_DEFAULT_OAUTH_CLIENT_ID,
    performDatabricksOAuthFlow,
} from '../../dbt/targets/Databricks/oauth';
import GlobalState from '../../globalState';
import * as styles from '../../styles';
import { lightdashApi } from './apiClient';

/**
 * Cache warehouse clients to avoid repeated authentication prompts
 * Currently used for:
 * - Snowflake external browser auth (avoids opening multiple browser tabs)
 */
const warehouseClientCache = new Map<
    string,
    {
        warehouseClient: ReturnType<typeof warehouseClientFromCredentials>;
        credentials: CreateWarehouseCredentials;
    }
>();

/**
 * Generates a unique cache key for warehouse credentials by hashing the credentials
 */
function getWarehouseClientCacheKey(
    credentials: CreateWarehouseCredentials,
): string {
    // Create a hash of the stringified credentials
    // This provides a unique key regardless of warehouse type
    const credentialsString = JSON.stringify(credentials);
    const hash = crypto
        .createHash('sha256')
        .update(credentialsString)
        .digest('hex');
    return hash;
}

type GetTableCatalogProps = {
    projectUuid: string;
    tableName: string;
    schemaName: string;
    databaseName?: string;
};

const getTableSchema = async ({
    projectUuid,
    tableName,
    schemaName,
    databaseName,
}: GetTableCatalogProps) =>
    lightdashApi<WarehouseTableSchema>({
        method: 'GET',
        url: `/api/v1/projects/${projectUuid}/sqlRunner/fields?tableName=${tableName}&schemaName=${schemaName}&databaseName=${databaseName}`,
        body: undefined,
    });

type TableRef = { database: string; schema: string; table: string };

// One request per batch, so tables that are not built do not each cost a failed request.
// Resolves to null when the server has no batch lookup and tables must be asked for one by one.
export const getTablesSchemas = async (
    projectUuid: string,
    refs: TableRef[],
): Promise<(WarehouseTableSchema | null)[] | null> => {
    try {
        return await chunk(refs, MAX_WAREHOUSE_TABLES_FIELDS_LOOKUP).reduce<
            Promise<(WarehouseTableSchema | null)[]>
        >(async (accPromise, batch) => {
            const acc = await accPromise;
            const results = await lightdashApi<
                ApiWarehouseTablesFields['results']
            >({
                method: 'POST',
                url: `/api/v1/projects/${projectUuid}/sqlRunner/fields`,
                body: JSON.stringify({
                    tables: batch.map((ref) => ({
                        tableName: ref.table,
                        schemaName: ref.schema,
                        databaseName: ref.database,
                    })),
                }),
            });
            if (results.length !== batch.length) {
                throw new Error('Unexpected number of tables in the response');
            }
            return [...acc, ...results.map(({ fields }) => fields)];
        }, Promise.resolve([]));
    } catch (e) {
        if (e instanceof LightdashError && e.statusCode === 404) return null;
        GlobalState.debug(
            `> Failed to get warehouse schema information: ${getErrorMessage(e)}`,
        );
        return refs.map(() => null);
    }
};

const DBT_CLOUD_CONNECTION_TYPE_REGEX = /Connection type\s+(\w+)/;

const getDbtCloudConnectionType = async (): Promise<SupportedDbtAdapter> => {
    try {
        const { all } = await (getAgentConnectionSelection() !== null
            ? execa('dbt', ['environment', 'show'], {
                  all: true,
                  stdio: ['pipe', 'pipe', 'pipe'],
                  extendEnv: false,
                  env: await getAgentConnectionChildEnvironment({}),
              })
            : execa('dbt', ['environment', 'show'], {
                  all: true,
                  stdio: ['pipe', 'pipe', 'pipe'],
              }));
        const logs = all || '';
        const connectionType = logs.match(DBT_CLOUD_CONNECTION_TYPE_REGEX);
        if (connectionType === null || connectionType.length === 0) {
            throw new ParseError(
                `Can't locate connection type in 'dbt environment show' response`,
            );
        }
        if (!isSupportedDbtAdapterType(connectionType[1])) {
            throw new ParseError(
                `Unsupported dbt adaptor type ${connectionType[1]}`,
            );
        }
        return connectionType[1];
    } catch (e: unknown) {
        throw new ParseError(
            `Failed to get connection type:\n  ${getErrorMessage(e)}`,
        );
    }
};

function getMockCredentials(
    dbtAdaptorType: SupportedDbtAdapter,
): CreateWarehouseCredentials {
    switch (dbtAdaptorType) {
        case SupportedDbtAdapter.BIGQUERY:
            return {
                type: WarehouseTypes.BIGQUERY,
                project: '',
                dataset: '',
                timeoutSeconds: undefined,
                priority: undefined,
                keyfileContents: {},
                retries: undefined,
                location: undefined,
                maximumBytesBilled: undefined,
            };
        case SupportedDbtAdapter.POSTGRES:
            return {
                type: WarehouseTypes.POSTGRES,
                host: '',
                user: '',
                password: '',
                port: 5432,
                dbname: '',
                schema: '',
            };
        case SupportedDbtAdapter.DUCKDB:
            // Placeholder MotherDuck connection: the mock client never connects.
            return {
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.MOTHERDUCK,
                database: 'mock',
                schema: 'main',
                token: 'mock',
            };
        case SupportedDbtAdapter.REDSHIFT:
            return {
                type: WarehouseTypes.REDSHIFT,
                host: '',
                user: '',
                password: '',
                port: 5432,
                dbname: '',
                schema: '',
            };
        case SupportedDbtAdapter.SNOWFLAKE:
            return {
                type: WarehouseTypes.SNOWFLAKE,
                account: '',
                user: '',
                password: '',
                warehouse: '',
                database: '',
                schema: '',
                role: '',
            };
        case SupportedDbtAdapter.DATABRICKS:
            return {
                type: WarehouseTypes.DATABRICKS,
                catalog: '',
                database: '',
                serverHostName: '',
                httpPath: '',
                personalAccessToken: '',
            };
        case SupportedDbtAdapter.SPARK:
            // Spark uses same SQL dialect as Databricks
            return {
                type: WarehouseTypes.DATABRICKS,
                catalog: '',
                database: '',
                serverHostName: '',
                httpPath: '',
                personalAccessToken: '',
            };
        case SupportedDbtAdapter.TRINO:
            return {
                type: WarehouseTypes.TRINO,
                host: '',
                user: '',
                password: '',
                port: 5432,
                dbname: '',
                schema: '',
                http_scheme: '',
            };
        case SupportedDbtAdapter.CLICKHOUSE:
            return {
                type: WarehouseTypes.CLICKHOUSE,
                host: '',
                user: '',
                password: '',
                port: 8443,
                schema: '',
                secure: true,
                timeoutSeconds: 300,
            };
        case SupportedDbtAdapter.ATHENA:
            return {
                type: WarehouseTypes.ATHENA,
                authenticationType: AthenaAuthenticationType.ACCESS_KEY,
                region: '',
                database: '',
                schema: '',
                s3StagingDir: '',
                accessKeyId: '',
                secretAccessKey: '',
            };
        case SupportedDbtAdapter.FABRIC:
            return {
                type: WarehouseTypes.FABRIC,
                host: '',
                port: 1433,
                database: '',
                schema: '',
                authenticationType: FabricAuthenticationType.SERVICE_PRINCIPAL,
                tenantId: '',
                clientId: '',
                clientSecret: '',
            };
        default:
            return assertUnreachable(
                dbtAdaptorType,
                `Unsupported dbt adaptor type ${dbtAdaptorType}`,
            );
    }
}

type GetWarehouseClientOptions = {
    isDbtCloudCLI: boolean;
    profilesDir: string;
    profile: string;
    target?: string;
    startOfWeek?: number;
};

/*
Generates a temporary Snowflake PAT to enable access on Lightdash which expires in 1 day.
Snowflake PAT limitations and error messages:
- 15 PATs per user: Exceeded maximum of 15 programmatic access tokens.
- Must be unique: Programmatic access token LIGHTDASH_CLI already exists.
- Can't include "-" in the name : SQL compilation error: syntax error line 1 at position 37 unexpected '-'
*/
export const createProgramaticallySnowflakePat = async (
    credentials: CreateSnowflakeCredentials,
): Promise<string> => {
    const tempClient = new SnowflakeWarehouseClient({
        ...credentials,
    });

    try {
        console.error(`\n- Creating Snowflake Programmatic Access Token\n`);
        const { tokenSecret, tokenName } =
            await tempClient.createProgrammaticAccessToken(
                `lightdash_cli_${Date.now()}`,
                1, // 1 day expiry
            );

        console.error(`\n✓ Successfully created Snowflake PAT: ${tokenName}\n`);
        return tokenSecret;
    } catch (e) {
        console.error(
            styles.error(
                `\nFailed to create Snowflake PAT: ${getErrorMessage(e)}`,
            ),
        );
        process.exit(1);
    }
    return '';
};

type GetWarehouseClientReturn = {
    warehouseClient: ReturnType<typeof warehouseClientFromCredentials>;
    credentials: CreateWarehouseCredentials;
};

export default async function getWarehouseClient(
    options: GetWarehouseClientOptions,
): Promise<GetWarehouseClientReturn> {
    let warehouseClient;
    let credentials;
    if (options.isDbtCloudCLI) {
        const dbtAdaptorType = await getDbtCloudConnectionType();
        GlobalState.debug(`> Using ${dbtAdaptorType} client mock`);
        credentials = getMockCredentials(dbtAdaptorType);

        warehouseClient = warehouseClientFromCredentials({
            ...credentials,
            startOfWeek: isWeekDay(options.startOfWeek)
                ? options.startOfWeek
                : undefined,
        });
        const config = await (getAgentConnectionSelection() === null
            ? getConfig()
            : getConfig({ readOnly: true }).then(async (currentConfig) =>
                  (
                      await import('../../agentConnections/projectSelection')
                  ).configWithAgentProject(currentConfig),
              ));
        // Overwrite methods that need to connect to the warehouse
        warehouseClient.getCatalog = async (refs) => {
            // Agent connections are only granted the single-table lookup
            const batched =
                config.context?.project &&
                getAgentConnectionSelection() === null
                    ? await getTablesSchemas(config.context.project, refs)
                    : null;
            return refs.reduce<Promise<WarehouseCatalog>>(
                async (accPromise, ref, index) => {
                    const acc = await accPromise; // Wait for the previous step's result
                    if (!config.context?.project) {
                        // If the project is not set(eg: on first project create), we can't fetch the schema
                        return acc;
                    }
                    try {
                        GlobalState.debug(
                            `> Warehouse schema information is not available in dbt Cloud CLI. The schema ${ref.database}.${ref.schema}.${ref.table} will be fetched from the active project.`,
                        );
                        const fields =
                            batched === null
                                ? await getTableSchema({
                                      projectUuid: config.context.project,
                                      tableName: ref.table,
                                      schemaName: ref.schema,
                                      databaseName: ref.database,
                                  })
                                : batched[index];
                        if (!fields) throw new Error('Table not found');
                        acc[ref.database] = {
                            [ref.schema]: {
                                [ref.table]: fields,
                            },
                        };
                    } catch (e) {
                        GlobalState.debug(
                            `Failed to get schema for ${ref.database}.${ref.schema}.${ref.table}.`,
                        );
                    }
                    return acc;
                },
                Promise.resolve({}),
            );
        };
        warehouseClient.streamQuery = async (_query, streamCallback) => {
            GlobalState.debug(
                `> WarehouseClient.streamQuery() is not supported with dbt Cloud CLI. An empty result will be used.`,
            );
            return streamCallback({ fields: {}, rows: [] });
        };
        warehouseClient.runQuery = async () => {
            GlobalState.debug(
                `> WarehouseClient.runQuery() is not supported with dbt Cloud CLI. An empty result will be used.`,
            );
            return { fields: {}, rows: [] };
        };
        warehouseClient.test = async () => {
            GlobalState.debug(
                `> WarehouseClient.test() is not supported with dbt Cloud CLI. No test will be run.`,
            );
        };
        warehouseClient.getAllTables = async () => {
            GlobalState.debug(
                `> WarehouseClient.getAllTables() is not supported with dbt Cloud CLI. An empty result will be used.`,
            );
            return [];
        };
        warehouseClient.getFields = async () => {
            GlobalState.debug(
                `> WarehouseClient.getFields() is not supported with dbt Cloud CLI. An empty result will be used.`,
            );
            return { fields: {} };
        };
    } else {
        const absoluteProfilesPath = path.resolve(options.profilesDir);
        GlobalState.debug(
            `> Using profiles dir ${absoluteProfilesPath} and profile ${options.profile}`,
        );
        const { target } = await loadDbtTarget({
            profilesDir: absoluteProfilesPath,
            profileName: options.profile,
            targetName: options.target,
        });
        GlobalState.debug(`> Using target ${target.type}`);
        credentials = await warehouseCredentialsFromDbtTarget(target);

        // Check cache before any OAuth flows to avoid repeated authentication prompts
        const cacheKey = getWarehouseClientCacheKey(credentials);

        if (warehouseClientCache.has(cacheKey)) {
            GlobalState.debug(
                `> Reusing cached warehouse client (${credentials.type})`,
            );
            const cached = warehouseClientCache.get(cacheKey)!;
            warehouseClient = cached.warehouseClient;
            credentials = cached.credentials;
        } else {
            // Exchange Databricks OAuth M2M credentials for access token if needed
            if (
                credentials.type === WarehouseTypes.DATABRICKS &&
                credentials.authenticationType ===
                    DatabricksAuthenticationType.OAUTH_M2M &&
                credentials.oauthClientId &&
                credentials.oauthClientSecret &&
                !credentials.token
            ) {
                GlobalState.debug(
                    `> Exchanging Databricks OAuth credentials for access token`,
                );
                try {
                    const { accessToken } =
                        await exchangeDatabricksOAuthCredentials(
                            credentials.serverHostName,
                            credentials.oauthClientId,
                            credentials.oauthClientSecret,
                        );
                    credentials.token = accessToken;
                } catch (e) {
                    GlobalState.debug(
                        `> Failed to exchange Databricks OAuth credentials for access token: ${getErrorMessage(
                            e,
                        )}`,
                    );
                    console.warn(
                        styles.error(
                            `\nFailed to authenticate with Databricks using M2M OAuth (client_id and client_secret). ` +
                                `Perhaps you meant to use U2M OAuth instead? Set DATABRICKS_OAUTH=u2m environment variable to force U2M authentication.`,
                        ),
                    );
                    process.exit(1);
                }
            }

            // Handle Databricks OAuth U2M authentication
            if (
                credentials.type === WarehouseTypes.DATABRICKS &&
                credentials.authenticationType ===
                    DatabricksAuthenticationType.OAUTH_U2M &&
                !credentials.token
            ) {
                const clientId =
                    credentials.oauthClientId ||
                    DATABRICKS_DEFAULT_OAUTH_CLIENT_ID;
                const tokens = await performDatabricksOAuthFlow(
                    credentials.serverHostName,
                    clientId,
                    credentials.oauthClientSecret,
                );

                // Store tokens in memory only
                credentials.token = tokens.accessToken;
                credentials.refreshToken = tokens.refreshToken;
            }

            GlobalState.debug(
                `> Creating new warehouse client to cache (${credentials.type})`,
            );

            // Runs on the user's own machine, with their own files and identity
            warehouseClient = warehouseClientFromCredentials(
                {
                    ...credentials,
                    startOfWeek: isWeekDay(options.startOfWeek)
                        ? options.startOfWeek
                        : undefined,
                },
                {
                    allowDucklakeServerFiles: true,
                    allowDucklakeAmbientCredentials: true,
                    allowRedshiftAmbientCredentials: true,
                },
            );

            warehouseClientCache.set(cacheKey, {
                warehouseClient,
                credentials,
            });
        }
    }
    return {
        warehouseClient,
        credentials,
    };
}
