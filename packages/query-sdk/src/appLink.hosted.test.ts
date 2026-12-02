import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type * as AppLinkModule from './appLink';
import type * as UrlStateModule from './urlState';

// Inside the host's iframe with no page address given, as in a dashboard tile
// or an embed. The SDK latches the mode once, so it is set before the import.
describe('useAppLink without an address', () => {
    let sdk: {
        useAppLink: typeof AppLinkModule.useAppLink;
        useUrlState: typeof UrlStateModule.useUrlState;
    };
    let container: HTMLDivElement;
    let root: Root;

    const Page = ({ orderId }: { orderId: number | null | undefined }) => {
        const [value] = sdk.useUrlState<number | null>('order', 1);
        const link = sdk.useAppLink({ order: orderId });
        return createElement(
            'div',
            null,
            createElement('span', { id: 'order' }, String(value)),
            createElement('a', { id: 'link', ...link }, 'Order'),
        );
    };
    const render = (orderId: number | null | undefined) =>
        act(() => root.render(createElement(Page, { orderId })));
    const link = () => container.querySelector<HTMLElement>('#link');
    const order = () => container.querySelector('#order')?.textContent;

    beforeAll(async () => {
        window.location.hash = '#transport=postMessage';
        const [{ useAppLink }, { useUrlState }] = await Promise.all([
            import('./appLink'),
            import('./urlState'),
        ]);
        sdk = { useAppLink, useUrlState };
    });
    beforeEach(() => {
        (
            globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
        ).IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });
    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    it('stays focusable and navigates on Enter', () => {
        render(5);
        expect(link()?.getAttribute('href')).toBeNull();
        expect(link()?.getAttribute('role')).toBe('link');
        expect(link()?.tabIndex).toBe(0);
        act(() => {
            link()?.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
            );
        });
        expect(order()).toBe('5');
    });

    it('tells a key cleared to its default from a key set to null', () => {
        render(null);
        act(() => link()?.click());
        expect(order()).toBe('null');
        render(undefined);
        act(() => link()?.click());
        expect(order()).toBe('1');
    });
});
