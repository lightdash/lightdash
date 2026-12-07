import {
    AuthorizationError,
    DbtError,
    DbtManifestTextError,
    DbtProjectType,
    NotFoundError,
    ParseError,
    UnexpectedGitError,
    WarehouseTypes,
    type CreateWarehouseCredentials,
    type DbtLog,
    type DbtProjectConfig,
} from '@lightdash/common';
import { inspect } from 'util';
import { DbtSourceError } from '../dbt/DbtSourceError';
import Logger from '../logging/logger';
import { type ProjectModel } from '../models/ProjectModel/ProjectModel';
import { CompileInterruptedError } from '../scheduler/compileShutdown';
import { GithubAppNotInstalledError } from './githubAuthorization';
import {
    CompileSecretValues,
    isFatalSourceFailure,
    SourceFailureIsolation,
    validateDbtSourceManifest,
} from './sourceFailureIsolation';
import { markSourcePreparationFailure } from './sourcePreparationFailure';

const setup = (
    count: number,
    secretValues: CompileSecretValues = new CompileSecretValues(),
    keepsProjectConfig = false,
) => {
    const countCachedExploresForDbtSource = vi.fn(async () => count);
    const onWarning = vi.fn(async (_warning: string) => undefined);
    const isolation = new SourceFailureIsolation(
        { countCachedExploresForDbtSource } as unknown as ProjectModel,
        'project',
        'primary',
        onWarning,
        secretValues,
        keepsProjectConfig,
    );
    return { isolation, onWarning, countCachedExploresForDbtSource };
};

const errorLog = (msg: string): DbtLog =>
    ({
        info: {
            level: 'error',
            msg,
            invocation_id: '1',
            name: 'MainEncounteredError',
            ts: '',
        },
        data: {},
    }) as unknown as DbtLog;

const azureSource = {
    type: DbtProjectType.AZURE_DEVOPS,
    personal_access_token: 'syntheticazurepat0123456789',
    organization: 'acme',
    project: 'analytics',
    repository: 'finance',
    branch: 'main',
    project_sub_path: '/',
    environment: [
        { key: 'PACKAGES_TOKEN', value: 'syntheticEnvValue42' },
        { key: 'PACKAGES_SECRET', value: 'syn+thetic/Secret=9' },
    ],
} as unknown as DbtProjectConfig;

const postgresCredentials = {
    type: WarehouseTypes.POSTGRES,
    host: 'db.internal.example.com',
    user: 'reporting_reader',
    password: 'SyntheticWarehousePw9',
    port: 5432,
    dbname: 'analytics',
    schema: 'finance_marts',
} as unknown as CreateWarehouseCredentials;

const knownSecrets = () => {
    const secretValues = new CompileSecretValues();
    secretValues.addDbtConnection(azureSource);
    secretValues.addWarehouseCredentials(postgresCredentials);
    secretValues.addDbtTarget({
        kind: 'target',
        target: { type: 'postgres', host: 'db.internal.example.com' },
        environment: {
            LIGHTDASH_DBT_PROFILE_VAR_TOKEN: 'syntheticResolvedAccessToken',
        },
        files: [
            {
                name: 'keyfile.json',
                content: 'syntheticKeyfileContents0123',
                environmentVariable: 'GOOGLE_APPLICATION_CREDENTIALS',
            },
        ],
    });
    return secretValues;
};

const skipWith = async (
    cause: unknown,
    secretValues: CompileSecretValues = knownSecrets(),
) => {
    const { isolation } = setup(0, secretValues);
    const log = vi.spyOn(Logger, 'warn');
    await isolation.skip(
        'broken',
        'Broken',
        new DbtSourceError('Failed to load dbt source "Broken": x', cause),
        'manifest',
    );
    const [, reason] = isolation.warnings[0].split('\n');
    return { isolation, reason, log };
};

afterEach(() => vi.restoreAllMocks());

it.each([false, true])(
    'reports preparation failures only for individual source compiles (%s)',
    async (individual) => {
        const { isolation } = setup(1, undefined, individual);
        const depsFailure = new DbtError('dbt deps failed');
        markSourcePreparationFailure(depsFailure);
        await isolation.skip(
            'broken',
            'Broken source',
            new DbtSourceError('Fetch failed', depsFailure),
            'manifest',
        );
        expect(isolation.warnings).toEqual([
            expect.stringContaining(
                individual
                    ? 'could not load the repository or install dbt packages'
                    : 'could not parse, list models, or validate the manifest',
            ),
        ]);
    },
);

