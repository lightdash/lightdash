import { AuthorizationError, getErrorMessage } from '@lightdash/common';
import fetch from 'node-fetch';
import { URL } from 'url';
import { LightdashAnalytics } from '../analytics/analytics';
import {
    configFilePath,
    getConfig,
    setContext,
    setDefaultUser,
} from '../config';
import { refuseAgentConnection } from '../credentials';
import GlobalState from '../globalState';
import { PersonalLoginStore } from '../personalLogin/store';
import * as styles from '../styles';
import { checkLightdashVersion } from './dbt/apiClient';
import { loginWithOauth } from './oauthLogin';
import { setFirstProject, setProjectCommand } from './setProject';
import { buildRequestHeaders } from './utils';

type LoginOptions = {
    /** Associated with a Personal Access Token or Service Account Token */
    token?: string;
    /** Project UUID to select after login */
    project?: string;
    /** Port for the local OAuth callback server */
    oauthPort?: number;
    interactive?: boolean;
    verbose: boolean;
};

/**
 * Normalizes a URL input to make it more user-friendly:
 * - Single words (e.g., "app") become subdomains of lightdash.cloud (e.g., "https://app.lightdash.cloud")
 * - Missing protocol defaults to https://
 * - Any path is stripped (e.g., "https://app.lightdash.cloud/projects/123" -> "https://app.lightdash.cloud")
 * - Preserves explicitly provided protocols (http:// or https://)
 *
 * @param input - The URL input from the user
 * @returns Normalized URL with protocol and host only
 *
 * @example
 * normalizeUrl("app") // "https://app.lightdash.cloud"
 * normalizeUrl("app.lightdash.cloud") // "https://app.lightdash.cloud"
 * normalizeUrl("https://app.lightdash.cloud/projects/123") // "https://app.lightdash.cloud"
 * normalizeUrl("http://localhost:3000") // "http://localhost:3000"
 * normalizeUrl("custom.domain.com") // "https://custom.domain.com"
 */
