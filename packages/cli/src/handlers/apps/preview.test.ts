import { type DataAppCode } from '@lightdash/common';
import execa from 'execa';
import { promises as fs } from 'fs';
import inquirer from 'inquirer';
import * as os from 'os';
import * as path from 'path';
import type { Mock } from 'vitest';
import { runWithAgentConnectionSelection } from '../../credentials';
import GlobalState from '../../globalState';
import { getAuthHeader } from '../utils';
import { writeBundleToDir } from './appCodeFiles';
import {
    assertNodeModulesPresent,
    assertScaffoldingSupportsPreviewProxy,
    buildPreviewChildEnv,
    ensureNodeModules,
    fetchBrowserImageOrigins,
    preflightPreviewRequest,
    previewAppStateMessage,
    projectNotFoundMessage,
    removeLegacyPreviewCredential,
    resolvePreviewAppLink,
    resolvePreviewPort,
    resolvePreviewTarget,
} from './preview';

vi.mock('execa');
vi.mock('inquirer', () => ({ default: { prompt: vi.fn() } }));

const previewBundle: DataAppCode = {
    manifest: {
        codeVersion: 1 as const,
        appUuid: 'app-uuid-1',
        projectUuid: 'proj-uuid-1',
        version: 2,
        name: 'Preview App',
        description: '',
        template: null,
        downloadedAt: '2026-07-01T00:00:00.000Z',
    },
    files: [],
};

describe('getAuthHeader', () => {
    it('uses ApiKey authentication for personal access tokens', () => {
        expect(getAuthHeader('ldpat_secret')).toBe('ApiKey ldpat_secret');
    });

    it('uses Bearer authentication for service-account tokens', () => {
        expect(getAuthHeader('ldsvc_secret')).toBe('Bearer ldsvc_secret');
    });
});

describe('buildPreviewChildEnv app uuid', () => {
    const base = {
        serverUrl: 'http://localhost:3000',
        projectUuid: 'p',
        proxyPort: 1,
        proxyNonce: 'n',
        parentEnv: {},
    };

    it('passes the linked app uuid to the SDK', () => {
        expect(
            buildPreviewChildEnv({ ...base, appUuid: 'app-1' })
                .VITE_LIGHTDASH_APP_UUID,
        ).toBe('app-1');
    });

    it('clears it when the folder has no deployed app, overriding .env.local', () => {
        expect(buildPreviewChildEnv(base).VITE_LIGHTDASH_APP_UUID).toBe('');
    });
});

describe('buildPreviewChildEnv', () => {
    it('passes through only required host variables and no parent secrets', () => {
        const env = buildPreviewChildEnv({
            serverUrl: 'http://localhost:3000',
            projectUuid: 'proj-uuid-1',
            proxyPort: 45678,
            proxyNonce: 'nonce-abc',
            browserImageOrigins: ['https://tiles.example.com'],
            parentEnv: {
                HOME: '/home/developer',
                PATH: '/usr/bin',
                LIGHTDASH_API_KEY: 'ldpat_parent_secret',
                LIGHTDASH_PROXY_AUTHORIZATION: 'Basic parent-secret',
                NPM_TOKEN: 'npm_parent_secret',
                VITE_LIGHTDASH_API_KEY: 'ldpat_browser_secret',
            },
        });
        expect(env).toEqual({
            HOME: '/home/developer',
            PATH: '/usr/bin',
            VITE_LIGHTDASH_URL: 'http://localhost:3000',
            VITE_LIGHTDASH_API_KEY: 'nonce-abc',
            VITE_LIGHTDASH_PROJECT_UUID: 'proj-uuid-1',
            VITE_LIGHTDASH_APP_UUID: '',
            LIGHTDASH_PREVIEW_PROXY_TARGET: 'http://127.0.0.1:45678',
            LIGHTDASH_PREVIEW_PROXY_NONCE: 'nonce-abc',
            LIGHTDASH_PREVIEW_BROWSER_IMAGE_ORIGINS:
                '["https://tiles.example.com"]',
        });
        expect(env).not.toHaveProperty('LIGHTDASH_API_KEY');
        expect(env).not.toHaveProperty('LIGHTDASH_PROXY_AUTHORIZATION');
        expect(env).not.toHaveProperty('NPM_TOKEN');
        for (const value of Object.values(env)) {
            expect(value).not.toMatch(/^ld(pat|svc)_/);
        }
    });

    it('strips a trailing slash from the server url', () => {
        const env = buildPreviewChildEnv({
            serverUrl: 'http://localhost:3000/',
            projectUuid: 'p',
            proxyPort: 1,
            proxyNonce: 'n',
        });
        expect(env.VITE_LIGHTDASH_URL).toBe('http://localhost:3000');
    });
});

