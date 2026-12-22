import {
    AuthorizationError,
    NotFoundError,
    SupportedDbtVersions,
    UnexpectedGitError,
    UnexpectedServerError,
    type DbtManifest,
    type ExploreError,
} from '@lightdash/common';
import { GitError } from 'simple-git';
import { warehouseClientMock } from '../utils/QueryBuilder/MetricQueryBuilder.mock';
import { DbtBaseProjectAdapter } from './dbtBaseProjectAdapter';
import { DbtGitProjectAdapter } from './dbtGitProjectAdapter';
import { gitErrorHandler } from './gitRepository';
import { removeEscapingSymlinks } from './projectFiles';

vi.mock('./projectFiles', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./projectFiles')>()),
    removeEscapingSymlinks: vi.fn(async () => []),
}));

const buildGitAdapter = () => {
    const adapter = new DbtBaseProjectAdapter(
        {} as DbtGitProjectAdapter['dbtClient'],
        warehouseClientMock,
        { warehouseCatalog: undefined, onWarehouseCatalogChange: vi.fn() },
        SupportedDbtVersions.V1_7,
    );
    Object.setPrototypeOf(adapter, DbtGitProjectAdapter.prototype);
    return adapter as DbtGitProjectAdapter;
};

const TOKEN_URL =
    'https://lightdash:ghp_secret_token_123@github.com/org/repo.git';

const GIT_STDERR_WITH_TOKEN = `Cloning into '/tmp/git_abc'...\nfatal: Authentication failed for '${TOKEN_URL}/'\n`;

describe('gitErrorHandler', () => {
    it('should strip credentials from stderr on the authentication failed branch', () => {
        try {
            gitErrorHandler(new Error(GIT_STDERR_WITH_TOKEN), 'org/repo');
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(AuthorizationError);
            const serialized = JSON.stringify(e);
            expect(serialized).not.toContain('ghp_secret_token_123');
            expect(serialized).toContain('//*****@github.com');
        }
    });

    it('should strip credentials from stderr on the fallback branch', () => {
        try {
            gitErrorHandler(
                new Error(
                    `fatal: unable to access '${TOKEN_URL}/': Could not resolve host`,
                ),
                'org/repo',
            );
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(UnexpectedGitError);
            expect((e as Error).message).not.toContain('ghp_secret_token_123');
            expect((e as Error).message).toContain('//*****@github.com');
        }
    });

    it('should strip credentials when the thrown value is not an Error', () => {
        try {
            gitErrorHandler(GIT_STDERR_WITH_TOKEN, 'org/repo');
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(UnexpectedServerError);
            expect((e as Error).message).not.toContain('ghp_secret_token_123');
            expect((e as Error).message).toContain('//*****@github.com');
        }
    });

    it('should strip credentials from stderr on the GitError branch', () => {
        try {
            gitErrorHandler(
                new GitError(
                    { commands: ['clone', TOKEN_URL] } as never,
                    `Cloning into '/tmp/git_abc'...\nfatal: unable to access '${TOKEN_URL}/': server certificate verification failed\n`,
                ),
                'org/repo',
            );
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(UnexpectedGitError);
            expect((e as Error).message).not.toContain('ghp_secret_token_123');
            expect((e as Error).message).toContain('//*****@github.com');
        }
    });

    it('should return a NotFoundError without stderr for unknown repositories', () => {
        try {
            gitErrorHandler(
                new Error(
                    "remote: Repository not found.\nfatal: repository 'https://github.com/org/repo.git/' not found",
                ),
                'org/repo',
            );
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(NotFoundError);
            expect((e as Error).message).toContain(
                'Could not find git repository "org/repo"',
            );
        }
    });
});

describe('Git explore compilation', () => {
    afterEach(() => vi.restoreAllMocks());

    it.each(['prepareExploreStream', 'compileAllExplores'] as const)(
        '%s refreshes the checkout, then forwards every compile argument',
        async (method) => {
            const adapter = buildGitAdapter();
            const refresh = vi.fn(async () => undefined);
            Object.defineProperty(adapter, '_refreshRepo', { value: refresh });
            adapter.dbtClient = {
                installDeps: vi.fn(async () => undefined),
            } as unknown as DbtGitProjectAdapter['dbtClient'];
            const explore: ExploreError = {
                name: 'orders',
                label: 'Orders',
                errors: [],
            };
            const prepare = vi
                .mocked(
                    vi.spyOn(
                        DbtBaseProjectAdapter.prototype,
                        'prepareExploreStream',
                    ),
                )
                .mockImplementation(async () => {
                    expect(refresh).toHaveBeenCalledTimes(1);
                    return (async function* stream() {
                        yield explore;
                    })();
                });

            const result = await adapter[method](undefined, false, true, true);
            const collected = [];
            for await (const item of result) collected.push(item);

            expect(collected).toEqual([explore]);
            expect(prepare).toHaveBeenCalledExactlyOnceWith(
                undefined,
                false,
                true,
                true,
            );
            expect(refresh).toHaveBeenCalledTimes(1);
        },
    );
});

describe('Git manifest fetch', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('refreshes and installs dependencies once across two manifest fetches', async () => {
        vi.mocked(removeEscapingSymlinks).mockClear();
        const adapter = buildGitAdapter();
        const refresh = vi.fn(async () => {
            vi.advanceTimersByTime(12500);
        });
        Object.defineProperty(adapter, '_refreshRepo', { value: refresh });
        const manifest = { nodes: {} } as unknown as DbtManifest;
        const installDeps = vi.fn(async () => {
            vi.advanceTimersByTime(2300);
        });
        const getDbtManifest = vi.fn(async () => {
            vi.advanceTimersByTime(15300);
            return { manifest };
        });
        adapter.dbtClient = {
            installDeps,
            getDbtManifest,
        } as unknown as DbtGitProjectAdapter['dbtClient'];
        await adapter.prepareDbtSource();
        await expect(adapter.getDbtManifest()).resolves.toEqual({
            manifest,
            timings: { gitRefreshMs: 12500, depsMs: 2300, manifestMs: 15300 },
        });
        await expect(adapter.getDbtManifest()).resolves.toEqual({
            manifest,
            timings: { gitRefreshMs: null, depsMs: null, manifestMs: 15300 },
        });
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(installDeps).toHaveBeenCalledTimes(1);
        expect(getDbtManifest).toHaveBeenCalledTimes(2);
        // Packages installed by dbt deps are swept before dbt parses them.
        expect(removeEscapingSymlinks).toHaveBeenCalledTimes(1);
        expect(installDeps.mock.invocationCallOrder[0]).toBeLessThan(
            vi.mocked(removeEscapingSymlinks).mock.invocationCallOrder[0],
        );
        expect(
            vi.mocked(removeEscapingSymlinks).mock.invocationCallOrder[0],
        ).toBeLessThan(getDbtManifest.mock.invocationCallOrder[0]);
    });
});
