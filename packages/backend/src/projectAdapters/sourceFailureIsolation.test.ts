import {
    AuthorizationError,
    DbtError,
    DbtManifestTextError,
    NotFoundError,
    ParseError,
    UnexpectedGitError,
    type DbtLog,
} from '@lightdash/common';
import { DbtSourceError } from '../dbt/DbtSourceError';
import Logger from '../logging/logger';
import { type ProjectModel } from '../models/ProjectModel/ProjectModel';
import { CompileInterruptedError } from '../scheduler/compileShutdown';
import {
    SourceFailureIsolation,
    validateDbtSourceManifest,
} from './sourceFailureIsolation';

const setup = (count: number) => {
    const countCachedExploresForDbtSource = vi.fn(async () => count);
    const onWarning = vi.fn(async (_warning: string) => undefined);
    const isolation = new SourceFailureIsolation(
        { countCachedExploresForDbtSource } as unknown as ProjectModel,
        'project',
        'primary',
        onWarning,
    );
    return { isolation, onWarning, countCachedExploresForDbtSource };
};

afterEach(() => vi.restoreAllMocks());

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
