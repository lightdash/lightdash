import {
    AuthorizationError,
    ParameterError,
    type DataAppManifest,
} from '@lightdash/common';
import { randomBytes } from 'crypto';
import execa from 'execa';
import { promises as fs } from 'fs';
import inquirer from 'inquirer';
import * as path from 'path';
import { getConfig } from '../../config';
import {
    humanCredential,
    refuseAgentConnection,
    resolveCredential,
} from '../../credentials';
import GlobalState from '../../globalState';
import * as styles from '../../styles';
import { checkLightdashVersion } from '../dbt/apiClient';
import { resolveProjectFlag } from '../resolveProjectFlag';
import { getCredentialAuthHeader } from '../utils';
import { readManifestFromDir } from './appCodeFiles';
import { startPreviewProxy, type CompiledQueryLogEntry } from './previewProxy';

/**
 * Environment passed to the `npm run dev` child process. Only the small set of
 * host variables needed to launch a portable child process is inherited. In
 * particular, no Lightdash credential or unrelated parent-process secret is
 * copied into vite. The nonce is exposed to browser code as a run-scoped,
 * project- and route-limited capability; it is not a Lightdash credential.
 */
export const buildPreviewChildEnv = (args: {
    serverUrl: string;
    projectUuid: string;
    proxyPort: number;
    proxyNonce: string;
    appUuid?: string;
    browserImageOrigins?: string[];
    parentEnv?: NodeJS.ProcessEnv;
}): Record<string, string> => {
    refuseAgentConnection();
    const parentEnv = args.parentEnv ?? process.env;
    const passthroughKeys = [
        'APPDATA',
        'CI',
        'COLORTERM',
        'COMSPEC',
        'ComSpec',
        'FORCE_COLOR',
        'HOME',
        'LANG',
        'LC_ALL',
        'LOCALAPPDATA',
        'NODE_OPTIONS',
        'NODE_PATH',
        'NO_COLOR',
        'PATH',
        'PATHEXT',
        'PNPM_HOME',
        'SHELL',
        'SYSTEMROOT',
        'SystemRoot',
        'TEMP',
        'TERM',
        'TMP',
        'TMPDIR',
        'USERPROFILE',
        'WINDIR',
    ] as const;
    const childEnv: Record<string, string> = {};
    for (const key of passthroughKeys) {
        const value = parentEnv[key];
        if (value !== undefined) childEnv[key] = value;
    }

    return {
        ...childEnv,
        VITE_LIGHTDASH_URL: args.serverUrl.replace(/\/+$/, ''),
        VITE_LIGHTDASH_API_KEY: args.proxyNonce,
        VITE_LIGHTDASH_PROJECT_UUID: args.projectUuid,
        // Always set: an empty value overrides one left in .env.local, so an
        // unlinked preview stays in memory instead of calling a blocked route.
        VITE_LIGHTDASH_APP_UUID: args.appUuid ?? '',
        LIGHTDASH_PREVIEW_PROXY_TARGET: `http://127.0.0.1:${args.proxyPort}`,
        LIGHTDASH_PREVIEW_PROXY_NONCE: args.proxyNonce,
        LIGHTDASH_PREVIEW_BROWSER_IMAGE_ORIGINS: JSON.stringify(
            args.browserImageOrigins ?? [],
        ),
    };
};

