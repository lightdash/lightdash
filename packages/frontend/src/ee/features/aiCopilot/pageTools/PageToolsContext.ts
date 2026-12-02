import { type PageToolBrowserResult } from '@lightdash/common';
import { createContext, useContext } from 'react';
import { type PageToolCall } from './runPageTool';

export type PageToolRunner = (
    call: PageToolCall,
) => Promise<PageToolBrowserResult>;

export const PageToolsContext = createContext<PageToolRunner | null>(null);

/** The runner for this chat's page tool calls; null where the chat cannot act on the page. */
export const usePageToolRunner = (): PageToolRunner | null =>
    useContext(PageToolsContext);
