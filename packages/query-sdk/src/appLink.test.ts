import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppLink, buildAppLinkHref } from './appLink';
import {
    mountHostContext,
    peekHostContext,
    resetHostContext,
} from './hostContext';
import { MAX_URL_STATE_CHARS, useUrlState } from './urlState';

const PAGE = 'https://app.lightdash.cloud/projects/p/apps/a';
const stateOf = (href: string | null) =>
    JSON.parse(new URL(href ?? '').searchParams.get('state') ?? 'null');

describe('buildAppLinkHref', () => {
    it('addresses the page with the target state', () => {
        const href = buildAppLinkHref(PAGE, { page: 'order', orderId: 7 });
        expect(href?.startsWith(`${PAGE}?state=`)).toBe(true);
        expect(stateOf(href)).toEqual({ page: 'order', orderId: 7 });
    });

    it('leaves out keys put back to their default', () => {
        expect(
            stateOf(
                buildAppLinkHref(PAGE, { page: 'list', orderId: undefined }),
            ),
        ).toEqual({ page: 'list' });
    });

    it('addresses the bare page when no state is left', () => {
        expect(buildAppLinkHref(`${PAGE}?state=%7B%7D`, {})).toBe(PAGE);
    });

    it('has no address without a page URL or with state too big for a link', () => {
        expect(buildAppLinkHref(null, { page: 'order' })).toBeNull();
        expect(
            buildAppLinkHref(PAGE, { blob: 'x'.repeat(MAX_URL_STATE_CHARS) }),
        ).toBeNull();
    });
});

describe('the page URL from the host handshake', () => {
    let unmount: () => void;
    const ready = (pageUrl: unknown) =>
        window.dispatchEvent(
            new MessageEvent('message', {
                data: { type: 'lightdash:sdk:ready', pageUrl },
                source: window,
            }),
        );

    beforeEach(() => {
        resetHostContext();
        unmount = mountHostContext(window);
    });
    afterEach(() => unmount());

    it('is kept when the host sends one', () => {
        ready(PAGE);
        expect(peekHostContext().pageUrl).toBe(PAGE);
    });

    it('is refused unless it is an http(s) URL', () => {
        // eslint-disable-next-line no-script-url
        ready('javascript:alert(1)');
        expect(peekHostContext().pageUrl).toBeNull();
        ready(42);
        expect(peekHostContext().pageUrl).toBeNull();
    });
});

// The app owns the page here (local dev): the link is the page's own URL.
describe('AppLink', () => {
    let container: HTMLDivElement;
    let root: Root;

    const Page = () => {
        const [page] = useUrlState('linkTestPage', 'list');
        return createElement(
            'div',
            null,
            createElement('span', { id: 'page' }, page),
            createElement(
                AppLink,
                { id: 'link', state: { linkTestPage: 'order' } },
                'Open order',
            ),
        );
    };
    const click = (init: MouseEventInit) => {
        const event = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            ...init,
        });
        // Read what the link decided, then stop jsdom from navigating.
        let handledByLink = false;
        const afterLink = (e: Event) => {
            handledByLink = e.defaultPrevented;
            e.preventDefault();
        };
        document.addEventListener('click', afterLink);
        act(() => {
            container.querySelector('#link')?.dispatchEvent(event);
        });
        document.removeEventListener('click', afterLink);
        return { handledByLink };
    };

    beforeEach(() => {
        (
            globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
        ).IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
        act(() => root.render(createElement(Page)));
    });
    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    it('renders a real link to the target view', () => {
        const href = container.querySelector('#link')?.getAttribute('href');
        expect(stateOf(href ?? null)).toMatchObject({ linkTestPage: 'order' });
    });

    it('leaves a cmd/ctrl-click to the browser, so it opens a new tab', () => {
        expect(click({ metaKey: true }).handledByLink).toBe(false);
        expect(click({ ctrlKey: true }).handledByLink).toBe(false);
        expect(container.querySelector('#page')?.textContent).toBe('list');
    });

    it('navigates in place on a plain click', () => {
        expect(click({}).handledByLink).toBe(true);
        expect(container.querySelector('#page')?.textContent).toBe('order');
    });
});
