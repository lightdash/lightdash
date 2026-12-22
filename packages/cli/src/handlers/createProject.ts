import {
    CreateProjectOptionalCredentials,
    CreateProjectTableConfiguration,
    DbtProjectType,
    getLatestSupportDbtVersion,
    HealthState,
    ProjectType,
    SnowflakeAuthenticationType,
    WarehouseTypes,
    type ApiCreateProjectResults,
    type CreateWarehouseCredentials,
    type DbtVersionOption,
} from '@lightdash/common';
import inquirer from 'inquirer';
import path from 'path';
import { assertAgentCommandAllowed } from '../agentConnections/commandPolicy';
import { getConfig, setAnswer } from '../config';
import { getDbtContext } from '../dbt/context';
import GlobalState from '../globalState';
import * as styles from '../styles';
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { checkProjectCreationPermission, lightdashApi } from './dbt/apiClient';
import getDbtProfileTargetName from './dbt/getDbtProfileTargetName';
import { tryGetDbtVersion } from './dbt/getDbtVersion';
import getWarehouseClient, {
    createProgramaticallySnowflakePat,
} from './dbt/getWarehouseClient';
import { getFinalJobState } from './dbt/refresh';

const askToRememberAnswer = async (): Promise<void> => {
    const answers = await inquirer.prompt([
        {
            type: 'confirm',
            name: 'isConfirm',
            message: 'Do you want to save this answer for next time?',
        },
    ]);
    if (answers.isConfirm) {
        await setAnswer({
            permissionToStoreWarehouseCredentials: true,
        });
    }
};

const askPermissionToStoreWarehouseCredentials = async (
    assumeYes: boolean = false,
): Promise<boolean> => {
    if (GlobalState.isNonInteractive() || assumeYes) {
        GlobalState.debug('> Auto-accepting warehouse credentials storage');
        return true;
    }

    const config = await getConfig();
    const savedAnswer = config.answers?.permissionToStoreWarehouseCredentials;
    if (!savedAnswer) {
        const spinner = GlobalState.getActiveSpinner();
        if (spinner) {
            spinner.stop();
        }
        const answers = await inquirer.prompt([
            {
                type: 'confirm',
                name: 'isConfirm',
                message:
                    'Do you confirm Lightdash can store your warehouse credentials so you can run queries in Lightdash?',
            },
        ]);
        if (answers.isConfirm) {
            await askToRememberAnswer();
        }
        if (spinner) {
            spinner.start();
        }
        return answers.isConfirm;
    }
    return savedAnswer;
};

type CreateProjectOptions = {
    name: string;
    projectDir: string;
    profilesDir: string;
    target: string | undefined;
    profile: string | undefined;
    type: ProjectType;
    startOfWeek?: number;
    upstreamProjectUuid?: string;
    tableConfiguration?: CreateProjectTableConfiguration;
    copyContent?: boolean;
    asyncCopyContent?: boolean;
    warehouseCredentials?: boolean;
    targetPath?: string;
    assumeYes?: boolean;
    expiresIn?: number;
    disableTimestampConversion?: boolean;
};

const isSnowflakeSsoEnabled = async (): Promise<boolean> => {
    const response = await lightdashApi<HealthState>({
        method: 'GET',
        url: `/api/v1/health?skipMigrationCheck=true`,
        body: undefined,
    });

    return response?.auth?.snowflake?.enabled ?? false;
};