export const fetchBrowserImageOrigins = async (args: {
    manifest: DataAppManifest;
    projectUuid: string;
    serverUrl: string;
    authorization: string;
    proxyAuthorization?: string;
    fetchFn?: typeof fetch;
}): Promise<string[]> => {
    refuseAgentConnection();
    const linkedSlugs = new Set(
        (args.manifest.externalConnections ?? []).map(
            ({ connectionSlug }) => connectionSlug,
        ),
    );
    if (linkedSlugs.size === 0) return [];

    const response = await (args.fetchFn ?? fetch)(
        new URL(
            `/api/v1/ee/projects/${args.projectUuid}/external-connections`,
            args.serverUrl,
        ),
        {
            headers: {
                Authorization: args.authorization,
                ...(args.proxyAuthorization
                    ? { 'Proxy-Authorization': args.proxyAuthorization }
                    : {}),
            },
        },
    );
    if (!response.ok) {
        throw new Error(
            `Could not resolve browser image origins for local preview (${response.status}).`,
        );
    }
    const payload: unknown = await response.json();
    if (
        typeof payload !== 'object' ||
        payload === null ||
        !('results' in payload) ||
        !Array.isArray(payload.results)
    ) {
        return [];
    }

    return [
        ...new Set(
            payload.results.flatMap((connection) => {
                if (
                    typeof connection !== 'object' ||
                    connection === null ||
                    !('slug' in connection) ||
                    typeof connection.slug !== 'string' ||
                    !linkedSlugs.has(connection.slug) ||
                    !('allowBrowserImages' in connection) ||
                    connection.allowBrowserImages !== true ||
                    !('type' in connection) ||
                    connection.type !== 'none' ||
                    !('origin' in connection) ||
                    typeof connection.origin !== 'string'
                ) {
                    return [];
                }

                let originUrl: URL;
                try {
                    originUrl = new URL(connection.origin);
                } catch {
                    return [];
                }
                if (
                    originUrl.protocol !== 'https:' ||
                    originUrl.username ||
                    originUrl.password ||
                    (originUrl.pathname && originUrl.pathname !== '/') ||
                    originUrl.search ||
                    originUrl.hash ||
                    !originUrl.hostname
                ) {
                    return [];
                }
                return [originUrl.origin];
            }),
        ),
    ].sort();
};

export type PreviewAppLink =
    | { status: 'linked'; appUuid: string }
    | { status: 'not_found' }
    | { status: 'lookup_failed'; reason: string };

/**
 * The deployed app this folder is linked to in the target project, matched by
 * manifest slug (pre-slug bundles by appUuid). Saved app state needs an app to
 * belong to; without one the SDK keeps state in memory for the session.
 */
export const resolvePreviewAppLink = async (args: {
    manifest: DataAppManifest;
    projectUuid: string;
    serverUrl: string;
    authorization: string;
    proxyAuthorization?: string;
    fetchFn?: typeof fetch;
}): Promise<PreviewAppLink> => {
    refuseAgentConnection();
    const { slug, appUuid } = args.manifest;
    if (slug === undefined && appUuid === undefined) {
        return { status: 'not_found' };
    }

    let payload: unknown;
    try {
        const response = await (args.fetchFn ?? fetch)(
            new URL(
                `/api/v1/ee/projects/${args.projectUuid}/apps`,
                args.serverUrl,
            ),
            {
                headers: {
                    Authorization: args.authorization,
                    ...(args.proxyAuthorization
                        ? { 'Proxy-Authorization': args.proxyAuthorization }
                        : {}),
                },
            },
        );
        if (!response.ok) {
            return {
                status: 'lookup_failed',
                reason: `the server answered ${response.status}`,
            };
        }
        payload = await response.json();
    } catch (error) {
        return {
            status: 'lookup_failed',
            reason: error instanceof Error ? error.message : 'network error',
        };
    }
    if (
        typeof payload !== 'object' ||
        payload === null ||
        !('results' in payload) ||
        !Array.isArray(payload.results)
    ) {
        return {
            status: 'lookup_failed',
            reason: 'the server sent an unexpected response',
        };
    }

    const apps = payload.results.flatMap((app: unknown) =>
        typeof app === 'object' &&
        app !== null &&
        'appUuid' in app &&
        typeof app.appUuid === 'string'
            ? [
                  {
                      appUuid: app.appUuid,
                      slug:
                          'slug' in app && typeof app.slug === 'string'
                              ? app.slug
                              : undefined,
                  },
              ]
            : [],
    );
    const match =
        slug !== undefined
            ? apps.find((app) => app.slug === slug)
            : apps.find((app) => app.appUuid === appUuid);
    return match
        ? { status: 'linked', appUuid: match.appUuid }
        : { status: 'not_found' };
};

