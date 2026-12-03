import {
    type AiPromptContextItem,
    type AiPromptContextItemInput,
} from './requestTypes';

type PageContentType = 'dashboard' | 'chart';

export type PageContentRef = {
    type: PageContentType;
    uuidOrSlug: string;
};

const CONTENT_TYPE_BY_SEGMENT: Record<string, PageContentType> = {
    dashboards: 'dashboard',
    saved: 'chart',
};

const CONTENT_PAGE_PATH = /^\/projects\/[^/]+\/(dashboards|saved)\/([^/?#]+)/;

const decodeSegment = (segment: string): string => {
    try {
        return decodeURIComponent(segment);
    } catch {
        return segment;
    }
};

/** The dashboard or saved chart a path of the app shows, when it shows one. */
export const getPageContentRef = (path: string): PageContentRef | null => {
    const match = CONTENT_PAGE_PATH.exec(path);
    if (!match) return null;
    return {
        type: CONTENT_TYPE_BY_SEGMENT[match[1]],
        uuidOrSlug: decodeSegment(match[2]),
    };
};

type ContextItem = AiPromptContextItemInput | AiPromptContextItem;

const isContentOfRef = (item: ContextItem, ref: PageContentRef): boolean => {
    if (item.type === 'dashboard' && ref.type === 'dashboard') {
        return (
            item.dashboardUuid === ref.uuidOrSlug ||
            item.dashboardSlug === ref.uuidOrSlug
        );
    }
    if (item.type === 'chart' && ref.type === 'chart') {
        return (
            item.chartUuid === ref.uuidOrSlug ||
            item.chartSlug === ref.uuidOrSlug
        );
    }
    return false;
};

/** The item among `items` that is the dashboard or chart the page at `path` shows. */
export const findPageContentItem = <T extends ContextItem>(
    path: string,
    items: T[],
): Extract<T, { type: PageContentType }> | null => {
    const ref = getPageContentRef(path);
    if (!ref) return null;
    return (
        items.find((item): item is Extract<T, { type: PageContentType }> =>
            isContentOfRef(item, ref),
        ) ?? null
    );
};

/** Drops each page that another item already stands for, so one thing is listed once. */
export const withoutPagesListedAsContent = <T extends ContextItem>(
    items: T[],
): T[] =>
    items.filter(
        (item) =>
            item.type !== 'page' ||
            findPageContentItem(item.path, items) === null,
    );
