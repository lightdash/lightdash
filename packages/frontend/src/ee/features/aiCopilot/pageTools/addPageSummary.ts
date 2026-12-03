import {
    findPageContentItem,
    PAGE_SUMMARY_MAX_LENGTH,
    type AiPromptContextInput,
} from '@lightdash/common';
import { buildPageSummary } from './pageSnapshot';

/**
 * Fills in what the open page shows, read at the moment the prompt is sent.
 * A page attached as a dashboard or chart is already described by that item.
 */
export const addPageSummary = <T extends AiPromptContextInput | undefined>(
    context: T,
): T =>
    (context?.map((item) =>
        item.type === 'page' && findPageContentItem(item.path, context) === null
            ? {
                  ...item,
                  summary: buildPageSummary(
                      document.body,
                      PAGE_SUMMARY_MAX_LENGTH,
                  ),
              }
            : item,
    ) ?? context) as T;