it('names the missing GitHub App and explains which settings the refresh keeps', async () => {
    const { isolation } = setup(1, undefined, true);
    const githubFailure = new GithubAppNotInstalledError(
        'The app was not installed.',
    );
    await isolation.skip(
        'broken',
        'Broken source',
        new DbtSourceError('Fetch failed', githubFailure),
        'manifest',
    );
    expect(isolation.warnings).toEqual([
        expect.stringContaining('the GitHub App is not installed'),
    ]);
    expect(isolation.warnings[0]).toContain(
        'The project keeps previous parameters, table groups, categories, and defaults that are missing from this refresh until every source compiles.',
    );
});

it('says why a source failed without exposing credentials', async () => {
    const { isolation, onWarning } = setup(3);
    const log = vi.spyOn(Logger, 'warn');
    const secrets = [
        'ghp_syntheticGithubToken0123456789',
        'synthetic-password',
        'github_pat_synthetic_0123456789',
        'synthetic-secret-value',
        'MIIEsyntheticKeyBody',
    ];
    const error = new DbtSourceError(
        'Failed to load dbt source "Broken source" (org/repo): wrapped',
        new UnexpectedGitError(
            [
                'Error while running "clone": fatal: unable to access',
                "'https://lightdash:synthetic-password@github.com/org/repo.git/'",
                'with ghp_syntheticGithubToken0123456789',
                'and github_pat_synthetic_0123456789',
                'password=synthetic-secret-value',
                '-----BEGIN PRIVATE KEY-----MIIEsyntheticKeyBody-----END PRIVATE KEY-----',
            ].join(' '),
        ),
    );
    expect(
        await isolation.skip('broken', 'Broken source', error, 'prepare'),
    ).toBe(true);
    expect(isolation.failedSourceUuids).toEqual(['broken']);
    expect(isolation.warnings).toEqual([
        expect.stringMatching(
            /^Source "Broken source" failed: could not load the repository or install dbt packages; kept its 3 explores from the last successful refresh\.\nError while running "clone": fatal: unable to access/,
        ),
    ]);
    expect(onWarning).toHaveBeenCalledWith(isolation.warnings[0]);
    expect(isolation.skippedSources).toEqual([
        {
            kind: 'source',
            name: 'Broken source',
            message: isolation.warnings[0],
        },
    ]);
    expect(log).toHaveBeenCalledWith(
        expect.stringContaining(
            'Error while running "clone": fatal: unable to access',
        ),
        {
            event: 'dbt.compile.sourceSkipped',
            projectUuid: 'project',
            sourceUuid: 'broken',
            reasonClass: 'prepare',
            carriedExploreCount: 3,
            message: expect.stringContaining(
                'Error while running "clone": fatal: unable to access',
            ),
        },
    );
    for (const secret of secrets) {
        expect(
            JSON.stringify([isolation.warnings, log.mock.calls]),
        ).not.toContain(secret);
    }
});

it.each([
    [
        'a GitLab token in a clone URL',
        new UnexpectedGitError(
            'Error while running "clone": fatal: unable to access \'https://lightdash:glpat-syntheticGitlabToken01@gitlab.example.com/acme/finance.git/\'',
        ),
        'glpat-syntheticGitlabToken01',
    ],
    [
        'an Azure DevOps token in a clone URL',
        new UnexpectedGitError(
            'Error while running "clone": fatal: unable to access \'https://syntheticazuretoken0123456789@dev.azure.com/acme/analytics/_git/finance/\'',
        ),
        'syntheticazuretoken0123456789',
    ],
    [
        'a GitLab token on its own',
        new AuthorizationError(
            'GitLab refused token glpat-syntheticGitlabToken01 for this repository',
        ),
        'glpat-syntheticGitlabToken01',
    ],
    [
        'a dbt Cloud API key on its own',
        new DbtError(
            'Invalid service token dbtc_syntheticDbtCloudKey0123456789 for environment 1234',
        ),
        'dbtc_syntheticDbtCloudKey0123456789',
    ],
    [
        'a dbt Cloud personal token on its own',
        new DbtError(
            'The token dbtu_syntheticDbtCloudUserToken01 cannot read environment 1234',
        ),
        'dbtu_syntheticDbtCloudUserToken01',
    ],
    [
        'a dbt Cloud API key in an authorization header',
        new DbtError(
            'Request failed with headers {"Authorization":"Bearer syntheticDbtCloudKey0123456789"}',
        ),
        'syntheticDbtCloudKey0123456789',
    ],
])('masks %s in the reason', async (_case, cause, secret) => {
    const { isolation } = setup(0);
    const log = vi.spyOn(Logger, 'warn');
    await isolation.skip(
        'broken',
        'Broken',
        new DbtSourceError('Failed to load dbt source "Broken": x', cause),
        'prepare',
    );
    expect(isolation.warnings[0]).toContain('*****');
    expect(JSON.stringify([isolation.warnings, log.mock.calls])).not.toContain(
        secret,
    );
});