describe('resolvePreviewAppLink', () => {
    const { appUuid: _appUuid, ...slugManifest } = {
        ...previewBundle.manifest,
        slug: 'sales-app',
    };
    const listing = (results: unknown, status = 200) =>
        vi.fn().mockResolvedValue({
            ok: status === 200,
            status,
            json: async () => ({ results }),
        }) as unknown as typeof fetch;
    const resolve = (
        manifest: DataAppCode['manifest'],
        fetchFn: typeof fetch,
    ) =>
        resolvePreviewAppLink({
            manifest,
            projectUuid: 'proj-uuid-1',
            serverUrl: 'https://lightdash.example.com',
            authorization: 'ApiKey token',
            fetchFn,
        });

    it('matches the deployed app by manifest slug', async () => {
        const fetchFn = listing([
            { appUuid: 'other', slug: 'other-app' },
            { appUuid: 'deployed-uuid', slug: 'sales-app' },
        ]);
        expect(await resolve(slugManifest, fetchFn)).toEqual({
            status: 'linked',
            appUuid: 'deployed-uuid',
        });
        expect(String((fetchFn as unknown as Mock).mock.calls[0][0])).toBe(
            'https://lightdash.example.com/api/v1/ee/projects/proj-uuid-1/apps',
        );
    });

    it('prefers the slug over a stale manifest appUuid', async () => {
        expect(
            await resolve(
                { ...slugManifest, appUuid: 'app-uuid-1' },
                listing([{ appUuid: 'app-uuid-1', slug: 'unrelated' }]),
            ),
        ).toEqual({ status: 'not_found' });
    });

    it('falls back to the manifest appUuid only when the project lists it', async () => {
        expect(
            await resolve(
                previewBundle.manifest,
                listing([{ appUuid: 'app-uuid-1', slug: 'x' }]),
            ),
        ).toEqual({ status: 'linked', appUuid: 'app-uuid-1' });
        expect(
            await resolve(
                previewBundle.manifest,
                listing([{ appUuid: 'elsewhere', slug: 'x' }]),
            ),
        ).toEqual({ status: 'not_found' });
    });

    it('reports a failed lookup separately from a missing app', async () => {
        expect(await resolve(slugManifest, listing([], 403))).toEqual({
            status: 'lookup_failed',
            reason: 'the server answered 403',
        });
        expect(await resolve(slugManifest, listing('nope'))).toEqual({
            status: 'lookup_failed',
            reason: 'the server sent an unexpected response',
        });
        expect(
            await resolve(
                slugManifest,
                vi.fn().mockRejectedValue(new Error('offline')) as never,
            ),
        ).toEqual({ status: 'lookup_failed', reason: 'offline' });
        expect(await resolve(slugManifest, listing([]))).toEqual({
            status: 'not_found',
        });
    });

    it('only suggests uploading when the lookup worked and found nothing', () => {
        expect(previewAppStateMessage({ status: 'not_found' })).toMatch(
            /Upload the app/,
        );
        const failed = previewAppStateMessage({
            status: 'lookup_failed',
            reason: 'the server answered 403',
        });
        expect(failed).toMatch(
            /could not be looked up \(the server answered 403\)/,
        );
        expect(failed).not.toMatch(/Upload/);
    });

    it('warns that shared saved state changes may affect other viewers', () => {
        expect(previewAppStateMessage({ status: 'linked', appUuid: 'a' })).toBe(
            'This preview is linked to the deployed app. Changes to shared saved state may affect other viewers.',
        );
    });
});

