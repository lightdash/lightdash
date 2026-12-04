import {
    assertUnreachable,
    toolNavigateToArgsSchema,
    type PageState,
    type PageToolBrowserResult,
    type PageToolName,
} from '@lightdash/common';
import { getPageTitle } from '../../../../components/common/documentTitleStore';
import { buildPageOutline } from './pageSnapshot';

export type PageToolCall = { toolName: PageToolName; toolArgs: unknown };

/** What a page tool needs from the tab it runs in. */
export type PageToolEnvironment = {
    navigate: (path: string) => void;
    /** Resolves once the page has stopped changing. */
    settle: () => Promise<void>;
};

const failure = (error: string): PageToolBrowserResult => ({
    status: 'error',
    error,
    page: null,
});

const currentPath = (): string =>
    `${window.location.pathname}${window.location.search}`;

const pageState = (outline: string | null): PageState => ({
    path: currentPath(),
    title: getPageTitle(),
    outline,
});

const success = (outline: string | null): PageToolBrowserResult => ({
    status: 'success',
    error: null,
    page: pageState(outline),
});

const isAppPath = (path: string): boolean =>
    path.startsWith('/') && !path.startsWith('//') && !path.includes('\\');

const LEAVE_TIMEOUT_MS = 3000;
const LEAVE_POLL_MS = 50;

// The router changes the address only once the next page's code has loaded.
const waitToLeave = (from: string): Promise<void> =>
    new Promise((resolve) => {
        const startedAt = Date.now();
        const check = () => {
            if (
                currentPath() !== from ||
                Date.now() - startedAt >= LEAVE_TIMEOUT_MS
            ) {
                resolve();
                return;
            }
            window.setTimeout(check, LEAVE_POLL_MS);
        };
        check();
    });

const navigateTo = async (
    toolArgs: unknown,
    environment: PageToolEnvironment,
): Promise<PageToolBrowserResult> => {
    const parsed = toolNavigateToArgsSchema.safeParse(toolArgs);
    if (!parsed.success || !isAppPath(parsed.data.path)) {
        return failure('path must be an app path starting with "/".');
    }
    const from = currentPath();
    environment.navigate(parsed.data.path);
    if (parsed.data.path !== from) await waitToLeave(from);
    await environment.settle();
    return success(null);
};

/** Carries out one page tool call in this tab. */
export const runPageTool = async (
    { toolName, toolArgs }: PageToolCall,
    environment: PageToolEnvironment,
): Promise<PageToolBrowserResult> => {
    try {
        switch (toolName) {
            case 'readPage':
                return success(buildPageOutline(document.body));
            case 'navigateTo':
                return await navigateTo(toolArgs, environment);
            default:
                return assertUnreachable(toolName, 'Unknown page tool');
        }
    } catch (error) {
        return failure(
            error instanceof Error ? error.message : 'The page failed.',
        );
    }
};