/** What preview tells the developer about saved app state before it starts. */
export const previewAppStateMessage = (link: PreviewAppLink): string => {
    switch (link.status) {
        case 'linked':
            // The backend decides per organization whether state is enabled.
            return `Saved app state is linked to the deployed app. Where saved app state is enabled, this preview reads and writes the app's real saved values, including values every viewer shares.`;
        case 'lookup_failed':
            return `Saved app state is kept in memory for this preview — the deployed app could not be looked up (${link.reason}).`;
        default:
            return `Saved app state is kept in memory for this preview — no deployed app in this project matches this folder. Upload the app to preview against its saved state.`;
    }
};

/**
 * Older downloads have a vite.config.js that proxies /api straight to the
 * instance and expects the credential in .env.local — incompatible with the
 * proxy-based flow (requests would go out uncredentialed and 401).
 */
export const assertScaffoldingSupportsPreviewProxy = async (
    appDir: string,
): Promise<void> => {
    const viteConfig = await fs
        .readFile(path.join(appDir, 'vite.config.js'), 'utf-8')
        .catch(() => '');
    if (!viteConfig.includes('LIGHTDASH_PREVIEW_PROXY_TARGET')) {
        throw new Error(
            `This app's scaffolding predates the secure preview proxy. Re-download the app ('lightdash download --apps ${path.basename(
                appDir,
            )}') to refresh vite.config.js, then run preview again.`,
        );
    }
};

export const resolvePreviewTarget = async (args: {
    pathArg?: string;
    projectFlag?: string;
    currentProjectUuid?: string;
    cwd: string;
}): Promise<{ appDir: string; projectUuid: string }> => {
    const appDir = args.pathArg
        ? path.resolve(args.cwd, args.pathArg)
        : args.cwd;

    try {
        await readManifestFromDir(appDir);
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            throw new Error(
                `No lightdash-app.yml found in ${appDir}. Run this from a downloaded app folder (apps/<slug>/), or pass it as an argument: lightdash apps preview <path>.`,
            );
        }
        throw err;
    }

    const projectUuid = args.projectFlag ?? args.currentProjectUuid;
    if (projectUuid === undefined) {
        throw new Error(
            `No project selected. Pass '--project <uuid or slug>' or run 'lightdash config set-project' first.`,
        );
    }

    return {
        appDir,
        projectUuid,
    };
};

const hasNodeModules = async (appDir: string): Promise<boolean> =>
    fs
        .stat(path.join(appDir, 'node_modules'))
        .then((s) => s.isDirectory())
        .catch(() => false);

export const assertNodeModulesPresent = async (
    appDir: string,
): Promise<void> => {
    if (!(await hasNodeModules(appDir))) {
        throw new Error(
            `Dependencies are not installed. Run 'npm install' in ${appDir} first, or rerun with --assume-yes to approve the install.`,
        );
    }
};

const readDirectPackages = async (appDir: string): Promise<string[]> => {
    let raw: string;
    try {
        raw = await fs.readFile(path.join(appDir, 'package.json'), 'utf-8');
    } catch {
        return [];
    }
    try {
        const parsed = JSON.parse(raw) as {
            dependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
        };
        return Object.entries({
            ...parsed.dependencies,
            ...parsed.devDependencies,
        })
            .map(([packageName, version]) => `${packageName}@${version}`)
            .sort();
    } catch {
        return [];
    }
};

/**
 * Preview needs the app's packages on disk. Mirrors the `apps create`
 * approval posture: a strong warning plus a two-step confirm (both
 * defaulting to No) before anything is downloaded to this machine.
 */
