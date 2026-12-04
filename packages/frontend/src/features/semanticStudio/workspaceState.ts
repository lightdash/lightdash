import { createContext } from 'react';

export const TABLE_PARAM = 'table';

/** Where the bar's two halves go once the bar itself is gone; null leaves the bar as it is. */
export const WorkspaceSlotsContext = createContext<{
    status: HTMLElement | null;
    actions: HTMLElement | null;
} | null>(null);

/** The sidebar's one search, handed to the file tree so it needs no box of its own; null leaves the tree its own. */
export const WorkspaceFileSearchContext = createContext<string | null>(null);