describe('fetchBrowserImageOrigins', () => {
    it('returns opted-in no-auth origins linked by manifest slug', async () => {
        const connection = {
            slug: 'public-tiles',
            type: 'none',
            origin: 'https://tiles.example.com',
            allowBrowserImages: true,
        };
        const origins = await fetchBrowserImageOrigins({
            manifest: {
                ...previewBundle.manifest,
                externalConnections: [
                    { alias: 'tiles', connectionSlug: 'public-tiles' },
                ],
            },
            projectUuid: 'proj-uuid-1',
            serverUrl: 'https://lightdash.example.com',
            authorization: 'ApiKey token',
            fetchFn: vi.fn().mockResolvedValue({
                ok: true,
                json: async () => ({ results: [connection] }),
            }) as unknown as typeof fetch,
        });
        expect(origins).toEqual(['https://tiles.example.com']);
    });

    it('fails closed for malformed response shapes', async () => {
        const origins = await fetchBrowserImageOrigins({
            manifest: {
                ...previewBundle.manifest,
                externalConnections: [
                    { alias: 'tiles', connectionSlug: 'public-tiles' },
                ],
            },
            projectUuid: 'proj-uuid-1',
            serverUrl: 'https://lightdash.example.com',
            authorization: 'ApiKey token',
            fetchFn: vi.fn().mockResolvedValue({
                ok: true,
                json: async () => ({ results: 'not-an-array' }),
            }) as unknown as typeof fetch,
        });

        expect(origins).toEqual([]);
    });

    it('ignores malformed connections and unsafe origins', async () => {
        const origins = await fetchBrowserImageOrigins({
            manifest: {
                ...previewBundle.manifest,
                externalConnections: [
                    { alias: 'tiles', connectionSlug: 'public-tiles' },
                ],
            },
            projectUuid: 'proj-uuid-1',
            serverUrl: 'https://lightdash.example.com',
            authorization: 'ApiKey token',
            fetchFn: vi.fn().mockResolvedValue({
                ok: true,
                json: async () => ({
                    results: [
                        null,
                        {
                            slug: 'public-tiles',
                            type: 'none',
                            origin: 'not-a-url',
                            allowBrowserImages: true,
                        },
                        {
                            slug: 'public-tiles',
                            type: 'none',
                            origin: 'https://tiles.example.com/path',
                            allowBrowserImages: true,
                        },
                        {
                            slug: 'public-tiles',
                            type: 'none',
                            origin: 'https://tiles.example.com',
                            allowBrowserImages: true,
                        },
                    ],
                }),
            }) as unknown as typeof fetch,
        });

        expect(origins).toEqual(['https://tiles.example.com']);
    });
});

describe('assertScaffoldingSupportsPreviewProxy', () => {
    it('passes when vite.config.js reads the proxy target', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        await fs.writeFile(
            path.join(dir, 'vite.config.js'),
            'const t = env.LIGHTDASH_PREVIEW_PROXY_TARGET;',
        );
        await expect(
            assertScaffoldingSupportsPreviewProxy(dir),
        ).resolves.toBeUndefined();
    });

    it('rejects pre-proxy scaffolding with a re-download instruction', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        await fs.writeFile(
            path.join(dir, 'vite.config.js'),
            'const k = env.LIGHTDASH_PREVIEW_API_KEY;',
        );
        await expect(
            assertScaffoldingSupportsPreviewProxy(dir),
        ).rejects.toThrow(/Re-download the app/);
    });
});

