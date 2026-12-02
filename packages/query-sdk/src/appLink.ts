/**
 * Links between views of one app. A view is URL state (`useAppState` with
 * `scope: 'url'`), so in-app navigation is a state write with no address of
 * its own: cmd/ctrl-click, middle-click and "Open in new tab" have nothing to
 * open. `useAppLink` gives the navigation a real `href` — the Lightdash page
 * with the target state — and keeps the plain click as the same state write.
 */

import {
    createElement,
    useCallback,
    useMemo,
    type AnchorHTMLAttributes,
    type KeyboardEvent,
    type MouseEvent,
    type ReactElement,
} from 'react';
import { useHostPageUrl } from './hostContext';
import {
    isHostedInIframe,
    serializeUrlState,
    setUrlStateKey,
    URL_STATE_PARAM,
    useUrlStateMap,
    type UrlStateMap,
} from './urlState';

/** URL-scoped keys to set. `undefined` puts a key back to its default. */
export type AppLinkState = Record<string, unknown>;

const withoutUndefined = (state: UrlStateMap): UrlStateMap =>
    Object.fromEntries(
        Object.entries(state).filter(([, value]) => value !== undefined),
    );

/**
 * The page URL showing `state`, or null when it has no address: the host
 * gave no page URL, or the state cannot go in a link.
 */
export function buildAppLinkHref(
    pageUrl: string | null,
    state: UrlStateMap,
): string | null {
    if (pageUrl === null) return null;
    const target = withoutUndefined(state);
    let url: URL;
    try {
        url = new URL(pageUrl);
    } catch {
        return null;
    }
    if (Object.keys(target).length === 0) {
        url.searchParams.delete(URL_STATE_PARAM);
        return url.toString();
    }
    const serialized = serializeUrlState(target);
    if (serialized === null) return null;
    url.searchParams.set(URL_STATE_PARAM, serialized);
    return url.toString();
}

// A click the browser should handle itself: new tab, new window, download.
const opensElsewhere = (event: MouseEvent): boolean =>
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey;

export type AppLinkProps = {
    /** Absent when the view has no address here; the click still navigates. */
    href: string | undefined;
    onClick: (event: MouseEvent) => void;
};

/**
 * Props for an element that navigates to another view of the app:
 *
 *   const link = useAppLink({ page: 'order', orderId: row.order_id });
 *   <a {...link}>{row.order_id}</a>
 *
 * A plain click sets the keys in place. A modified or middle click opens the
 * same view in a new tab. Keys must be ones the app reads with
 * `useAppState(key, default, { scope: 'url' })`.
 */
export function useAppLink(state: AppLinkState): AppLinkProps {
    const hostPageUrl = useHostPageUrl();
    const current = useUrlStateMap();
    // Callers pass a fresh object each render: key the memo on its content.
    const stateKey = JSON.stringify(state, (_key, value: unknown) =>
        value === undefined ? null : value,
    );

    const href = useMemo(() => {
        const pageUrl = isHostedInIframe()
            ? hostPageUrl
            : typeof window === 'undefined'
              ? null
              : window.location.href;
        return buildAppLinkHref(pageUrl, { ...current, ...state }) ?? undefined;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hostPageUrl, current, stateKey]);

    const onClick = useCallback(
        (event: MouseEvent) => {
            if (event.defaultPrevented) return;
            if (href !== undefined && opensElsewhere(event)) return;
            // The href is the host page: following it here would load
            // Lightdash inside the app's own frame.
            event.preventDefault();
            Object.entries(state).forEach(([key, value]) =>
                setUrlStateKey(key, value),
            );
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [href, stateKey],
    );

    return { href, onClick };
}

/** `<a>` that navigates to another view of the app; see `useAppLink`. */
export function AppLink({
    state,
    onClick,
    ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
    state: AppLinkState;
}): ReactElement {
    const link = useAppLink(state);
    return createElement('a', {
        // Without an address it is still a link to assistive tech and keyboard.
        ...(link.href === undefined ? { role: 'link', tabIndex: 0 } : {}),
        ...rest,
        href: link.href,
        onClick: (event: MouseEvent<HTMLAnchorElement>) => {
            onClick?.(event);
            link.onClick(event);
        },
        onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => {
            rest.onKeyDown?.(event);
            if (link.href !== undefined || event.key !== 'Enter') return;
            event.currentTarget.click();
        },
    });
}
