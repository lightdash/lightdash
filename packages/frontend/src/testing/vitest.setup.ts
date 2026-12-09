import '@testing-library/jest-dom/vitest';
import { notifyManager } from '@tanstack/react-query';
import nock from 'nock';
import nodeFetch from 'node-fetch';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import mockDocumentFonts from './__mocks__/implementations/documentFonts.mock';
import mockElementsFromPoint from './__mocks__/implementations/elementsFromPoint.mock';
import mockMatchMedia from './__mocks__/implementations/matchMedia.mock';
import mockResizeObserver from './__mocks__/implementations/resizeObserver.mock';
import mockScrollIntoView from './__mocks__/implementations/scrollIntoView.mock';
import ReactMarkdownPreview from './__mocks__/modules/ReactMarkdwnPreview.mock';

// Keep the http-module-backed fetch consistent across tests and Node versions.
vi.stubGlobal('fetch', nodeFetch);

vi.mock('@uiw/react-markdown-preview', () => ({
    default: ReactMarkdownPreview,
}));
vi.mock('@uiw/react-markdown-preview/nohighlight', () => ({
    default: ReactMarkdownPreview,
}));
// Parameter inputs read the project timezone through a query; most tests render them without a QueryClient.
vi.mock('../features/parameters/hooks/useProjectQueryTimezone', () => ({
    useProjectQueryTimezone: (): undefined => undefined,
}));

beforeAll(() => {
    vi.spyOn(console, 'error').mockImplementation((message) => {
        // Stop render loops before their repeated warnings exhaust the worker heap.
        if (String(message).startsWith('Maximum update depth exceeded')) {
            throw new Error(String(message));
        }
    });

    mockMatchMedia();
    mockResizeObserver();
    mockScrollIntoView();
    mockElementsFromPoint();
    mockDocumentFonts();
});

// Disable all network requests by default
nock.disableNetConnect();

// React Query notifies on a 0ms timeout. After the last file, jsdom teardown
// removes `window` and React 19 then throws from `window.event`.
notifyManager.setNotifyFunction((callback) => {
    if (typeof window === 'undefined') return;
    callback();
});

// `window.setTimeout` is Node's, so env teardown doesn't clear its timers.
type Timer = ReturnType<typeof setTimeout>;
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const pendingTimers = new Set<Timer>();
globalThis.setTimeout = Object.assign(
    (
        callback: (...args: unknown[]) => void,
        ms?: number,
        ...args: unknown[]
    ) => {
        const timer = realSetTimeout(
            (...callbackArgs: unknown[]) => {
                pendingTimers.delete(timer);
                callback(...callbackArgs);
            },
            ms,
            ...args,
        );
        pendingTimers.add(timer);
        return timer;
    },
    realSetTimeout,
) as typeof setTimeout;
globalThis.clearTimeout = ((timer) => {
    if (timer) pendingTimers.delete(timer as Timer);
    realClearTimeout(timer);
}) as typeof clearTimeout;

// Flush 0ms timers that touch `document` (e.g. Mantine focus trap), then
// cancel longer ones (e.g. virtualizer scroll debounce) before teardown.
afterAll(async () => {
    await new Promise((resolve) => {
        realSetTimeout(resolve, 0);
    });
    pendingTimers.forEach((timer) => realClearTimeout(timer));
    pendingTimers.clear();
});

beforeEach(() => {
    if (!nock.isActive()) {
        nock.activate();
    }
});

const nockCleanup = () => {
    nock.cleanAll();
    nock.restore();
};

afterEach(() => {
    // Check if all nock interceptors were used
    if (!nock.isDone()) {
        console.table(
            nock.pendingMocks().map((mock) => ({ 'Pending Mocks': mock })),
            ['Pending Mocks'],
        );
        nockCleanup();
        throw new Error('Not all nock interceptors were used!');
    }
    nockCleanup();
});
