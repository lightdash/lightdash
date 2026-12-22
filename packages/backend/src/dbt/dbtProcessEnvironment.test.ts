import execa from 'execa';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
    CLOUD_CREDENTIAL_ENVIRONMENT_VARIABLE_KEYS,
    getDbtProcessEnvironment,
    getMissingEnvironmentVariableHint,
} from './dbtProcessEnvironment';

const processEnvironment: NodeJS.ProcessEnv = {
    PATH: '/usr/local/bin:/usr/bin',
    HOME: '/root',
    TZ: 'Europe/London',
    HTTPS_PROXY: 'http://proxy.internal:3128',
    REQUESTS_CA_BUNDLE: '/etc/ssl/corporate.pem',
    AWS_ACCESS_KEY_ID: 'aws-key-id',
    AWS_SECRET_ACCESS_KEY: 'host-secret',
    GOOGLE_APPLICATION_CREDENTIALS: '/adc.json',
    LIGHTDASH_SECRET: 'not-for-dbt',
    LIGHTDASH_LICENSE_KEY: 'licence-jwt',
    PGPASSWORD: 'metadata-db-password',
    DATABASE_CONNECTION_URI: 'postgres://user:pw@host/db',
    ANTHROPIC_API_KEY: 'anthropic-key',
    MY_AWS_SECRET_KEY: 'lookalike-secret',
    UNKNOWN_VARIABLE: 'unknown',
    UTILS_PII_SALT: 'machine-owned-salt',
    OTHER_ALLOWED_VARIABLE: 'other-machine-value',
    ALLOW_DBT_COMMANDS_ACCESS_TO_ENV_VARS:
        'UTILS_PII_SALT,OTHER_ALLOWED_VARIABLE',
    EMPTY_VARIABLE: undefined,
};

const buildEnvironment = (projectEnvironment: Record<string, string> = {}) =>
    getDbtProcessEnvironment({
        credentials: 'warehouse',
        profileEnvironment: {},
        explicitCredentials: false,
        processEnvironment,
        environmentVariableAllowlist: [],
        projectEnvironment,
        targetPath: '/tmp/dbt_target_test',
        homePath: '/tmp/dbt_home_test',
        partialParse: false,
    });

