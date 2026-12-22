import {
    DBT_CERTIFICATE_AUTHORITY_ENVIRONMENT_VARIABLE_KEYS,
    DBT_PROXY_ENVIRONMENT_VARIABLE_KEYS,
    isSafeDbtEnvironmentVariableKey,
} from '@lightdash/common';
import os from 'os';
import path from 'path';
import Logger from '../logging/logger';

// PATH is load bearing: getDbtExec returns bare command names and on Linux the
// lookup happens in the child against the environment we build here.
const RUNTIME_ENVIRONMENT_VARIABLE_KEYS = [
    'PATH',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
    'TZ',
];

// For `dbt deps` reaching hub.getdbt.com or cloning git packages. Proxy names
// are forwarded in both cases because tools disagree: curl ignores uppercase
// HTTP_PROXY, python reads lowercase first.
const NETWORK_ENVIRONMENT_VARIABLE_KEYS = [
    ...DBT_PROXY_ENVIRONMENT_VARIABLE_KEYS,
    ...DBT_PROXY_ENVIRONMENT_VARIABLE_KEYS.map((key) => key.toLowerCase()),
    ...DBT_CERTIFICATE_AUTHORITY_ENVIRONMENT_VARIABLE_KEYS,
];

// Host credential chains. dbt never connects, so the child never inherits
// these on its own: an administrator has to allowlist a key, and even then it
// is withheld from `dbt deps` and from explicit-credential compiles. Exact
// names rather than prefixes, since an AWS_ or AZURE_ prefix would also match
// Lightdash's own AZURE_AI_API_KEY and friends.
export const CLOUD_CREDENTIAL_ENVIRONMENT_VARIABLE_KEYS = [
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_SESSION_TOKEN',
    'AWS_ROLE_ARN',
    'AWS_ROLE_SESSION_NAME',
    'AWS_WEB_IDENTITY_TOKEN_FILE',
    'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI',
    'AWS_CONTAINER_CREDENTIALS_FULL_URI',
    'AWS_CONTAINER_AUTHORIZATION_TOKEN',
    'AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE',
    'AWS_PROFILE',
    'AWS_DEFAULT_PROFILE',
    'AWS_SHARED_CREDENTIALS_FILE',
    'AWS_CONFIG_FILE',
    'AWS_REGION', // botocore prefers this one
    'AWS_DEFAULT_REGION', // the AWS SDK used by DuckDB prefers this one
    'AWS_CA_BUNDLE',
    'AWS_STS_REGIONAL_ENDPOINTS',
    'AWS_EC2_METADATA_DISABLED',
    'AWS_EC2_METADATA_SERVICE_ENDPOINT',
    'AWS_METADATA_SERVICE_TIMEOUT',
    'AWS_METADATA_SERVICE_NUM_ATTEMPTS',
    'AWS_ENDPOINT_URL',
    'AWS_ENDPOINT_URL_S3',
    'AWS_ENDPOINT_URL_STS',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'CLOUDSDK_CONFIG',
    'GOOGLE_CLOUD_PROJECT',
    'GCLOUD_PROJECT',
    'GOOGLE_CLOUD_QUOTA_PROJECT',
    'GCE_METADATA_HOST',
    'GCE_METADATA_IP',
    'GCE_METADATA_ROOT',
    'NO_GCE_CHECK',
    'AZURE_TENANT_ID',
    'AZURE_CLIENT_ID',
    'AZURE_CLIENT_SECRET',
    'AZURE_CLIENT_CERTIFICATE_PATH',
    'AZURE_CLIENT_CERTIFICATE_PASSWORD',
    'AZURE_FEDERATED_TOKEN_FILE',
    'AZURE_AUTHORITY_HOST',
    'MSI_ENDPOINT',
    'MSI_SECRET',
    'IDENTITY_ENDPOINT',
    'IDENTITY_HEADER',
    'IMDS_ENDPOINT',
];

// `dbt deps` fetches packages from locations the dbt project names, and
// packages.yml can render env_var() into those URLs, so it gets no credentials.
export type DbtProcessCredentials = 'warehouse' | 'none';

type DbtProcessEnvironmentArgs = {
    processEnvironment: NodeJS.ProcessEnv;
    environmentVariableAllowlist: string[];
    projectEnvironment: Record<string, string>;
    profileEnvironment: Record<string, string>;
    credentials: DbtProcessCredentials;
    targetPath: string;
    homePath: string;
    partialParse: boolean;
    gitConfigGlobalPath?: string;
    explicitCredentials: boolean;
};

