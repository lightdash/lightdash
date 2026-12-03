export const TAB_TITLE_PREFIX = import.meta.env.DEV ? '(DEV) ' : '';

// Module-level store: the root DocumentTitle renders outside the query provider.
let appName: string | null = null;
const listeners = new Set<() => void>();

export const subscribeToAppName = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const getAppName = () => appName;

export const setAppName = (name: string | null) => {
    if (name === appName) return;
    appName = name;
    listeners.forEach((listener) => listener());
};

/** A tab title without what `DocumentTitle` adds around the page's own title. */
export const stripTabTitle = (
    tabTitle: string,
    currentAppName: string | null,
): string => {
    const unprefixed = tabTitle.startsWith(TAB_TITLE_PREFIX)
        ? tabTitle.slice(TAB_TITLE_PREFIX.length)
        : tabTitle;
    if (unprefixed === currentAppName || unprefixed === 'Loading…') return '';
    const suffix = currentAppName ? ` - ${currentAppName}` : '';
    return suffix !== '' && unprefixed.endsWith(suffix)
        ? unprefixed.slice(0, -suffix.length)
        : unprefixed;
};

/** The title of the page on screen; empty while it has none of its own. */
export const getPageTitle = (): string =>
    stripTabTitle(document.title, appName);