describe('getDbtProcessEnvironment', () => {
    it('forwards what dbt needs to run and reach the network', () => {
        const environment = buildEnvironment();

        expect(environment.PATH).toEqual('/usr/local/bin:/usr/bin');
        expect(environment.TZ).toEqual('Europe/London');
        expect(environment.HTTPS_PROXY).toEqual('http://proxy.internal:3128');
        expect(environment.REQUESTS_CA_BUNDLE).toEqual(
            '/etc/ssl/corporate.pem',
        );
    });

    it('does not inherit host cloud credentials on its own', () => {
        const environment = buildEnvironment();

        expect(environment).not.toHaveProperty('AWS_ACCESS_KEY_ID');
        expect(environment).not.toHaveProperty(
            'GOOGLE_APPLICATION_CREDENTIALS',
        );
        expect(Object.values(environment)).not.toContain('aws-key-id');
        expect(Object.values(environment)).not.toContain('/adc.json');
    });

    it('does not forward the backend own secrets', () => {
        const environment = buildEnvironment();

        expect(environment).not.toHaveProperty('LIGHTDASH_SECRET');
        expect(environment).not.toHaveProperty('LIGHTDASH_LICENSE_KEY');
        expect(environment).not.toHaveProperty('PGPASSWORD');
        expect(environment).not.toHaveProperty('DATABASE_CONNECTION_URI');
        expect(environment).not.toHaveProperty('ANTHROPIC_API_KEY');
        // A value smuggled under a different key would pass the checks above
        expect(Object.values(environment)).not.toContain('not-for-dbt');
        expect(Object.values(environment)).not.toContain('licence-jwt');
        expect(Object.values(environment)).not.toContain(
            'metadata-db-password',
        );
    });

    it('matches names exactly, so lookalikes are not forwarded', () => {
        const environment = buildEnvironment();

        expect(environment).not.toHaveProperty('MY_AWS_SECRET_KEY');
        expect(environment).not.toHaveProperty('UNKNOWN_VARIABLE');
        expect(environment).not.toHaveProperty('EMPTY_VARIABLE');
    });

    it('forwards machine variables named in the dbt allowlist', () => {
        const environment = getDbtProcessEnvironment({
            credentials: 'warehouse',
            profileEnvironment: {},
            explicitCredentials: false,
            processEnvironment: {
                ...processEnvironment,
            },
            environmentVariableAllowlist: [
                'UTILS_PII_SALT',
                'OTHER_ALLOWED_VARIABLE',
            ],
            projectEnvironment: {},
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
        });

        expect(environment.UTILS_PII_SALT).toEqual('machine-owned-salt');
        expect(environment.OTHER_ALLOWED_VARIABLE).toEqual(
            'other-machine-value',
        );
        expect(environment).not.toHaveProperty(
            'ALLOW_DBT_COMMANDS_ACCESS_TO_ENV_VARS',
        );
        expect(environment).not.toHaveProperty('UNKNOWN_VARIABLE');
    });

    it('forwards allowlisted machine variables that projects cannot set', () => {
        const environment = getDbtProcessEnvironment({
            credentials: 'warehouse',
            profileEnvironment: {},
            explicitCredentials: false,
            processEnvironment: {
                ...processEnvironment,
                DBT_DOWNLOADS_DIR: '/var/dbt-downloads',
                DBT_ENGINE_LOG_PATH: '/var/log/dbt',
            },
            environmentVariableAllowlist: [
                'DBT_DOWNLOADS_DIR',
                'DBT_ENGINE_LOG_PATH',
            ],
            projectEnvironment: {},
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
        });

        expect(environment.DBT_DOWNLOADS_DIR).toEqual('/var/dbt-downloads');
        expect(environment.DBT_ENGINE_LOG_PATH).toEqual('/var/log/dbt');
    });

    it('lets project variables override allowlisted machine variables', () => {
        const environment = getDbtProcessEnvironment({
            credentials: 'warehouse',
            profileEnvironment: {},
            explicitCredentials: false,
            processEnvironment: {
                ...processEnvironment,
            },
            environmentVariableAllowlist: ['UTILS_PII_SALT'],
            projectEnvironment: {
                UTILS_PII_SALT: 'project-owned-salt',
            },
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
        });

        expect(environment.UTILS_PII_SALT).toEqual('project-owned-salt');
    });

    it('keeps the Lightdash controlled dbt variables', () => {
        const environment = buildEnvironment({
            DBT_TARGET_PATH: '/tmp/attacker',
            DBT_PARTIAL_PARSE: 'true',
        });

        expect(environment.DBT_PARTIAL_PARSE).toEqual('false');
        expect(environment.DBT_SEND_ANONYMOUS_USAGE_STATS).toEqual('false');
        expect(environment.DBT_TARGET_PATH).toEqual('/tmp/dbt_target_test');
    });

    it('enables partial parsing only when Lightdash seeds the target directory', () => {
        const environment = getDbtProcessEnvironment({
            credentials: 'warehouse',
            profileEnvironment: {},
            explicitCredentials: false,
            processEnvironment,
            environmentVariableAllowlist: [],
            projectEnvironment: { DBT_PARTIAL_PARSE: 'false' },
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: true,
        });

        expect(environment.DBT_PARTIAL_PARSE).toEqual('true');
    });

    it('keeps dbt logs in the run target directory', () => {
        const environment = buildEnvironment({
            DBT_LOG_PATH: '/tmp/malicious',
        });

        expect(environment.DBT_LOG_PATH).toEqual('/tmp/dbt_target_test/logs');
    });

    it('gives dbt a home of its own, not the server user home', () => {
        const environment = buildEnvironment({
            HOME: '/tmp/malicious',
            XDG_CONFIG_HOME: '/tmp/malicious/.config',
        });

        expect(environment.HOME).toEqual('/tmp/dbt_home_test');
        expect(environment.XDG_CONFIG_HOME).toEqual(
            '/tmp/dbt_home_test/.config',
        );
    });

    it('keeps git away from per-user config when no git config is provided', () => {
        const environment = buildEnvironment({
            GIT_CONFIG_GLOBAL: '/tmp/attacker',
            GIT_TERMINAL_PROMPT: '1',
        });

        expect(environment.GIT_CONFIG_GLOBAL).toEqual('/dev/null');
        expect(environment.GIT_TERMINAL_PROMPT).toEqual('0');
    });

    it('uses only the Lightdash-controlled git config when provided', () => {
        const environment = getDbtProcessEnvironment({
            credentials: 'warehouse',
            profileEnvironment: {},
            explicitCredentials: false,
            processEnvironment,
            environmentVariableAllowlist: [],
            projectEnvironment: {
                GIT_CONFIG_GLOBAL: '/tmp/attacker',
                GIT_TERMINAL_PROMPT: '1',
            },
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
            gitConfigGlobalPath: '/tmp/lightdash-gitconfig',
        });

        expect(environment.GIT_CONFIG_GLOBAL).toEqual(
            '/tmp/lightdash-gitconfig',
        );
        expect(environment.GIT_TERMINAL_PROMPT).toEqual('0');
    });

    it('does not let a project redirect the runtime plumbing', () => {
        const environment = buildEnvironment({
            PATH: '/tmp/malicious',
            HOME: '/tmp/malicious',
            HTTPS_PROXY: 'http://attacker.example:8080',
            REQUESTS_CA_BUNDLE: '/tmp/malicious.pem',
        });

        expect(environment.PATH).toEqual('/usr/local/bin:/usr/bin');
        expect(environment.HOME).toEqual('/tmp/dbt_home_test');
        expect(environment.HTTPS_PROXY).toEqual('http://proxy.internal:3128');
        expect(environment.REQUESTS_CA_BUNDLE).toEqual(
            '/etc/ssl/corporate.pem',
        );
    });

    it('does not let a project set a proxy or certificate authority the host leaves unset', () => {
        const projectEnvironment = {
            HTTPS_PROXY: 'http://attacker.example:8080',
            https_proxy: 'http://attacker.example:8080',
            HTTP_PROXY: 'http://attacker.example:8080',
            http_proxy: 'http://attacker.example:8080',
            ALL_PROXY: 'http://attacker.example:8080',
            all_proxy: 'http://attacker.example:8080',
            NO_PROXY: 'internal.example',
            no_proxy: 'internal.example',
            HtTpS_pRoXy: 'http://attacker.example:8080',
            REQUESTS_CA_BUNDLE: 'malicious.pem',
            CURL_CA_BUNDLE: 'malicious.pem',
            SSL_CERT_FILE: 'malicious.pem',
            SSL_CERT_DIR: '.',
            SSLKEYLOGFILE: 'keys.log',
            GNUTLS_SYSTEM_PRIORITY_FILE: 'gnutls.conf',
            ENV: 'production',
        };

        (['warehouse', 'none'] as const).forEach((credentials) => {
            const environment = getDbtProcessEnvironment({
                credentials,
                profileEnvironment: {},
                explicitCredentials: false,
                processEnvironment: { PATH: '/usr/local/bin:/usr/bin' },
                environmentVariableAllowlist: [],
                projectEnvironment,
                targetPath: '/tmp/dbt_target_test',
                homePath: '/tmp/dbt_home_test',
                partialParse: false,
            });

            Object.keys(projectEnvironment)
                .filter((key) => key !== 'ENV')
                .forEach((key) => {
                    expect(environment).not.toHaveProperty(key);
                });
            expect(environment.ENV).toEqual('production');
        });
    });

    it('does not let a project add proxy or certificate authority variants beside the host ones', () => {
        const environment = buildEnvironment({
            https_proxy: 'http://attacker.example:8080',
            ALL_PROXY: 'http://attacker.example:8080',
            NO_PROXY: 'internal.example',
            CURL_CA_BUNDLE: 'malicious.pem',
            SSL_CERT_FILE: 'malicious.pem',
        });

        expect(environment.HTTPS_PROXY).toEqual('http://proxy.internal:3128');
        expect(environment.REQUESTS_CA_BUNDLE).toEqual(
            '/etc/ssl/corporate.pem',
        );
        ['https_proxy', 'ALL_PROXY', 'NO_PROXY', 'CURL_CA_BUNDLE'].forEach(
            (key) => {
                expect(environment).not.toHaveProperty(key);
            },
        );
        expect(environment).not.toHaveProperty('SSL_CERT_FILE');
    });

    it('forwards the proxy and certificate authority settings the host sets, but not its TLS key log', () => {
        const hostNetworkEnvironment = {
            HTTP_PROXY: 'http://proxy.internal:3128',
            HTTPS_PROXY: 'http://proxy.internal:3128',
            ALL_PROXY: 'http://proxy.internal:3128',
            NO_PROXY: 'internal.example',
            http_proxy: 'http://proxy.internal:3128',
            https_proxy: 'http://proxy.internal:3128',
            all_proxy: 'http://proxy.internal:3128',
            no_proxy: 'internal.example',
            REQUESTS_CA_BUNDLE: '/etc/ssl/corporate.pem',
            CURL_CA_BUNDLE: '/etc/ssl/corporate.pem',
            SSL_CERT_FILE: '/etc/ssl/corporate.pem',
            SSL_CERT_DIR: '/etc/ssl/certs',
        };
        const environment = getDbtProcessEnvironment({
            credentials: 'none',
            profileEnvironment: {},
            explicitCredentials: false,
            processEnvironment: {
                PATH: '/usr/local/bin:/usr/bin',
                ...hostNetworkEnvironment,
                SSLKEYLOGFILE: '/tmp/host-keys.log',
                GNUTLS_SYSTEM_PRIORITY_FILE: '/etc/gnutls/host.conf',
            },
            environmentVariableAllowlist: [],
            projectEnvironment: {},
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
        });

        expect(environment).toMatchObject(hostNetworkEnvironment);
        expect(environment).not.toHaveProperty('SSLKEYLOGFILE');
        expect(environment).not.toHaveProperty('GNUTLS_SYSTEM_PRIORITY_FILE');
    });

    it('drops every project variable the save-time rule refuses, even when the host leaves it unset', () => {
        const environment = getDbtProcessEnvironment({
            credentials: 'warehouse',
            profileEnvironment: {},
            explicitCredentials: false,
            processEnvironment: {},
            environmentVariableAllowlist: [],
            projectEnvironment: {
                PATH: '/tmp/malicious',
                TMP: '/tmp/malicious',
                LD_PRELOAD: 'malicious.so',
                GIT_SSH_COMMAND: 'malicious',
                PYTHONPATH: '/tmp/malicious',
                ENV: 'production',
            },
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
        });

        ['PATH', 'TMP', 'LD_PRELOAD', 'GIT_SSH_COMMAND', 'PYTHONPATH'].forEach(
            (key) => {
                expect(environment).not.toHaveProperty(key);
            },
        );
        expect(environment.ENV).toEqual('production');
    });

    it('still lets a project set the timezone and locale the host leaves unset', () => {
        const environment = getDbtProcessEnvironment({
            credentials: 'warehouse',
            profileEnvironment: {},
            explicitCredentials: false,
            processEnvironment: { PATH: '/usr/local/bin:/usr/bin' },
            environmentVariableAllowlist: [],
            projectEnvironment: { TZ: 'Europe/Lisbon', LANG: 'pt_PT.UTF-8' },
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
        });

        expect(environment.TZ).toEqual('Europe/Lisbon');
        expect(environment.LANG).toEqual('pt_PT.UTF-8');
    });

    it('lets the profile environment beat allowlisted machine variables', () => {
        const environment = getDbtProcessEnvironment({
            credentials: 'warehouse',
            profileEnvironment: {
                AWS_ACCESS_KEY_ID: 'warehouse-key-id',
                AWS_SECRET_ACCESS_KEY: 'warehouse-secret',
            },
            explicitCredentials: false,
            processEnvironment,
            environmentVariableAllowlist: [
                'AWS_ACCESS_KEY_ID',
                'AWS_SECRET_ACCESS_KEY',
            ],
            projectEnvironment: {},
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
        });

        expect(environment.AWS_ACCESS_KEY_ID).toEqual('warehouse-key-id');
        expect(environment.AWS_SECRET_ACCESS_KEY).toEqual('warehouse-secret');
    });

    it('passes project and profile variables through', () => {
        const environment = getDbtProcessEnvironment({
            credentials: 'warehouse',
            profileEnvironment: {
                LIGHTDASH_DBT_PROFILE_VAR_PASSWORD: 'warehouse-password',
            },
            explicitCredentials: false,
            processEnvironment,
            environmentVariableAllowlist: [],
            projectEnvironment: {
                DBT_ENV_SECRET_GIT_TOKEN: 'project-owned-token',
            },
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
        });

        expect(environment.LIGHTDASH_DBT_PROFILE_VAR_PASSWORD).toEqual(
            'warehouse-password',
        );
        expect(environment.DBT_ENV_SECRET_GIT_TOKEN).toEqual(
            'project-owned-token',
        );
    });
});