describe('resolvePreviewTarget', () => {
    it('defaults appDir to cwd and project to the current CLI project', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        await writeBundleToDir(dir, previewBundle);
        const target = await resolvePreviewTarget({
            cwd: dir,
            currentProjectUuid: 'current-proj',
        });
        expect(target.appDir).toBe(dir);
        expect(target.projectUuid).toBe('current-proj');
    });

    it('resolves a relative path arg and prefers --project over the current project', async () => {
        const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        const appDir = path.join(parent, 'apps', 'my-app');
        await writeBundleToDir(appDir, previewBundle);
        const target = await resolvePreviewTarget({
            pathArg: 'apps/my-app',
            projectFlag: 'other-proj',
            currentProjectUuid: 'current-proj',
            cwd: parent,
        });
        expect(target.appDir).toBe(appDir);
        expect(target.projectUuid).toBe('other-proj');
    });

    it('requires --project when the CLI has no current project', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        await writeBundleToDir(dir, previewBundle);
        await expect(resolvePreviewTarget({ cwd: dir })).rejects.toThrow(
            /Pass '--project <uuid or slug>'/,
        );
    });

    it('errors clearly when the folder has no manifest', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        await expect(resolvePreviewTarget({ cwd: dir })).rejects.toThrow(
            /No lightdash-app\.yml found in/,
        );
    });
});

describe('assertNodeModulesPresent', () => {
    it('passes when node_modules exists', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        await fs.mkdir(path.join(dir, 'node_modules'));
        await expect(assertNodeModulesPresent(dir)).resolves.toBeUndefined();
    });

    it('errors telling the user to npm install, without installing', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        await expect(assertNodeModulesPresent(dir)).rejects.toThrow(
            /Run 'npm install' in .*, or rerun with --assume-yes/,
        );
    });
});

describe('resolvePreviewPort', () => {
    it('returns undefined when no port is given', () => {
        expect(resolvePreviewPort(undefined)).toBeUndefined();
    });

    it('parses a valid port', () => {
        expect(resolvePreviewPort('4000')).toBe(4000);
    });

    it.each(['0', '-1', '65536', 'abc', '1.5'])(
        'rejects invalid port %s',
        (raw) => {
            expect(() => resolvePreviewPort(raw)).toThrow(
                /--port must be an integer/,
            );
        },
    );
});

describe('ensureNodeModules', () => {
    const promptMock = inquirer.prompt as unknown as Mock;
    let dir: string;

    beforeEach(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        vi.mocked(execa).mockReset();
        promptMock.mockReset();
        vi.spyOn(GlobalState, 'log').mockImplementation(() => {});
        vi.spyOn(GlobalState, 'isNonInteractive').mockReturnValue(false);
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(dir, { recursive: true, force: true });
    });

    it('does nothing when node_modules exists', async () => {
        await fs.mkdir(path.join(dir, 'node_modules'));
        await ensureNodeModules({ appDir: dir, assumeYes: false });
        expect(execa).not.toHaveBeenCalled();
        expect(promptMock).not.toHaveBeenCalled();
    });

    it('fails fast without installing when not interactive', async () => {
        vi.spyOn(GlobalState, 'isNonInteractive').mockReturnValue(true);
        await expect(
            ensureNodeModules({ appDir: dir, assumeYes: false }),
        ).rejects.toThrow(/Run 'npm install'/);
        expect(execa).not.toHaveBeenCalled();
        expect(promptMock).not.toHaveBeenCalled();
    });

    it('installs without prompting with --assume-yes', async () => {
        await ensureNodeModules({ appDir: dir, assumeYes: true });
        expect(promptMock).not.toHaveBeenCalled();
        expect(execa).toHaveBeenCalledWith(
            'npm',
            [
                'install',
                '--include=dev',
                '--ignore-scripts',
                '--no-package-lock',
            ],
            expect.objectContaining({ cwd: dir }),
        );
    });

    it('cancels without installing when the warning prompt is declined', async () => {
        const stdinTty = process.stdin.isTTY;
        const stdoutTty = process.stdout.isTTY;
        process.stdin.isTTY = true;
        process.stdout.isTTY = true;
        promptMock.mockResolvedValueOnce({ confirmed: false });
        try {
            await expect(
                ensureNodeModules({ appDir: dir, assumeYes: false }),
            ).rejects.toThrow('Preview cancelled.');
        } finally {
            process.stdin.isTTY = stdinTty;
            process.stdout.isTTY = stdoutTty;
        }
        expect(promptMock).toHaveBeenCalledTimes(1);
        expect(execa).not.toHaveBeenCalled();
    });
});

