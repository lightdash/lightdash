import {
    isSlackPrompt,
    navigateToToolDefinition,
    readPageToolDefinition,
    setDashboardFiltersToolDefinition,
    type AiWebAppPrompt,
    type PageState,
    type PageToolBrowserResult,
    type SlackPrompt,
} from '@lightdash/common';
import { tool } from 'ai';
import type { AiAgentExecutionConfig } from '../types/aiAgent';
import type { TakePageToolResultFn } from '../types/aiAgentDependencies';
import {
    toolFailure,
    type ExecuteStructuredToolResult,
    type ExecuteToolErrorResult,
} from '../utils/structuredToolResult';
import { toModelOutput } from '../utils/toModelOutput';

type Dependencies = {
    takePageToolResult: TakePageToolResultFn;
};

type PageToolOutput =
    | ExecuteStructuredToolResult<PageState>
    | ExecuteToolErrorResult;

// A page that is still loading settles within a few seconds.
const PAGE_TOOL_TIMEOUT_MS = 30 * 1000;

const NO_REPORT =
    'The page did not answer. The user may have closed or left the tab; tell them what you were about to do instead of retrying.';

/**
 * Only the Ask AI panel of the web app carries out page tool calls; Slack,
 * embeds, Battle panes and unattended runs have no tab to act in.
 */
export const canOfferPageTools = (
    prompt: AiWebAppPrompt | SlackPrompt,
    executionMode: AiAgentExecutionConfig['mode'],
): boolean =>
    !isSlackPrompt(prompt) &&
    prompt.threadCreatedFrom === 'web_app' &&
    prompt.threadEmbedSpaceUuid === null &&
    prompt.threadEmbedOwnerIdentifier === null &&
    prompt.externalUserId === null &&
    prompt.battleProfile === null &&
    executionMode === 'standard';

const renderPage = ({ path, title, outline }: PageState): string =>
    [
        `Page: ${path}`,
        `Title: ${title}`,
        ...(outline ? ['', outline] : []),
    ].join('\n');

export const toPageToolOutput = (
    report: PageToolBrowserResult | null,
): PageToolOutput => {
    if (report === null) return toolFailure(NO_REPORT);
    if (report.status === 'error' || report.page === null) {
        const error = report.error ?? 'The page could not do that.';
        return toolFailure(
            report.page ? `${error}\n\n${renderPage(report.page)}` : error,
        );
    }
    return {
        result: renderPage(report.page),
        metadata: { status: 'success' },
        structuredContent: report.page,
    };
};

const waitForPage =
    ({ takePageToolResult }: Dependencies) =>
    async (toolCallId: string): Promise<PageToolOutput> =>
        toPageToolOutput(
            await takePageToolResult(toolCallId, PAGE_TOOL_TIMEOUT_MS),
        );

export const getReadPage = (dependencies: Dependencies) =>
    tool({
        ...readPageToolDefinition.for('agent'),
        execute: async (_input, { toolCallId }) =>
            waitForPage(dependencies)(toolCallId),
        toModelOutput: ({ output }) => toModelOutput(output),
    });

export const getNavigateTo = (dependencies: Dependencies) =>
    tool({
        ...navigateToToolDefinition.for('agent'),
        execute: async (_input, { toolCallId }) =>
            waitForPage(dependencies)(toolCallId),
        toModelOutput: ({ output }) => toModelOutput(output),
    });

export const getSetDashboardFilters = (dependencies: Dependencies) =>
    tool({
        ...setDashboardFiltersToolDefinition.for('agent'),
        execute: async (_input, { toolCallId }) =>
            waitForPage(dependencies)(toolCallId),
        toModelOutput: ({ output }) => toModelOutput(output),
    });