const normalizeUrl = (input: string): string => {
    let url = input.trim();

    // If it's a single word (no dots, slashes, or colons), assume it's a lightdash.cloud subdomain
    if (!url.includes('/') && !url.includes('.') && !url.includes(':')) {
        url = `${url}.lightdash.cloud`;
    }

    // If no protocol is specified, add https://
    if (!url.match(/^https?:\/\//)) {
        url = `https://${url}`;
    }

    // Parse the URL to extract protocol, hostname, and port (strips path)
    const parsedUrl = new URL(url);

    // Return only protocol + host (host includes hostname and port)
    return `${parsedUrl.protocol}//${parsedUrl.host}`;
};

/**
 * `LIGHTDASH_API_KEY` takes precedence over the token saved by `lightdash login`,
 * so a login that saves a different token has no effect until the variable is
 * unset. We warn rather than refuse, because `lightdash login --token
 * $LIGHTDASH_API_KEY` is a documented CI pattern — there both tokens are the
 * same and nothing is shadowed.
 */
export const isApiKeyEnvVarShadowing = (
    token: string | undefined,
    env: NodeJS.ProcessEnv = process.env,
): boolean => {
    refuseAgentConnection(true);
    return !!env.LIGHTDASH_API_KEY && env.LIGHTDASH_API_KEY !== token;
};

const apiKeyEnvVarWarning = (when: 'before-login' | 'after-login') =>
    styles.warning(
        when === 'before-login'
            ? `\n⚠️  LIGHTDASH_API_KEY is set and takes precedence over the token saved by \`lightdash login\` (${configFilePath}).\n   Every command will keep using LIGHTDASH_API_KEY until you unset it:\n\n     ${styles.bold(
                  'unset LIGHTDASH_API_KEY',
              )}\n`
            : `  ⚠️  LIGHTDASH_API_KEY is still set and takes precedence — run ${styles.bold(
                  'unset LIGHTDASH_API_KEY',
              )} for this login to take effect.\n`,
    );

const loginWithToken = async (url: string, token: string) => {
    refuseAgentConnection(true);
    const userInfoUrl = new URL(`/api/v1/user`, url).href;
    const response = await fetch(userInfoUrl, {
        method: 'GET',
        headers: buildRequestHeaders(token),
    });

    if (response.status !== 200) {
        throw new AuthorizationError(
            `Cannot sign in with token:\n${JSON.stringify(
                await response.json(),
            )}`,
        );
    }
    const userBody = await response.json();

    const { userUuid, organizationUuid } = userBody.results || userBody;
    return {
        userUuid,
        organizationUuid,
        token,
    };
};

export const login = async (
    urlInput: string | undefined,
    options: LoginOptions,
) => {
    refuseAgentConnection(true);
    GlobalState.setVerbose(options.verbose);
    await checkLightdashVersion();

    // If no URL provided, try to use the saved URL from config
    let resolvedUrlInput = urlInput;
    if (!resolvedUrlInput) {
        const config = await getConfig();
        if (config.context?.serverUrl) {
            resolvedUrlInput = config.context.serverUrl;
            console.error(
                `${styles.secondary(`Using saved URL: ${resolvedUrlInput}`)}`,
            );
        } else {
            throw new AuthorizationError(
                `No URL provided and no saved URL found. Please provide a URL:\n\n  ${styles.bold(
                    '⚡️ lightdash login <url>',
                )}\n\nExamples:\n  ${styles.bold(
                    '⚡️ lightdash login app',
                )} ${styles.secondary(
                    '(for https://app.lightdash.cloud)',
                )}\n  ${styles.bold(
                    '⚡️ lightdash login https://custom.domain.com',
                )}`,
            );
        }
    }

    // Normalize the URL input to handle various formats
    const url = normalizeUrl(resolvedUrlInput);

    if (urlInput) {
        GlobalState.debug(`> Original URL input: ${urlInput}`);
    }
    GlobalState.debug(`> Normalized URL: ${url}`);

    const loginMethod = options.token ? 'token' : 'oauth';

    await LightdashAnalytics.track({
        event: 'login.started',
        properties: {
            url,
            method: loginMethod,
        },
    });

    if (url.includes('lightdash.com')) {
        const cloudServer = url.replace('lightdash.com', 'lightdash.cloud');
        console.error(
            `\n${styles.title('Warning')}: Login URL ${styles.secondary(
                url,
            )} does not match a valid cloud server, perhaps you meant ${styles.secondary(
                cloudServer,
            )} ?\n`,
        );
    }

    if (isApiKeyEnvVarShadowing(options.token)) {
        console.error(apiKeyEnvVarWarning('before-login'));
    }

    const loginResult = options.token
        ? await loginWithToken(url, options.token)
        : await loginWithOauth(url, options.oauthPort);

    const { userUuid, organizationUuid } = loginResult;
    const token = 'token' in loginResult ? loginResult.token : undefined;
    if (token !== undefined) await new PersonalLoginStore().remove(url);

    GlobalState.debug(`> Logged in with userUuid: ${userUuid}`);

    await LightdashAnalytics.track({
        event: 'login.completed',
        properties: {
            userId: userUuid,
            organizationId: organizationUuid,
            url,
            method: loginMethod,
        },
    });
    await setContext({
        serverUrl: url,
        ...(token === undefined ? {} : { apiKey: token }),
    });
    await LightdashAnalytics.identify({ organizationId: organizationUuid });

    GlobalState.debug(`> Saved config on: ${configFilePath}`);

    await setDefaultUser(userUuid, organizationUuid);

    console.error(`\n  ✅️ Login successful\n`);

    if (isApiKeyEnvVarShadowing(token)) {
        console.error(apiKeyEnvVarWarning('after-login'));
    }

    try {
        if (options.project) {
            await setProjectCommand(undefined, options.project);
        } else if (GlobalState.isNonInteractive()) {
            await setFirstProject();
        } else {
            const result = await setProjectCommand();

            if (result === 'empty') {
                console.error(
                    'Now you can add your first project to lightdash by doing: ',
                );
                console.error(
                    `\n  ${styles.bold(`⚡️ lightdash deploy --create`)}\n`,
                );
            } else if (result === 'skipped') {
                console.error(
                    `\n  No project selected — use ${styles.bold(
                        'lightdash config set-project',
                    )} or ${styles.bold(
                        '--project <uuid>',
                    )} when running commands.\n`,
                );
            }
        }
    } catch (e) {
        GlobalState.debug(`> Failed to select project: ${getErrorMessage(e)}`);
        console.error('Unable to select projects, try with: ');
        console.error(
            `\n  ${styles.bold(`⚡️ lightdash config set-project`)}\n`,
        );
    }
};