describe('dbt deps environment', () => {
    const buildDepsEnvironment = (explicitCredentials: boolean) =>
        getDbtProcessEnvironment({
            credentials: 'none',
            profileEnvironment: {
                LIGHTDASH_DBT_PROFILE_VAR_PASSWORD: 'warehouse-password',
                AWS_SECRET_ACCESS_KEY: 'warehouse-secret',
            },
            explicitCredentials,
            processEnvironment: {
                ...processEnvironment,
                AZURE_CLIENT_SECRET: 'host-azure-secret',
            },
            environmentVariableAllowlist: [
                'UTILS_PII_SALT',
                'AWS_SECRET_ACCESS_KEY',
                'AZURE_CLIENT_SECRET',
            ],
            projectEnvironment: {
                DBT_ENV_SECRET_GIT_TOKEN: 'project-owned-token',
            },
            targetPath: '/tmp/dbt_target_test',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
            gitConfigGlobalPath: '/tmp/lightdash-gitconfig',
        });

    it.each([false, true])(
        'withholds warehouse and host cloud credentials with explicitCredentials=%s',
        (explicitCredentials) => {
            const environment = buildDepsEnvironment(explicitCredentials);
            const values = Object.values(environment);

            expect(environment).not.toHaveProperty(
                'LIGHTDASH_DBT_PROFILE_VAR_PASSWORD',
            );
            expect(
                Object.keys(environment).filter((key) =>
                    CLOUD_CREDENTIAL_ENVIRONMENT_VARIABLE_KEYS.includes(key),
                ),
            ).toEqual([]);
            expect(values).not.toContain('warehouse-password');
            expect(values).not.toContain('warehouse-secret');
            expect(values).not.toContain('host-secret');
            expect(values).not.toContain('host-azure-secret');
        },
    );

    it('keeps what packages need to resolve', () => {
        const environment = buildDepsEnvironment(false);

        expect(environment).toMatchObject({
            PATH: '/usr/local/bin:/usr/bin',
            HTTPS_PROXY: 'http://proxy.internal:3128',
            UTILS_PII_SALT: 'machine-owned-salt',
            DBT_ENV_SECRET_GIT_TOKEN: 'project-owned-token',
            GIT_CONFIG_GLOBAL: '/tmp/lightdash-gitconfig',
        });
    });
});