describe('projectNotFoundMessage', () => {
    it('names the project, the server, and both remedies', () => {
        const msg = projectNotFoundMessage({
            projectUuid: 'proj-uuid-1',
            serverUrl: 'https://cloud.example.com',
        });
        expect(msg).toContain('proj-uuid-1');
        expect(msg).toContain('https://cloud.example.com');
        expect(msg).toMatch(/lightdash login/);
        expect(msg).toMatch(/--project/);
    });
});

describe('preflightPreviewRequest', () => {
    it('reports network failures separately from rejected credentials', async () => {
        const fetchFn = vi
            .fn()
            .mockRejectedValue(new Error('connection refused')) as typeof fetch;

        await expect(
            preflightPreviewRequest({
                apiPath: '/api/v1/user',
                serverUrl: 'http://localhost:8080',
                authorization: 'ApiKey test',
                fetchFn,
            }),
        ).rejects.toThrow(
            'Could not connect to http://localhost:8080 while starting preview: connection refused',
        );
    });

    it('returns false for an HTTP rejection', async () => {
        const fetchFn = vi
            .fn()
            .mockResolvedValue({ ok: false }) as unknown as typeof fetch;

        await expect(
            preflightPreviewRequest({
                apiPath: '/api/v1/user',
                serverUrl: 'http://localhost:8080',
                authorization: 'ApiKey test',
                fetchFn,
            }),
        ).resolves.toBe(false);
    });
});

describe('removeLegacyPreviewCredential', () => {
    it('removes only the obsolete credential and preserves other settings', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        const envPath = path.join(dir, '.env.local');
        await fs.writeFile(
            envPath,
            [
                'VITE_CUSTOM_SETTING=keep-me',
                'LIGHTDASH_PREVIEW_API_KEY=ldpat_remove_me',
                '# LIGHTDASH_PREVIEW_API_KEY=commented-out',
                'ANOTHER_SETTING=also-keep-me',
                '',
            ].join('\n'),
        );

        await expect(removeLegacyPreviewCredential(dir)).resolves.toBe(true);
        await expect(fs.readFile(envPath, 'utf-8')).resolves.toBe(
            [
                'VITE_CUSTOM_SETTING=keep-me',
                '# LIGHTDASH_PREVIEW_API_KEY=commented-out',
                'ANOTHER_SETTING=also-keep-me',
                '',
            ].join('\n'),
        );
    });

    it('deletes an env file that contains only the obsolete credential', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        const envPath = path.join(dir, '.env.local');
        await fs.writeFile(
            envPath,
            'export LIGHTDASH_PREVIEW_API_KEY=ldpat_remove_me\n',
        );

        await expect(removeLegacyPreviewCredential(dir)).resolves.toBe(true);
        await expect(fs.stat(envPath)).rejects.toMatchObject({
            code: 'ENOENT',
        });
    });

    it('does nothing when there is no legacy credential', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ld-prev-'));
        await expect(removeLegacyPreviewCredential(dir)).resolves.toBe(false);
    });
});

it('refuses the exported installer under an agent selection before a spawn', async () => {
    vi.mocked(execa).mockClear();
    await expect(
        runWithAgentConnectionSelection('missing', () =>
            ensureNodeModules({ appDir: '/missing', assumeYes: true }),
        ),
    ).rejects.toThrow('not available with an agent connection');
    expect(execa).not.toHaveBeenCalled();
});
