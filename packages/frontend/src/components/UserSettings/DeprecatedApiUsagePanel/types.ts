import {
    type DeprecatedApiUsageCredential,
    type DeprecatedApiUsageFixKind,
    type DeprecatedApiUsageSort,
} from '@lightdash/common';
import { type ReactNode } from 'react';

type DeprecatedApiUsageFixBase = {
    /** Clients of this kind that made the calls, busiest first. */
    clients: string[];
    callCount: number;
};

/** What to do about the calls one kind of client makes. */
export type DeprecatedApiUsageFix = DeprecatedApiUsageFixBase &
    (
        | { kind: Extract<DeprecatedApiUsageFixKind, 'cli' | 'builtIn'> }
        /** A prompt for a coding agent in the repository that makes the calls. */
        | {
              kind: Extract<DeprecatedApiUsageFixKind, 'sdk' | 'script'>;
              prompt: string;
          }
    );

export type DeprecatedApiUsageEmptyState = {
    /** Null leaves the table's own wording for a filtered list. */
    title: string | null;
    description: string | null;
    search: string;
    hasActiveFilters: boolean;
    onClearFilters: () => void;
};

export type DeprecatedApiUsageTableProps = {
    rows: DeprecatedApiUsageCredential[];
    /** Credentials matching the filters, loaded or not. */
    totalResults: number;
    hasNextPage: boolean;
    fetchNextPage: () => unknown;
    /** Changes with the period, sort and filters; the table then scrolls back to the top. */
    listKey: string;
    now: Date;
    /** True until the first page arrives. */
    isLoading: boolean;
    /** True while another page, sort or filter is on its way. */
    isFetching: boolean;
    sort: DeprecatedApiUsageSort;
    onSortChange: (sort: DeprecatedApiUsageSort) => void;
    /** Id of the credential open in the drawer, if any. */
    selectedId: string | null;
    onSelect: (row: DeprecatedApiUsageCredential) => void;
    topToolbar: ReactNode;
    emptyState: DeprecatedApiUsageEmptyState;
};