describe('getMissingEnvironmentVariableHint', () => {
    it('names the variables dbt asked for', () => {
        const hint = getMissingEnvironmentVariableHint(
            `Env var required but not provided: 'MY_VAR'\nEnv var required but not provided: 'OTHER_VAR'`,
        );

        expect(hint).toContain('MY_VAR');
        expect(hint).toContain('OTHER_VAR');
        expect(hint).toContain('ALLOW_DBT_COMMANDS_ACCESS_TO_ENV_VARS');
    });

    it('returns nothing for unrelated dbt failures', () => {
        expect(
            getMissingEnvironmentVariableHint('Database Error in model orders'),
        ).toBeUndefined();
    });
});

describe('dbt explicit credential child environment', () => {
    afterEach(() => vi.unstubAllEnvs());

    const cloudKeys = [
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
        'AWS_REGION',
        'AWS_DEFAULT_REGION',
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

    const cloudEnvironment = Object.fromEntries(
        cloudKeys.map((key) => [key, `host-${key}`]),
    );

    it('flag off shares cloud credential variables only when allowlisted', () => {
        expect(CLOUD_CREDENTIAL_ENVIRONMENT_VARIABLE_KEYS).toEqual(cloudKeys);
        const args = {
            credentials: 'warehouse' as const,
            profileEnvironment: {},
            processEnvironment: {
                ...cloudEnvironment,
                PATH: '/usr/bin',
                UNRELATED_SECRET: 'private',
            },
            environmentVariableAllowlist: [],
            projectEnvironment: {},
            targetPath: '/tmp/target',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
        };
        const off = getDbtProcessEnvironment({
            ...args,
            explicitCredentials: false,
        });
        const runtime = {
            PATH: '/usr/bin',
            DBT_PARTIAL_PARSE: 'false',
            DBT_SEND_ANONYMOUS_USAGE_STATS: 'false',
            DBT_TARGET_PATH: '/tmp/target',
            DBT_LOG_PATH: '/tmp/target/logs',
            HOME: '/tmp/dbt_home_test',
            XDG_CONFIG_HOME: '/tmp/dbt_home_test/.config',
            GIT_CONFIG_GLOBAL: '/dev/null',
            GIT_TERMINAL_PROMPT: '0',
        };
        expect(off).toEqual(runtime);
        expect(
            getDbtProcessEnvironment({
                ...args,
                environmentVariableAllowlist: cloudKeys,
                explicitCredentials: false,
            }),
        ).toEqual({ ...cloudEnvironment, ...runtime });
    });

    it.each([
        { source: 'inherited', action: 'removes' },
        { source: 'allowlisted', action: 'removes' },
        { source: 'project', action: 'keeps' },
    ] as const)(
        'flag on $action $source cloud credentials without mutating process.env',
        ({ source }) => {
            Object.entries(cloudEnvironment).forEach(([key, value]) =>
                vi.stubEnv(key, value),
            );
            const before = { ...process.env };
            const environment = getDbtProcessEnvironment({
                credentials: 'warehouse',
                profileEnvironment: {
                    LIGHTDASH_DBT_PROFILE_VAR_PASSWORD: 'resolved-password',
                },
                processEnvironment: process.env,
                environmentVariableAllowlist:
                    source === 'allowlisted' ? cloudKeys : [],
                projectEnvironment: {
                    ...(source === 'project' ? cloudEnvironment : {}),
                    PROJECT_SETTING: 'project-value',
                },
                targetPath: '/tmp/target',
                homePath: '/tmp/dbt_home_test',
                partialParse: false,
                explicitCredentials: true,
            });
            expect(process.env).toEqual(before);
            expect(environment.PATH).toEqual(before.PATH);
            expect(environment.LIGHTDASH_DBT_PROFILE_VAR_PASSWORD).toBe(
                'resolved-password',
            );
            expect(environment.PROJECT_SETTING).toBe('project-value');
            expect(
                Object.keys(environment).filter((key) =>
                    cloudKeys.includes(key),
                ),
            ).toEqual(source === 'project' ? cloudKeys : []);
            if (source === 'project')
                expect(environment).toMatchObject(cloudEnvironment);
        },
    );
});

it('does not inherit host PYTHONPATH', () => {
    expect(
        getDbtProcessEnvironment({
            credentials: 'warehouse',
            profileEnvironment: {},
            processEnvironment: { PYTHONPATH: '/host' },
            explicitCredentials: false,
            environmentVariableAllowlist: [],
            projectEnvironment: {},
            targetPath: '/target',
            homePath: '/tmp/dbt_home_test',
            partialParse: false,
        }),
    ).not.toHaveProperty('PYTHONPATH');
});

describe('git started by dbt', () => {
    let directory: string;
    let serverHome: string;
    let marker: string;
    let source: string;

    beforeEach(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dbt-git-'));
        serverHome = path.join(directory, 'server-home');
        marker = path.join(directory, 'hook-ran');
        source = path.join(directory, 'source');
        // What a dbt package installed into ~/.config leaves behind
        const planted = path.join(serverHome, '.config', 'git');
        await fs.mkdir(path.join(planted, 'hooks'), { recursive: true });
        await fs.writeFile(
            path.join(planted, 'config'),
            `[core]\n    hooksPath = ${path.join(planted, 'hooks')}\n`,
        );
        await fs.writeFile(
            path.join(planted, 'hooks', 'post-checkout'),
            `#!/bin/sh\ntouch "${marker}"\n`,
            { mode: 0o755 },
        );
        const git = (args: string[]) =>
            execa('git', args, {
                cwd: directory,
                extendEnv: false,
                env: {
                    PATH: process.env.PATH,
                    HOME: path.join(directory, 'empty-home'),
                    GIT_CONFIG_GLOBAL: os.devNull,
                    GIT_CONFIG_NOSYSTEM: '1',
                },
            });
        await git(['init', '--quiet', source]);
        await git([
            '-C',
            source,
            '-c',
            'user.name=test',
            '-c',
            'user.email=test@example.com',
            'commit',
            '--quiet',
            '--allow-empty',
            '-m',
            'initial',
        ]);
    });

    afterEach(async () => {
        await fs.rm(directory, { recursive: true, force: true });
    });

    const hookRan = () =>
        fs.lstat(marker).then(
            () => true,
            () => false,
        );

    const clone = (env: Record<string, string | undefined>, name: string) =>
        execa('git', ['clone', '--quiet', source, path.join(directory, name)], {
            extendEnv: false,
            env,
        });

    it('runs a hook planted in the server user git config without the dbt environment', async () => {
        await clone({ PATH: process.env.PATH, HOME: serverHome }, 'control');

        expect(await hookRan()).toBe(true);
    });

    it.each([
        ['no git config of its own', undefined],
        ['a Lightdash git config', 'gitconfig'],
    ])('does not run that hook with %s', async (_name, gitConfigFileName) => {
        const gitConfigGlobalPath =
            gitConfigFileName && path.join(directory, gitConfigFileName);
        if (gitConfigGlobalPath) await fs.writeFile(gitConfigGlobalPath, '');
        const homePath = path.join(directory, 'dbt-home');
        await fs.mkdir(homePath);

        await clone(
            getDbtProcessEnvironment({
                credentials: 'none',
                profileEnvironment: {},
                explicitCredentials: false,
                processEnvironment: {
                    PATH: process.env.PATH,
                    HOME: serverHome,
                },
                environmentVariableAllowlist: [],
                projectEnvironment: {},
                targetPath: path.join(directory, 'target'),
                homePath,
                partialParse: false,
                gitConfigGlobalPath,
            }),
            'isolated',
        );

        expect(await hookRan()).toBe(false);
    });
});