it.each([
    [
        'a missing repository',
        new NotFoundError(
            'Could not find git repository "org/missing". Check that your personal access token has access to the repository and that the repository name is correct.',
        ),
        'Could not find git repository "org/missing". Check that your personal access token has access to the repository and that the repository name is correct.',
    ],
    [
        'a refused sign-in',
        new AuthorizationError(
            'Git credentials not recognized for this repository',
        ),
        'Git credentials not recognized for this repository',
    ],
    [
        'a dbt error with its error logs',
        new DbtError('Failed to run "dbt ls" with dbt version "v1.12"', [
            {
                info: {
                    level: 'error',
                    msg: 'dbt found two resources with the database representation "postgres"."jaffle"."orders"',
                    invocation_id: '1',
                    name: 'MainEncounteredError',
                    ts: '',
                },
                data: {},
            },
            {
                info: {
                    level: 'info',
                    msg: 'Running with dbt=1.12',
                    invocation_id: '1',
                    name: 'MainReportVersion',
                    ts: '',
                },
                data: {},
            },
        ] as unknown as DbtLog[]),
        'Failed to run "dbt ls" with dbt version "v1.12": dbt found two resources with the database representation "postgres"."jaffle"."orders"',
    ],
    [
        'a broken Lightdash YAML file',
        new ParseError(
            'Failed to read YAML from /tmp/native_git_DD74Q8/examples/xt2/broken/models/broken.yml: bad indentation of a mapping entry (7:9)',
        ),
        'Failed to read YAML from examples/xt2/broken/models/broken.yml: bad indentation of a mapping entry (7:9)',
    ],
])('says why a source failed for %s', async (_case, cause, reason) => {
    const { isolation } = setup(0);
    await isolation.skip(
        'broken',
        'Broken',
        new DbtSourceError('Failed to load dbt source "Broken": x', cause),
        'manifest',
    );
    expect(isolation.warnings).toEqual([
        `Source "Broken" failed: could not parse, list models, or validate the manifest; no explores from a previous successful refresh are available; nothing was carried.\n${reason}`,
    ]);
});

it('cuts a long reason', async () => {
    const { isolation } = setup(0);
    await isolation.skip(
        'broken',
        'Broken',
        new Error(`dbt error ${'x'.repeat(5000)}`),
        'manifest',
    );
    const [, reason] = isolation.warnings[0].split('\n');
    expect(reason.length).toBeLessThanOrEqual(1000);
    expect(reason.startsWith('dbt error xxx')).toBe(true);
    expect(reason.endsWith('…')).toBe(true);
});

it('does not cut a long reason inside a character', async () => {
    const { isolation } = setup(0);
    await isolation.skip(
        'broken',
        'Broken',
        new Error(`dbt error ${'x'.repeat(488)}\u{1F600}${'y'.repeat(100)}`),
        'manifest',
    );
    const [, reason] = isolation.warnings[0].split('\n');
    expect(reason.endsWith('…')).toBe(true);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(reason)).toBe(false);
    expect(JSON.stringify(reason)).not.toContain('\\ud83d');
});

it('names each source and its reason when every source fails', async () => {
    const { isolation } = setup(2);
    await isolation.skip(
        'a',
        'first',
        new DbtError('dbt project directory not found: /missing'),
        'manifest',
    );
    await isolation.skip(
        'b',
        'second',
        new NotFoundError('Could not find git repository "org/missing".'),
        'manifest',
    );
    const error = isolation.everySourceFailedError();
    expect(error.message).toBe(
        [
            'Every source failed to compile.',
            'Source "first" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.',
            'dbt project directory not found: /missing',
            'Source "second" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.',
            'Could not find git repository "org/missing".',
        ].join('\n'),
    );
});

