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
// Parameter inputs read the project timezone and week start through a query; most tests render them without a QueryClient.
vi.mock('../features/parameters/hooks/useProjectQueryTimezone', () => ({
    useProjectQueryTimezone: (): undefined => undefined,
}));
vi.mock('../features/parameters/hooks/useProjectStartOfWeek', () => ({
    useProjectStartOfWeek: (): undefined => undefined,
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

// Libraries (e.g. Mantine focus trap) schedule 0ms timers on
// mount/unmount that touch `document`; flush them before jsdom teardown.
afterAll(async () => {
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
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
