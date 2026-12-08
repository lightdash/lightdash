import {
    ChartContent,
    ContentSortByColumns,
    ContentType,
    SummaryContentBase,
} from '@lightdash/common';
import { Knex } from 'knex';

/**
 * Priority ranking for content types (lower number = higher priority)
 */
export enum ContentTypePriority {
    SPACE = 1,
    DASHBOARD = 2,
    DATA_APP = 3,
    CHART = 4,
    DOCUMENT = 5,
}

export type ContentFilters = {
    /** Server-resolved visibility; absent means Documents are disabled. */
    documents?: {
        allowedSpaceUuids: string[];
        grantedUuids?: string[];
        /** Personal Documents the caller may see; omitted hides them all. */
        personal?: {
            forUserUuid: string;
            adminProjectUuids: string[];
        };
    };
    /** Server-resolved; absent (flag off) hides composer charts and leaves them out of space counts. */
    composerCharts?: {
        /** Spaces where the caller may view charts (`view:SavedChart`); Recently deleted ignores it. */
        allowedSpaceUuids: string[];
    };
    projectUuids?: string[];
    spaceUuids?: string[];
    /** Child spaces outside this list stay hidden; absent shows every accessible child. */
    visibleChildSpaceUuids?: string[];
    /** Restrict to specific content uuids (e.g. resolving curated collections) */
    uuids?: string[];
    contentTypes?: ContentType[];
    chart?: {
        sources?: ChartContent['source'][];
    };
    search?: string;
    space?: {
        rootSpaces: boolean;
        /**
         * For nested views: child space UUIDs the user can access.
         * Filters `WHERE space_uuid IN (...)` so inaccessible
         * children are excluded before pagination.
         */
        accessibleChildSpaceUuids?: string[];
    };
    deleted?: boolean;
    deletedByUserUuids?: string[];
    /**
     * Shared-with-me hydration: `uuids` holds resources the caller was
     * directly granted, so per-space and personal-app visibility scoping is
     * relaxed — authorization was already decided from the grant tables.
     */
    sharedWithMe?: boolean;
    /**
     * Only dashboards have owners, so this filter restricts results to
     * dashboards owned by one of these users (other content types are
     * excluded entirely while it is set).
     */
    ownerUserUuids?: string[];
    includeDescendantCounts?: boolean;
    // Client opt-in (set by the "All data apps" browse) to surface personal
    // (space-less) apps. The service resolves it into `dataApps` below.
    includePersonalDataApps?: boolean;
    // Client opt-in (set by the "All documents" browse) to surface personal
    // (space-less) Documents. The service resolves it into `documents`.
    includePersonalDocuments?: boolean;
    // Split the app listing surfaces: 'exclude' hides data app vizs (the
    // "All data apps" browse), 'only' returns just them (the "Custom chart
    // types" listing; vizs are spaceless and project-global, so space and
    // personal-draft scoping don't apply).
    dataAppVizsFilter?: 'exclude' | 'only';
    // Resolved by the service: which personal apps the caller may see.
    // `personalForUserUuid` is always the caller (their own apps);
    // `personalAdminProjectUuids` are projects where they can see everyone's.
    dataApps?: {
        personalForUserUuid: string;
        personalAdminProjectUuids: string[];
    };
};

export type ContentArgs = {
    sortBy?: ContentSortByColumns;
    sortDirection?: 'asc' | 'desc';
};

export type SummaryContentRow<
    T extends Record<string, unknown> = Record<string, unknown>,
> = {
    content_type: ContentType;
    content_type_rank: number;
    uuid: string;
    name: string;
    description: string | null;
    slug: string;
    space_uuid: string;
    space_name: string;
    project_uuid: string;
    project_name: string;
    organization_uuid: string;
    organization_name: string;
    pinned_list_uuid: string | null;
    created_at: Date;
    created_by_user_uuid: string | null;
    created_by_user_first_name: string | null;
    created_by_user_last_name: string | null;
    last_updated_at: Date | null;
    last_updated_by_user_uuid: string | null;
    last_updated_by_user_first_name: string | null;
    last_updated_by_user_last_name: string | null;
    views: number;
    first_viewed_at: Date | null;
    last_viewed_at: Date | null;
    deleted_at: Date | null;
    deleted_by_user_uuid: string | null;
    deleted_by_user_first_name: string | null;
    deleted_by_user_last_name: string | null;
    verified_at: Date | null;
    verified_by_user_uuid: string | null;
    verified_by_user_first_name: string | null;
    verified_by_user_last_name: string | null;
    owner_user_uuid: string | null;
    owner_user_first_name: string | null;
    owner_user_last_name: string | null;
    owner_user_email: string | null;
    metadata: T;
};

export type ContentConfiguration<
    T extends SummaryContentRow = SummaryContentRow,
> = {
    shouldQueryBeIncluded: (filters: ContentFilters) => boolean;
    getSummaryQuery: (knex: Knex, filters: ContentFilters) => Knex.QueryBuilder;
    shouldRowBeConverted: (value: SummaryContentRow) => value is T;
    convertSummaryRow: (value: SummaryContentRow) => SummaryContentBase;
};