it('reports that a source with no last-good explores carries nothing', async () => {
    const { isolation } = setup(0);
    await isolation.skip(
        'new',
        'New source',
        new Error('parse error'),
        'manifest',
    );
    expect(isolation.warnings).toEqual([
        expect.stringContaining('nothing was carried'),
    ]);
});

it('leaves primary failures fatal', async () => {
    const { isolation, countCachedExploresForDbtSource } = setup(3);
    expect(
        await isolation.skip(
            'primary',
            'Primary',
            new Error('failed'),
            'manifest',
        ),
    ).toBe(false);
    expect(countCachedExploresForDbtSource).not.toHaveBeenCalled();
});

it.each([
    new CompileInterruptedError(),
    new DOMException('cancelled', 'AbortError'),
    new DOMException('timed out', 'TimeoutError'),
    new DbtError('Found a cycle: model.a -> model.b'),
    new DbtError('The ref is ambiguous'),
])('keeps interruption and graph errors fatal: %s', async (error) => {
    const { isolation, countCachedExploresForDbtSource } = setup(3);
    expect(
        await isolation.skip(
            'broken',
            'Broken',
            new DbtSourceError('wrapped', error),
            'manifest',
        ),
    ).toBe(false);
    expect(countCachedExploresForDbtSource).not.toHaveBeenCalled();
});

it('emits one warning when preflight and resolution see the same failure', async () => {
    const { isolation, onWarning } = setup(3);
    await isolation.skip('broken', 'Broken', new Error('failed'), 'prepare');
    await isolation.skip('broken', 'Broken', new Error('failed'), 'prepare');
    expect(onWarning).toHaveBeenCalledOnce();
});

it('rejects unsupported manifest adapters at the source boundary', () => {
    expect(() =>
        validateDbtSourceManifest({
            nodes: {},
            metrics: {},
            docs: {},
            metadata: {
                adapter_type: 'unsupported',
                generated_at: '',
                dbt_schema_version: '/v12.json',
            },
        }),
    ).toThrow('unsupported adapter');
});

it('keeps the original source error out of serialized error fields', () => {
    const cause = new Error('synthetic-token');
    const error = new DbtSourceError('Source failed', cause);
    expect(error.cause).toBe(cause);
    expect(Object.keys(error)).not.toContain('cause');
    expect(JSON.stringify(error)).not.toContain('synthetic-token');
});

it('isolates typed text validation failures even when the source name contains graph-error words', async () => {
    const { isolation } = setup(2);
    await expect(
        isolation.skip(
            'invalid',
            'ambiguous source',
            new DbtSourceError(
                'wrapped',
                new DbtManifestTextError(
                    'Source "ambiguous source": U+0000 at manifest.metadata.',
                ),
            ),
            'manifest',
        ),
    ).resolves.toBe(true);
    expect(isolation.failedSourceUuids).toEqual(['invalid']);
    expect(isolation.warnings).toEqual([
        'Source "ambiguous source" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.\nSource "ambiguous source": U+0000 at manifest.metadata.',
    ]);
});