export const ensureNodeModules = async (args: {
    appDir: string;
    assumeYes: boolean;
}): Promise<void> => {
    refuseAgentConnection();
    if (await hasNodeModules(args.appDir)) return;

    const interactive =
        !GlobalState.isNonInteractive() &&
        process.stdin.isTTY === true &&
        process.stdout.isTTY === true;
    if (!args.assumeYes && !interactive) {
        await assertNodeModulesPresent(args.appDir);
        return;
    }

    GlobalState.log(
        styles.warning(
            [
                '⚠ Local package installation',
                'Previewing this app requires its npm packages, which are not installed yet. Continuing downloads third-party packages through npm into the app folder.',
                'Dependency lifecycle scripts are disabled, but npm will access the network and write files on this machine.',
                'Only continue if you trust the packages this app declares.',
            ].join('\n'),
        ),
    );
    if (!args.assumeYes) {
        const { confirmed } = await inquirer.prompt<{ confirmed: boolean }>([
            {
                type: 'confirm',
                name: 'confirmed',
                message: 'Continue and review the packages to be installed?',
                default: false,
            },
        ]);
        if (!confirmed) {
            throw new Error('Preview cancelled.');
        }
    }

    const directPackages = await readDirectPackages(args.appDir);
    GlobalState.log(
        [
            'Previewing this data app will install these direct npm packages:',
            ...directPackages.map((packageSpec) => `  - ${packageSpec}`),
            '\nDependency lifecycle scripts will be disabled.',
        ].join('\n'),
    );
    if (!args.assumeYes) {
        const { confirmed } = await inquirer.prompt<{ confirmed: boolean }>([
            {
                type: 'confirm',
                name: 'confirmed',
                message: 'Install these packages and start the preview?',
                default: false,
            },
        ]);
        if (!confirmed) {
            throw new Error('Preview cancelled.');
        }
    }

    await execa(
        'npm',
        ['install', '--include=dev', '--ignore-scripts', '--no-package-lock'],
        {
            cwd: args.appDir,
            env: {
                ...process.env,
                npm_config_ignore_scripts: 'true',
                npm_config_package_lock: 'false',
            },
            stdio: 'inherit',
        },
    );
};

/**
 * The login context can point at a different instance than the one the app
 * was downloaded from — the credential pre-flight passes there, but the
 * app's project doesn't exist, which would surface as a confusing 404
 * inside the running app.
 */
export const projectNotFoundMessage = (args: {
    projectUuid: string;
    serverUrl: string;
}): string =>
    `Project ${args.projectUuid} was not found on ${args.serverUrl} (or you don't have access). This app belongs to a different project or instance than the one you're logged into — run 'lightdash login <url>' for the server the app was downloaded from, or pass --project to preview against another project.`;

export const preflightPreviewRequest = async (args: {
    apiPath: string;
    serverUrl: string;
    authorization: string;
    proxyAuthorization?: string;
    fetchFn?: typeof fetch;
}): Promise<boolean> => {
    refuseAgentConnection();
    const fetchFn = args.fetchFn ?? fetch;
    try {
        const res = await fetchFn(new URL(args.apiPath, args.serverUrl), {
            headers: {
                Authorization: args.authorization,
                ...(args.proxyAuthorization
                    ? { 'Proxy-Authorization': args.proxyAuthorization }
                    : {}),
            },
        });
        return res.ok;
    } catch (error) {
        const reason =
            error instanceof Error ? error.message : 'Unknown network error';
        throw new Error(
            `Could not connect to ${args.serverUrl} while starting preview: ${reason}`,
        );
    }
};

const LEGACY_PREVIEW_CREDENTIAL =
    /^[ \t]*(?:export[ \t]+)?LIGHTDASH_PREVIEW_API_KEY[ \t]*=.*(?:\r?\n|$)/gm;

