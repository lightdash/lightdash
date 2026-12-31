import {
    assertUnreachable,
    RequestMethod,
    type DeprecatedApiUsageClient,
    type DeprecatedApiUsageCredentialFix,
    type DeprecatedApiUsageEndpoint,
    type DeprecatedApiUsagePeriod,
} from '@lightdash/common';
import { type DeprecatedApiUsageFix } from './types';
import {
    formatDay,
    getClientLabel,
    getEndpointId,
    getRemovalStatus,
    getRequestMethodLabel,
} from './utils';

/** The docs index for agents: it links every API page as Markdown. */
const DOCS_INDEX_URL = 'https://docs.lightdash.com/llms.txt';

type FixContext = {
    /** Origin of this instance, e.g. https://analytics.example.com */
    apiHost: string;
    period: DeprecatedApiUsagePeriod;
    now: Date;
};

type PromptContext = FixContext & {
    endpoints: DeprecatedApiUsageEndpoint[];
    /** Client names that are safe to put in a prompt. */
    clients: string[];
};

const PROMPT_TOKEN_MAX_LENGTH = 40;

/**
 * Callers choose their user agent and client version, so a prompt takes only
 * the first word of one, without the characters an instruction would need.
 */
const toPromptToken = (value: string): string =>
    (value.trim().split(/\s+/)[0] ?? '')
        .replace(/[^A-Za-z0-9._/+-]/g, '')
        .slice(0, PROMPT_TOKEN_MAX_LENGTH);

const getPromptClientLabel = (client: DeprecatedApiUsageClient): string => {
    if (client.requestMethod === RequestMethod.UNKNOWN) {
        return toPromptToken(client.userAgent ?? '') || 'an unnamed client';
    }
    const label = getRequestMethodLabel(client.requestMethod);
    const version = toPromptToken(client.clientVersion ?? '');
    return version ? `${label} ${version}` : label;
};

const describeEndpoint = (
    endpoint: DeprecatedApiUsageEndpoint,
    now: Date,
): string => {
    const day = formatDay(endpoint.removeOn);
    const removal =
        getRemovalStatus(endpoint.removeOn, now) === 'overdue'
            ? `was due on ${day}, so it can stop working at any time`
            : `after ${day}`;
    const replacement =
        endpoint.replacementHint ??
        'none was given, so find the current equivalent in the API reference';
    return `- ${getEndpointId(endpoint)}. Removal: ${removal}. Replacement: ${replacement}`;
};

const getFacts = (
    { apiHost, period, now, endpoints, clients }: PromptContext,
    clientsLabel: string,
): string[] => [
    `API host: ${apiHost}`,
    `${clientsLabel} in the last ${period} days: ${clients.join(', ')}`,
    '',
    endpoints.length === 1 ? 'Deprecated endpoint:' : 'Deprecated endpoints:',
    ...endpoints.map((endpoint) => describeEndpoint(endpoint, now)),
];

/** For scripts and jobs that call the API directly. */
const buildScriptMigrationPrompt = (context: PromptContext): string =>
    [
        'Migrate the scripts in this repository off the deprecated API endpoints they still call.',
        '',
        ...getFacts(context, 'Clients seen calling'),
        '',
        'Do this:',
        '1. Search this repository for calls to each deprecated endpoint. Match the path with any value in place of the {placeholders}, and check scripts, CI/CD workflows, scheduled jobs and HTTP client wrappers.',
        `2. Change each call to its replacement. Read its page in the API reference first, which you can find through the docs index at ${DOCS_INDEX_URL}, because a replacement can take a different request and return a different response.`,
        '3. Run the tests, then list every file you changed and every call you could not migrate.',
    ].join('\n');

/** For an app that embeds content through the SDK. */
const buildSdkUpgradePrompt = (context: PromptContext): string =>
    [
        'Upgrade the Lightdash SDK in this app. The version it uses calls API endpoints that are deprecated and will be removed.',
        '',
        ...getFacts(context, 'SDK versions seen'),
        '',
        'Do this:',
        '1. Find where this app depends on `@lightdash/sdk` and which version it resolves to.',
        '2. Upgrade it to the latest version and read the release notes between the two versions for breaking changes.',
        '3. Fix any props or imports that changed, then build the app and run its tests.',
        '4. Tell me which version it is on now and what you changed.',
    ].join('\n');

const buildFix = (
    fix: DeprecatedApiUsageCredentialFix,
    context: FixContext,
): DeprecatedApiUsageFix => {
    const { kind } = fix;
    const base = {
        clients: [...new Set(fix.clients.map(getClientLabel))],
        callCount: fix.callCount,
    };
    const promptContext = {
        ...context,
        clients: [...new Set(fix.clients.map(getPromptClientLabel))],
        endpoints: fix.endpoints,
    };
    switch (kind) {
        case 'cli':
        case 'builtIn':
            return { kind, ...base };
        case 'sdk':
            return {
                kind,
                ...base,
                prompt: buildSdkUpgradePrompt(promptContext),
            };
        case 'script':
            return {
                kind,
                ...base,
                prompt: buildScriptMigrationPrompt(promptContext),
            };
        default:
            return assertUnreachable(kind, 'Unknown fix kind');
    }
};

/** What to do about each kind of client a credential's calls came from. */
export const buildFixes = (
    fixes: DeprecatedApiUsageCredentialFix[],
    context: FixContext,
): DeprecatedApiUsageFix[] => fixes.map((fix) => buildFix(fix, context));