export const applySnowflakeSsoHandling = async (
    credentials: CreateWarehouseCredentials,
): Promise<CreateWarehouseCredentials | null> => {
    if (credentials.type !== WarehouseTypes.SNOWFLAKE) {
        return credentials;
    }

    if (credentials.authenticationType === SnowflakeAuthenticationType.SSO) {
        // The profile's OAuth access token is short-lived, never store it on the project
        if (await isSnowflakeSsoEnabled()) {
            console.error(
                styles.info(
                    `\nLightdash server has Snowflake OAuth authentication enabled.
We will ask for user credentials again on the Lightdash UI.\n`,
                ),
            );
            // Same shape as externalbrowser: the server accepts it without a stored token
            return {
                ...credentials,
                token: undefined,
                authenticationType:
                    SnowflakeAuthenticationType.EXTERNAL_BROWSER,
                requireUserCredentials: true,
            };
        }
        console.error(
            styles.warning(
                `Your dbt profile uses a Snowflake OAuth access token, which can't be saved as project credentials because it expires.
Snowflake OAuth authentication is disabled on the server. Continuing without storing warehouse credentials, as with --no-warehouse-credentials.`,
            ),
        );
        return null;
    }

    if (
        credentials.authenticationType !==
        SnowflakeAuthenticationType.EXTERNAL_BROWSER
    ) {
        return credentials;
    }

    const snowflakeSsoEnabled = await isSnowflakeSsoEnabled();

    if (snowflakeSsoEnabled) {
        console.error(
            styles.info(
                `\nLightdash server has Snowflake OAuth authentication enabled.
We will ask for user credentials again on the Lightdash UI.\n`,
            ),
        );
        return {
            ...credentials,
            requireUserCredentials: true,
        };
    }

    console.error(
        styles.warning(
            `\nUser has externalbrowser snowflake authentication.
We will generate programatically a temporary PAT to enable access on Lightdash which expires in 1 day.
For a better user experience, we recommend enabling Snowflake OAuth authentication on the server.\n`,
        ),
    );
    const patToken = await createProgramaticallySnowflakePat(credentials);
    return {
        ...credentials,
        authenticationType: SnowflakeAuthenticationType.PASSWORD,
        password: patToken,
    };
};

// The dbt Cloud CLI client is a mock: its DuckDB credentials are a placeholder
export const withoutDbtCloudDuckdbPlaceholder = (
    credentials: CreateWarehouseCredentials,
    isDbtCloudCLI: boolean,
) => {
    if (!isDbtCloudCLI || credentials.type !== WarehouseTypes.DUCKDB) {
        return credentials;
    }
    console.error(
        styles.warning(
            `\nThe dbt Cloud CLI gives no DuckDB connection details. Continuing without storing warehouse credentials, as with --no-warehouse-credentials.\n`,
        ),
    );
    return null;
};

type LoadWarehouseCredentialsOptions = {
    projectDir: string;
    profilesDir: string;
    target?: string;
    profile?: string;
    startOfWeek?: number;
    assumeYes?: boolean;
    targetPath?: string;
};

type LoadWarehouseCredentialsResult = {
    credentials: CreateWarehouseCredentials | null;
    targetName: string;
    dbtVersionOption: DbtVersionOption;
    isDbtCloudCLI: boolean;
};

export const loadWarehouseCredentialsFromProfiles = async (
    options: LoadWarehouseCredentialsOptions,
): Promise<LoadWarehouseCredentialsResult | null> => {
    const absoluteProjectPath = path.resolve(options.projectDir);

    const dbtVersionResult = await tryGetDbtVersion();
    if (!dbtVersionResult.success) {
        throw dbtVersionResult.error;
    }
    const { isDbtCloudCLI } = dbtVersionResult.version;
    const dbtVersionOption = dbtVersionResult.version.versionOption;

    const context = await getDbtContext({
        projectDir: absoluteProjectPath,
        targetPath: options.targetPath,
    });
    GlobalState.debug(
        `> Using profiles dir ${options.profilesDir} and profile ${
            options.profile || context.profileName
        }`,
    );
    const targetName = await getDbtProfileTargetName({
        isDbtCloudCLI,
        profilesDir: options.profilesDir,
        profile: options.profile || context.profileName,
        target: options.target,
    });
    GlobalState.debug(`> Using target name ${targetName}`);

    const canStoreWarehouseCredentials =
        await askPermissionToStoreWarehouseCredentials(options.assumeYes);
    if (!canStoreWarehouseCredentials) {
        return null;
    }

    const result = await getWarehouseClient({
        isDbtCloudCLI,
        profilesDir: options.profilesDir,
        profile: options.profile || context.profileName,
        target: options.target,
        startOfWeek: options.startOfWeek,
    });
    const { credentials } = result;

    if (
        credentials.type === WarehouseTypes.BIGQUERY &&
        credentials.keyfileContents.project_id &&
        credentials.keyfileContents.project_id !== credentials.project
    ) {
        if (GlobalState.isNonInteractive() && !options.assumeYes) {
            throw new Error(
                `BigQuery project mismatch: credentials file uses "${credentials.keyfileContents.project_id}" ` +
                    `but profiles.yml specifies "${credentials.project}". ` +
                    'This may cause permission issues. Use --assume-yes to bypass this warning.',
            );
        }

        if (options.assumeYes) {
            GlobalState.debug(
                `> Auto-accepting BigQuery project mismatch (credentials: ${credentials.keyfileContents.project_id}, profiles: ${credentials.project})`,
            );
        } else {
            const spinner = GlobalState.getActiveSpinner();
            spinner?.stop();
            const answers = await inquirer.prompt([
                {
                    type: 'confirm',
                    name: 'isConfirm',
                    message: `${styles.title(
                        'Warning',
                    )}: Your project on your credentials file ${styles.title(
                        credentials.keyfileContents.project_id,
                    )} does not match your project on your profiles.yml ${styles.title(
                        credentials.project,
                    )}, this might cause permission issues when accessing data on the warehouse. Are you sure you want to continue?`,
                },
            ]);

            if (!answers.isConfirm) {
                process.exit(1);
            }
            spinner?.start();
        }
    }

    const storableCredentials = withoutDbtCloudDuckdbPlaceholder(
        credentials,
        isDbtCloudCLI,
    );
    const finalCredentials =
        storableCredentials === null
            ? null
            : await applySnowflakeSsoHandling(storableCredentials);

    return {
        credentials: finalCredentials,
        targetName,
        dbtVersionOption,
        isDbtCloudCLI,
    };
};

