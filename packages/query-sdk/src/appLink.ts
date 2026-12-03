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
    useRef,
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
    onKeyDown: (event: KeyboardEvent) => void;
    /** Set without an `href`, where an `<a>` is otherwise not focusable. */
    role?: 'link';
    tabIndex?: 0;
};

// `undefined` (back to the default) and `null` (a value) are different targets.
const contentKeyOf = (state: AppLinkState): string =>
    JSON.stringify(
        Object.entries(state).map(([key, value]) => [
            key,
            value === undefined,
            value,
        ]),
    );

/**
 * Props for an element that navigates to another view of the app:
 *
 *   const link = useAppLink({ page: 'order', orderId: row.order_id });
 *   <a {...link}>{row.order_id}</a>
 *
 * A plain click sets the keys in place. A modified or middle click opens the
 * same view in a new tab. Where the view has no address (dashboard tiles,
 * embeds) the props keep the element focusable and Enter navigates. Keys must
 * be ones the app reads with `useAppState(key, default, { scope: 'url' })`.
 */
export function useAppLink(state: AppLinkState): AppLinkProps {
    const hostPageUrl = useHostPageUrl();
    const current = useUrlStateMap();
    // Callers pass a fresh object each render: key the memo on its content.
    const stateKey = contentKeyOf(state);
    const stateRef = useRef(state);
    stateRef.current = state;

    const href = useMemo(() => {
        const pageUrl = isHostedInIframe()
            ? hostPageUrl
            : typeof window === 'undefined'
              ? null
              : window.location.href;
        return (
            buildAppLinkHref(pageUrl, { ...current, ...stateRef.current }) ??
            undefined
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hostPageUrl, current, stateKey]);

    const navigate = useCallback(() => {
        Object.entries(stateRef.current).forEach(([key, value]) =>
            setUrlStateKey(key, value),
        );
    }, []);

    const onClick = useCallback(
        (event: MouseEvent) => {
            if (event.defaultPrevented) return;
            if (href !== undefined && opensElsewhere(event)) return;
            // The href is the host page: following it here would load
            // Lightdash inside the app's own frame.
            event.preventDefault();
            navigate();
        },
        [href, navigate],
    );

    // With an href the browser turns Enter into a click itself.
    const onKeyDown = useCallback(
        (event: KeyboardEvent) => {
            if (href !== undefined || event.defaultPrevented) return;
            if (event.key !== 'Enter') return;
            event.preventDefault();
            navigate();
        },
        [href, navigate],
    );

    return href === undefined
        ? { href, onClick, onKeyDown, role: 'link', tabIndex: 0 }
        : { href, onClick, onKeyDown };
}

/** `<a>` that navigates to another view of the app; see `useAppLink`. */
export function AppLink({
    state,
    onClick,
    onKeyDown,
    ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
    state: AppLinkState;
}): ReactElement {
    const link = useAppLink(state);
    return createElement('a', {
        ...link,
        ...rest,
        href: link.href,
        onClick: (event: MouseEvent<HTMLAnchorElement>) => {
            onClick?.(event);
            link.onClick(event);
        },
        onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => {
            onKeyDown?.(event);
            link.onKeyDown(event);
        },
    });
}