describe('masks every secret value the server holds for the compile', () => {
    it('masks a token without a prefix printed outside a URL user part', async () => {
        const { isolation, reason, log } = await skipWith(
            new UnexpectedGitError(
                'Error while running "fetch": remote: TF401019: the credential syntheticazurepat0123456789 is not valid',
            ),
        );
        expect(reason).toBe(
            'Error while running "fetch": remote: TF401019: the credential ***** is not valid',
        );
        expect(
            JSON.stringify([isolation.warnings, log.mock.calls]),
        ).not.toContain('syntheticazurepat0123456789');
    });

    it('masks a warehouse password in a dbt error line', async () => {
        const { reason } = await skipWith(
            new DbtError('Failed to run "dbt ls"', [
                errorLog(
                    'Database Error: could not sign in to db.internal.example.com as reporting_reader with SyntheticWarehousePw9',
                ),
            ]),
        );
        expect(reason).toBe(
            'Failed to run "dbt ls": Database Error: could not sign in to db.internal.example.com as reporting_reader with *****',
        );
    });

    it('keeps a warehouse user name and the public fields of a key file', async () => {
        const secretValues = new CompileSecretValues();
        secretValues.addWarehouseCredentials({
            type: WarehouseTypes.BIGQUERY,
            project: 'analytics-project',
            keyfileContents: {
                type: 'service_account',
                project_id: 'analytics-project',
                client_email: 'reader@analytics-project.iam.example.com',
                private_key_id: 'syntheticPrivateKeyId0123',
                private_key: 'syntheticPrivateKeyBody0123456789',
            },
        } as unknown as CreateWarehouseCredentials);
        secretValues.addDbtTarget({
            kind: 'target',
            target: { type: 'postgres' },
            environment: {
                LIGHTDASH_DBT_PROFILE_VAR_USER: 'reporting_reader',
                LIGHTDASH_DBT_PROFILE_VAR_PASSWORD: 'SyntheticProfilePw55',
            },
        });
        const { reason } = await skipWith(
            new DbtError(
                'Database Error: reader@analytics-project.iam.example.com (service_account) cannot read analytics-project.finance.orders as reporting_reader; key syntheticPrivateKeyId0123 syntheticPrivateKeyBody0123456789 SyntheticProfilePw55',
            ),
            secretValues,
        );
        expect(reason).toBe(
            'Database Error: reader@analytics-project.iam.example.com (service_account) cannot read analytics-project.finance.orders as reporting_reader; key ***** ***** *****',
        );
    });

    it('keeps the public fields of a key file that a BigQuery dbt profile holds', async () => {
        const secretValues = new CompileSecretValues();
        secretValues.addDbtTarget({
            kind: 'target',
            target: { type: 'bigquery' },
            environment: {
                LIGHTDASH_DBT_PROFILE_VAR_TYPE: 'service_account',
                LIGHTDASH_DBT_PROFILE_VAR_PROJECT_ID: 'analytics-project',
                LIGHTDASH_DBT_PROFILE_VAR_CLIENT_EMAIL:
                    'reader@analytics-project.iam.example.com',
                LIGHTDASH_DBT_PROFILE_VAR_PRIVATE_KEY_ID:
                    'syntheticPrivateKeyId0123',
                LIGHTDASH_DBT_PROFILE_VAR_PRIVATE_KEY:
                    'syntheticPrivateKeyBody0123456789',
            },
        });
        const { reason } = await skipWith(
            new DbtError(
                'Access Denied: Table analytics-project:finance.orders: User reader@analytics-project.iam.example.com (service_account) does not have permission; key syntheticPrivateKeyId0123 syntheticPrivateKeyBody0123456789',
            ),
            secretValues,
        );
        expect(reason).toBe(
            'Access Denied: Table analytics-project:finance.orders: User reader@analytics-project.iam.example.com (service_account) does not have permission; key ***** *****',
        );
    });

    it('masks every profile value of a warehouse that is not BigQuery', async () => {
        const secretValues = new CompileSecretValues();
        secretValues.addDbtTarget({
            kind: 'target',
            target: { type: 'databricks' },
            environment: {
                LIGHTDASH_DBT_PROFILE_VAR_CLIENT_ID: 'syntheticClientId0123',
            },
        });
        const { reason } = await skipWith(
            new DbtError('Database Error: client syntheticClientId0123'),
            secretValues,
        );
        expect(reason).toBe('Database Error: client *****');
    });

    it('masks an environment variable value in a URL path', async () => {
        const { reason } = await skipWith(
            new DbtError(
                'Got an error cloning https://git.example.com/syntheticEnvValue42/packages.git',
            ),
        );
        expect(reason).toBe(
            'Got an error cloning https://git.example.com/*****/packages.git',
        );
    });

    it('masks the URL-encoded form of a value', async () => {
        const { reason } = await skipWith(
            new DbtError(
                'Got an error cloning https://git.example.com/syn%2Bthetic%2FSecret%3D9/packages.git',
            ),
        );
        expect(reason).toBe(
            'Got an error cloning https://git.example.com/*****/packages.git',
        );
    });

    it('masks generated profile variables and files', async () => {
        const { reason } = await skipWith(
            new DbtError(
                'Runtime Error: token syntheticResolvedAccessToken was rejected; keyfile syntheticKeyfileContents0123 is invalid',
            ),
        );
        expect(reason).toBe(
            'Runtime Error: token ***** was rejected; keyfile ***** is invalid',
        );
    });

    it('leaves a short value to the patterns', async () => {
        const secretValues = new CompileSecretValues();
        secretValues.addWarehouseCredentials({
            ...postgresCredentials,
            user: 'db',
            password: 'pw123',
        } as CreateWarehouseCredentials);
        const { reason } = await skipWith(
            new DbtError(
                'Database Error: relation db.pw123_orders does not exist; password=pw123',
            ),
            secretValues,
        );
        expect(reason).toBe(
            'Database Error: relation db.pw123_orders does not exist; password=*****',
        );
    });

    it('keeps values that are not secret', async () => {
        const { reason } = await skipWith(
            new DbtError(
                'Database Error: schema finance_marts on db.internal.example.com in analytics/finance (main) is missing',
            ),
        );
        expect(reason).toBe(
            'Database Error: schema finance_marts on db.internal.example.com in analytics/finance (main) is missing',
        );
    });

    it('still masks token shapes it was not told about', async () => {
        const { reason } = await skipWith(
            new UnexpectedGitError(
                "fatal: unable to access 'https://x:otherSyntheticToken01@github.com/org/repo.git/' with ghp_syntheticGithubToken0123456789",
            ),
        );
        expect(reason).toBe(
            "fatal: unable to access 'https://*****@github.com/org/repo.git/' with *****",
        );
    });

    it('keeps an existing reason unchanged when it holds no secret', async () => {
        const { isolation } = await skipWith(
            new NotFoundError(
                'Could not find git repository "org/missing". Check that your personal access token has access to the repository and that the repository name is correct.',
            ),
        );
        expect(isolation.warnings).toEqual([
            'Source "Broken" failed: could not parse, list models, or validate the manifest; no explores from a previous successful refresh are available; nothing was carried.\nCould not find git repository "org/missing". Check that your personal access token has access to the repository and that the repository name is correct.',
        ]);
    });

    it('masks the reason and logs of the every-source-failed error', async () => {
        const { isolation } = setup(0, knownSecrets());
        await isolation.skip(
            'broken',
            'Broken',
            new DbtSourceError(
                'Failed to load dbt source "Broken": x',
                new DbtError('Failed to run "dbt ls"', [
                    errorLog(
                        'Database Error: password SyntheticWarehousePw9 was refused',
                    ),
                ]),
            ),
            'manifest',
        );
        const error = isolation.everySourceFailedError();
        expect(error.message).toContain(
            'Database Error: password ***** was refused',
        );
        expect(error.logs.map((log) => log.info.msg)).toEqual([
            'Database Error: password ***** was refused',
        ]);
        expect(
            JSON.stringify([error.message, error.logs, error]),
        ).not.toContain('SyntheticWarehousePw9');
    });

    it('masks the error that stops the compile for a source', () => {
        const { isolation } = setup(0, knownSecrets());
        const cause = new DbtError('Found a cycle: model.a -> model.b', [
            errorLog('cycle found while using syntheticEnvValue42'),
        ]);
        const error = isolation.sourceError(
            'Failed to load dbt source "Broken": Found a cycle with syntheticEnvValue42',
            cause,
        );
        expect(error.message).toBe(
            'Failed to load dbt source "Broken": Found a cycle with *****',
        );
        expect(error.logs.map((log) => log.info.msg)).toEqual([
            'cycle found while using *****',
        ]);
        expect(error.cause).toBe(cause);
        expect(isFatalSourceFailure(error)).toBe(true);
    });

    it('never shows the secret values when the holder is logged or serialised', () => {
        const secretValues = knownSecrets();
        const { isolation } = setup(0, secretValues);
        const shown = [
            JSON.stringify(secretValues),
            JSON.stringify(isolation),
            inspect(secretValues, { depth: 10, showHidden: true }),
            inspect(isolation, { depth: 10, showHidden: true }),
        ].join('\n');
        [
            'syntheticazurepat0123456789',
            'SyntheticWarehousePw9',
            'syntheticEnvValue42',
            'syntheticResolvedAccessToken',
        ].forEach((secret) => expect(shown).not.toContain(secret));
    });
});