const inheritKeys = (
    processEnvironment: NodeJS.ProcessEnv,
    keys: string[],
): Record<string, string> =>
    keys.reduce<Record<string, string>>((acc, key) => {
        const value = processEnvironment[key];
        return value === undefined ? acc : { ...acc, [key]: value };
    }, {});

// Applies the save-time rule again, so the child never depends on its caller
// having filtered the project's variables.
const withoutBlockedKeys = (
    environment: Record<string, string>,
): Record<string, string> =>
    Object.fromEntries(
        Object.entries(environment).filter(([key]) =>
            isSafeDbtEnvironmentVariableKey(key),
        ),
    );

export const getDbtProcessEnvironment = ({
    processEnvironment,
    environmentVariableAllowlist,
    projectEnvironment,
    profileEnvironment,
    credentials,
    targetPath,
    homePath,
    partialParse,
    gitConfigGlobalPath,
    explicitCredentials,
}: DbtProcessEnvironmentArgs): Record<string, string> => {
    const shareAllowlistedCloudCredentials =
        credentials === 'warehouse' && !explicitCredentials;
    return {
        ...inheritKeys(
            processEnvironment,
            shareAllowlistedCloudCredentials
                ? environmentVariableAllowlist
                : environmentVariableAllowlist.filter(
                      (key) =>
                          !CLOUD_CREDENTIAL_ENVIRONMENT_VARIABLE_KEYS.includes(
                              key,
                          ),
                  ),
        ),
        ...withoutBlockedKeys(projectEnvironment),
        ...(credentials === 'warehouse' ? profileEnvironment : {}),
        // Runtime plumbing sits above it: PATH decides which binary runs, and the
        // proxy and CA settings decide where dbt deps fetches from, so a project
        // cannot redirect either.
        ...inheritKeys(processEnvironment, [
            ...RUNTIME_ENVIRONMENT_VARIABLE_KEYS,
            ...NETWORK_ENVIRONMENT_VARIABLE_KEYS,
        ]),
        // Off unless the compile seeds the target directory with a baseline. https://docs.getdbt.com/reference/parsing#partial-parsing
        DBT_PARTIAL_PARSE: partialParse ? 'true' : 'false',
        DBT_SEND_ANONYMOUS_USAGE_STATS: 'false', // Disable sending usage stats. https://docs.getdbt.com/reference/global-configs/usage-stats
        DBT_TARGET_PATH: targetPath,
        // Overrides `log-path` in dbt_project.yml, which would otherwise let a
        // project choose the folder dbt writes dbt.log into.
        DBT_LOG_PATH: path.join(targetPath, 'logs'),
        // dbt, and the git it starts, run project-controlled steps. A home of
        // their own keeps them from reading or leaving per-user config in the
        // server user's home.
        HOME: homePath,
        XDG_CONFIG_HOME: path.join(homePath, '.config'),
        // git reads this file in place of ~/.gitconfig and
        // $XDG_CONFIG_HOME/git/config, whose settings can name programs to run.
        GIT_CONFIG_GLOBAL: gitConfigGlobalPath ?? os.devNull,
        GIT_TERMINAL_PROMPT: '0',
    };
};

const MISSING_ENVIRONMENT_VARIABLE_REGEX =
    /Env var required but not provided: '([^']+)'/g;

// dbt raises rather than rendering empty when env_var() names an unset variable,
// so point at the project setting that provides it.
export const getMissingEnvironmentVariableHint = (
    dbtOutput: string,
): string | undefined => {
    const keys = Array.from(
        new Set(
            Array.from(
                dbtOutput.matchAll(MISSING_ENVIRONMENT_VARIABLE_REGEX),
                ([, key]) => key,
            ),
        ),
    );
    if (keys.length === 0) {
        return undefined;
    }

    Logger.warn(
        `dbt requested environment variables that Lightdash does not share with it: ${keys.join(
            ', ',
        )}`,
    );

    return `Your dbt project reads ${keys.join(
        ', ',
    )} from the environment, which is not available during compilation. Set the values in your project's dbt environment variables or ask an administrator to allow the machine environment variables with ALLOW_DBT_COMMANDS_ACCESS_TO_ENV_VARS.`;
};
