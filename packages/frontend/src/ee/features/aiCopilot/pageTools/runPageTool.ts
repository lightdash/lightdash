import {
    ACT_ON_PAGE_TOOL_NAME,
    assertUnreachable,
    NAVIGATE_TO_TOOL_NAME,
    READ_PAGE_TOOL_NAME,
    toolActOnPageArgsSchema,
    toolNavigateToArgsSchema,
    type PageState,
    type PageToolBrowserResult,
    type PageToolName,
    type ToolActOnPageArgs,
} from '@lightdash/common';
import { isConsequentialLabel, performPageAction } from './pageActions';
import { buildPageSnapshot, pageElementName } from './pageSnapshot';

export type PageToolCall = { toolName: PageToolName; toolArgs: unknown };

export type PageRefs = ReadonlyMap<string, Element>;

/** What a page tool needs from the tab it runs in. */
export type PageToolEnvironment = {
    navigate: (path: string) => void;
    /** Asks the person; resolves true only when they agree. */
    confirm: (label: string) => Promise<boolean>;
    /** Resolves once the page has stopped changing. */
    settle: () => Promise<void>;
    getRefs: () => PageRefs;
    setRefs: (refs: PageRefs) => void;
};

const failure = (
    error: string,
    page: PageState | null,
): PageToolBrowserResult => ({ status: 'error', error, page });

const readPageState = (environment: PageToolEnvironment): PageState => {
    const snapshot = buildPageSnapshot(document.body);
    environment.setRefs(snapshot.refs);
    return {
        path: `${window.location.pathname}${window.location.search}`,
        title: document.title,
        outline: snapshot.text,
    };
};

const success = (environment: PageToolEnvironment): PageToolBrowserResult => ({
    status: 'success',
    error: null,
    page: readPageState(environment),
});

const isAppPath = (path: string): boolean =>
    path.startsWith('/') && !path.startsWith('//') && !path.includes('\\');

const leavesTheApp = (el: Element): boolean =>
    el instanceof HTMLAnchorElement &&
    el.href !== '' &&
    new URL(el.href, window.location.href).origin !== window.location.origin;

const needsConfirmation = (
    { action, value }: ToolActOnPageArgs,
    el: Element,
): boolean =>
    (action === 'click' || (action === 'press' && value === 'Enter')) &&
    isConsequentialLabel(pageElementName(el));

const flash = (el: Element): void => {
    if (typeof el.animate !== 'function') return;
    el.animate(
        [
            { outline: '2px solid #7262ff', outlineOffset: '2px' },
            { outline: '2px solid transparent', outlineOffset: '2px' },
        ],
        { duration: 900, easing: 'ease-out' },
    );
};

const navigateTo = async (
    toolArgs: unknown,
    environment: PageToolEnvironment,
): Promise<PageToolBrowserResult> => {
    const parsed = toolNavigateToArgsSchema.safeParse(toolArgs);
    if (!parsed.success || !isAppPath(parsed.data.path)) {
        return failure('path must be an app path starting with "/".', null);
    }
    environment.navigate(parsed.data.path);
    await environment.settle();
    return success(environment);
};

const actOnPage = async (
    toolArgs: unknown,
    environment: PageToolEnvironment,
): Promise<PageToolBrowserResult> => {
    const parsed = toolActOnPageArgsSchema.safeParse(toolArgs);
    if (!parsed.success) return failure('Invalid action.', null);
    const el = environment.getRefs().get(parsed.data.ref);
    if (el?.isConnected && leavesTheApp(el)) {
        return failure(
            'That link leaves the app. Give the user the link instead.',
            readPageState(environment),
        );
    }
    if (el?.isConnected && needsConfirmation(parsed.data, el)) {
        const agreed = await environment.confirm(pageElementName(el));
        if (!agreed) {
            return failure(
                'The user declined. Nothing was changed.',
                readPageState(environment),
            );
        }
    }
    if (el?.isConnected) flash(el);
    const outcome = performPageAction(parsed.data, environment.getRefs());
    if (!outcome.ok) return failure(outcome.error, readPageState(environment));
    await environment.settle();
    return success(environment);
};

/** Carries out one page tool call in this tab and says what the page looks like afterwards. */
export const runPageTool = async (
    { toolName, toolArgs }: PageToolCall,
    environment: PageToolEnvironment,
): Promise<PageToolBrowserResult> => {
    try {
        switch (toolName) {
            case READ_PAGE_TOOL_NAME:
                return success(environment);
            case NAVIGATE_TO_TOOL_NAME:
                return await navigateTo(toolArgs, environment);
            case ACT_ON_PAGE_TOOL_NAME:
                return await actOnPage(toolArgs, environment);
            default:
                return assertUnreachable(toolName, 'Unknown page tool');
        }
    } catch (error) {
        return failure(
            error instanceof Error ? error.message : 'The page failed.',
            null,
        );
    }
};