export const createProject = async (
    options: CreateProjectOptions,
): Promise<ApiCreateProjectResults | undefined> => {
    assertAgentCommandAllowed('deploy', { create: true });
    await checkProjectCreationPermission(
        options.upstreamProjectUuid,
        options.type,
    );

    let targetName: string | undefined;
    let credentials: CreateWarehouseCredentials | undefined;
    let isDbtCloudCLI = false;
    let dbtVersionOption: DbtVersionOption = getLatestSupportDbtVersion();

    if (options.warehouseCredentials === false) {
        GlobalState.debug('> Creating project without warehouse credentials');
        // No dbt needed - use defaults set above
    } else {
        const loaded = await loadWarehouseCredentialsFromProfiles({
            projectDir: options.projectDir,
            profilesDir: options.profilesDir,
            target: options.target,
            profile: options.profile,
            startOfWeek: options.startOfWeek,
            assumeYes: options.assumeYes,
            targetPath: options.targetPath,
        });
        if (!loaded) {
            // User declined to store warehouse credentials
            GlobalState.debug(
                '> User declined to store warehouse credentials use --no-warehouse-credentials to create a project without warehouse credentials',
            );
            return undefined;
        }
        credentials = loaded.credentials ?? undefined;
        targetName = loaded.targetName;
        isDbtCloudCLI = loaded.isDbtCloudCLI;
        dbtVersionOption = loaded.dbtVersionOption;

        if (
            options.disableTimestampConversion !== undefined &&
            credentials?.type === WarehouseTypes.SNOWFLAKE
        ) {
            credentials = {
                ...credentials,
                disableTimestampConversion: options.disableTimestampConversion,
            };
        }
    }

    const project: CreateProjectOptionalCredentials = {
        name: options.name,
        type: options.type,
        warehouseConnection: credentials,
        copyWarehouseConnectionFromUpstreamProject:
            isDbtCloudCLI ||
            (credentials === undefined &&
                options.upstreamProjectUuid !== undefined),
        dbtConnection: {
            type: DbtProjectType.NONE,
            target: targetName,
        },
        upstreamProjectUuid: options.upstreamProjectUuid,
        dbtVersion: dbtVersionOption,
        tableConfiguration: options.tableConfiguration,
        copyContent: options.copyContent,
        asyncCopyContent: options.asyncCopyContent ?? false,
        ...(options.expiresIn !== undefined
            ? { expiresInHours: options.expiresIn }
            : {}),
    };

    const result = await lightdashApi<ApiCreateProjectResults>({
        method: 'POST',
        url: `/api/v1/org/projects`,
        body: JSON.stringify(project),
    });
    if (result.contentCopyJobUuid) {
        await getFinalJobState(
            result.contentCopyJobUuid,
            'Copying preview content',
        );
        return { ...result, hasContentCopy: true };
    }
    return result;
};
