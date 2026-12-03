import {
    findPageContentItem,
    PAGE_SUMMARY_MAX_LENGTH,
    type AiPromptContextInput,
} from '@lightdash/common';
import { getDashboardFiltersHandler } from './dashboardFiltersHandler';
import { buildPageSummary } from './pageSnapshot';

/**
 * Fills in what the open page shows, read at the moment the prompt is sent:
 * a dashboard's filters, or the outline of a page with nothing richer attached.
 */
const summarise = (isAttachedAsContent: boolean): string | null => {
    const filters = getDashboardFiltersHandler()?.describe() ?? null;
    if (filters !== null) return filters.slice(0, PAGE_SUMMARY_MAX_LENGTH);
    return isAttachedAsContent
        ? null
        : buildPageSummary(document.body, PAGE_SUMMARY_MAX_LENGTH);
};

export const addPageSummary = <T extends AiPromptContextInput | undefined>(
    context: T,
): T =>
    (context?.map((item) =>
        item.type === 'page'
            ? {
                  ...item,
                  summary: summarise(
                      findPageContentItem(item.path, context) !== null,
                  ),
              }
            : item,
    ) ?? context) as T;