export const removeLegacyPreviewCredential = async (
    appDir: string,
): Promise<boolean> => {
    const legacyEnvPath = path.join(appDir, '.env.local');
    let legacyEnv: string;
    try {
        legacyEnv = await fs.readFile(legacyEnvPath, 'utf-8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
        throw error;
    }

    const sanitizedEnv = legacyEnv.replace(LEGACY_PREVIEW_CREDENTIAL, '');
    if (sanitizedEnv === legacyEnv) return false;

    if (sanitizedEnv.trim() === '') {
        await fs.unlink(legacyEnvPath);
    } else {
        await fs.writeFile(legacyEnvPath, sanitizedEnv, 'utf-8');
    }
    return true;
};

// Ctrl-C is the documented way to stop the dev server, so an interrupted child
// is a normal exit rather than a crash to report. The runner may either die
// from the signal or translate it into the conventional 128+signal exit code.
const isUserStoppedDevServer = (error: unknown): boolean => {
    if (!(error instanceof Error)) {
        return false;
    }
    const { signal, exitCode } = error as execa.ExecaError;
    return (
        signal === 'SIGINT' ||
        signal === 'SIGTERM' ||
        exitCode === 130 ||
        exitCode === 143
    );
};

type AppsPreviewOptions = {
    project?: string;
    url?: string;
    token?: string;
    port?: string;
    showSql: boolean;
    assumeYes: boolean;
    verbose: boolean;
};

export const formatCompiledQueryLog = (
    entry: CompiledQueryLogEntry,
): string => {
    const fields = [
        entry.dimensions.length > 0
            ? `dimensions: ${entry.dimensions.join(', ')}`
            : null,
        entry.metrics.length > 0
            ? `metrics: ${entry.metrics.join(', ')}`
            : null,
    ].filter((line): line is string => line !== null);
    const sql =
        entry.compiledSql !== null
            ? entry.compiledSql.trim()
            : 'Could not compile this query (see any errors above, or check your access to the explore).';
    return [
        styles.title(`\n— Query against explore '${entry.exploreName}'`),
        ...fields.map((line) => styles.secondary(`  ${line}`)),
        ...entry.compilationErrors.map((error) => styles.warning(`  ${error}`)),
        ...(entry.runtimeOnlyTransformations.length > 0
            ? [
                  styles.warning(
                      `  Note: this query also applies ${entry.runtimeOnlyTransformations.join(
                          ' and ',
                      )} at run time, which the SQL below does not include.`,
                  ),
              ]
            : []),
        sql,
    ].join('\n');
};

export const resolvePreviewPort = (
    raw: string | undefined,
): number | undefined => {
    if (raw === undefined) return undefined;
    const port = Number(raw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new ParameterError(
            `--port must be an integer between 1 and 65535, got "${raw}".`,
        );
    }
    return port;
};

export const appsPreviewHandler = async (
    pathArg: string | undefined,
    options: AppsPreviewOptions,
): Promise<void> => {
    refuseAgentConnection();
    GlobalState.setVerbose(options.verbose);
    const devServerPort = resolvePreviewPort(options.port);

    const config = await getConfig();
    const serverUrl = options.url ?? config.context?.serverUrl;
    if (!serverUrl) {
        throw new AuthorizationError(
            `Not logged in or missing server URL. Run 'lightdash login <url>' first, or set LIGHTDASH_URL and LIGHTDASH_API_KEY.`,
        );
    }
    const resolveAuthorization = async (): Promise<string> =>
        getCredentialAuthHeader(
            options.token
                ? humanCredential(options.token)
                : await resolveCredential({
                      ...config,
                      context: { ...config.context, serverUrl },
                  }),
        );
    const authorization = await resolveAuthorization();
    const proxyAuthorization = config.context?.proxyAuthorization;
    if (options.token) {
        GlobalState.log(
            styles.warning(
                `Passing --token on the command line exposes it in your shell history and process list. Prefer 'lightdash login' or the LIGHTDASH_API_KEY environment variable.`,
            ),
        );
    }

    const target = await resolvePreviewTarget({
        pathArg,
        projectFlag: options.project
            ? await resolveProjectFlag(options.project)
            : undefined,
        currentProjectUuid: config.context?.project,
        cwd: process.cwd(),
    });
    const manifest = await readManifestFromDir(target.appDir);
    await ensureNodeModules({
        appDir: target.appDir,
        assumeYes: options.assumeYes,
    });

    await assertScaffoldingSupportsPreviewProxy(target.appDir);

    // Pre-flight the credential before starting vite: an expired/revoked
    // token would otherwise surface as opaque query failures inside the app.
    // Flag-supplied credentials (--url/--token) bypass the stored config, so
    // hit the API directly with exactly what the proxy will forward.
    if (!options.url && !options.token) {
        await checkLightdashVersion();
    }
    const preflight = async (apiPath: string) =>
        preflightPreviewRequest({
            apiPath,
            serverUrl,
            authorization: await resolveAuthorization(),
            proxyAuthorization,
        });
    if (!(await preflight('/api/v1/user'))) {
        throw new AuthorizationError(
            `Your Lightdash credential was rejected by ${serverUrl}. Run 'lightdash login ${serverUrl}' to refresh it, or check the --url/--token values.`,
        );
    }
    if (!(await preflight(`/api/v1/projects/${target.projectUuid}`))) {
        throw new Error(
            projectNotFoundMessage({
                projectUuid: target.projectUuid,
                serverUrl,
            }),
        );
    }
    const browserImageOrigins = await fetchBrowserImageOrigins({
        manifest,
        projectUuid: target.projectUuid,
        serverUrl,
        authorization: await resolveAuthorization(),
        proxyAuthorization,
    });

    const appLink = await resolvePreviewAppLink({
        manifest,
        projectUuid: target.projectUuid,
        serverUrl,
        authorization: await resolveAuthorization(),
        proxyAuthorization,
    });
    const appUuid = appLink.status === 'linked' ? appLink.appUuid : undefined;

    // Previous versions persisted this credential in .env.local. Remove only
    // that obsolete entry, preserving any unrelated user-managed settings.
    if (await removeLegacyPreviewCredential(target.appDir)) {
        GlobalState.log(
            styles.warning(
                `Removed an obsolete preview credential from ${path.join(target.appDir, '.env.local')}.`,
            ),
        );
    }

    const proxyNonce = randomBytes(16).toString('hex');
    const proxy = await startPreviewProxy({
        upstreamUrl: serverUrl,
        authorization,
        resolveAuthorization,
        proxyAuthorization,
        projectUuid: target.projectUuid,
        appUuid,
        nonce: proxyNonce,
        onCompiledQuery: options.showSql
            ? (entry) => GlobalState.log(formatCompiledQueryLog(entry))
            : undefined,
    });

    GlobalState.log(
        `Auth proxy on 127.0.0.1:${proxy.port} (not the app URL) — your credential is not passed to the app; SDK traffic is restricted to project ${target.projectUuid}.`,
    );
    GlobalState.log(
        styles.warning(
            `Preview renders YOUR data with YOUR permissions and user attributes — viewers of the deployed app may see different data.`,
        ),
    );
    GlobalState.log(
        appLink.status === 'not_found'
            ? previewAppStateMessage(appLink)
            : styles.warning(previewAppStateMessage(appLink)),
    );
    GlobalState.log(
        devServerPort !== undefined
            ? `Starting dev server — open http://localhost:${devServerPort} when it's ready (Ctrl-C to stop)…`
            : `Starting dev server — open the "Local" URL it prints below (Ctrl-C to stop)…`,
    );

    try {
        await execa(
            'npm',
            [
                'run',
                'dev',
                ...(devServerPort !== undefined
                    ? ['--', '--port', String(devServerPort), '--strictPort']
                    : []),
            ],
            {
                cwd: target.appDir,
                stdio: 'inherit',
                extendEnv: false,
                env: buildPreviewChildEnv({
                    serverUrl,
                    projectUuid: target.projectUuid,
                    proxyPort: proxy.port,
                    proxyNonce,
                    appUuid,
                    browserImageOrigins,
                }),
            },
        );
    } catch (e) {
        if (!isUserStoppedDevServer(e)) {
            throw e;
        }
        GlobalState.log('Preview stopped.');
    } finally {
        await proxy.close();
    }
};
