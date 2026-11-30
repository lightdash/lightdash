import { type ChartTypeIcon } from '../ee/apps/chartTypeIcons';
import { type AppVersionStatus, type DataAppTemplate } from '../ee/apps/types';
import { type ContentVerificationInfo } from './contentVerification';
import { type DashboardOwner } from './dashboard';
import type { KnexPaginatedData } from './knex-paginate';
import { type ChartKind } from './savedCharts';
import { type SpaceMemberRole } from './space';
import { type SessionUser } from './user';

export enum ContentType {
    CHART = 'chart',
    DASHBOARD = 'dashboard',
    SPACE = 'space',
    DATA_APP = 'data_app',
    DOCUMENT = 'document',
    COMPOSER_CHART = 'composer_chart',
}

export interface Content {
    contentType: ContentType;
    uuid: string;
    slug: string;
    name: string;
    description: string | null;
    createdAt: Date;
    createdBy: {
        uuid: string;
        firstName: string;
        lastName: string;
    } | null;
    lastUpdatedAt: Date | null;
    lastUpdatedBy: {
        uuid: string;
        firstName: string;
        lastName: string;
    } | null;
    project: {
        uuid: string;
        name: string;
    };
    organization: {
        uuid: string;
        name: string;
    };
    space: {
        uuid: string;
        name: string;
    };
    pinnedList: {
        uuid: string;
    } | null;
    views: number;
    firstViewedAt: Date | null;
    lastViewedAt?: Date | null;
    verification: ContentVerificationInfo | null;
}

export enum ContentSortByColumns {
    NAME = 'name',
    SPACE_NAME = 'space_name',
    LAST_UPDATED_AT = 'last_updated_at',
    VIEWS = 'views',
}

// Chart types

export enum ChartSourceType {
    DBT_EXPLORE = 'dbt_explore',
    SQL = 'sql',
}

export interface ChartContent extends Content {
    contentType: ContentType.CHART;
    // Roles the viewer holds on this resource through direct grants; empty
    // when they reach it through its space (or the feature is off).
    directAccessRoles: SpaceMemberRole[];
    source: ChartSourceType;
    chartKind: ChartKind;
    // The icon chosen for the custom chart type this chart renders with; null for built-in kinds or when none is chosen.
    chartTypeIcon: ChartTypeIcon | null;
    dashboard: {
        uuid: string;
        name: string;
    } | null;
}

// A space-owned composer chart; dashboard-owned ones are never listed.
export interface ComposerChartContent extends Content {
    contentType: ContentType.COMPOSER_CHART;
    chartKind: ChartKind;
}

// Dashboard types

export interface DashboardContent extends Content {
    contentType: ContentType.DASHBOARD;
    directAccessRoles: SpaceMemberRole[];
    owner: DashboardOwner | null;
}

export interface DocumentContentItem extends Omit<Content, 'space'> {
    contentType: ContentType.DOCUMENT;
    directAccessRoles: SpaceMemberRole[];
    owner: DashboardOwner | null;
    // Personal Documents have no space until they are moved into one.
    space: {
        uuid: string;
        name: string;
    } | null;
}

// Data App types

export interface DataAppContent extends Omit<Content, 'space' | 'pinnedList'> {
    contentType: ContentType.DATA_APP;
    directAccessRoles: SpaceMemberRole[];
    // Personal apps have no space until their creator moves them into one.
    space: {
        uuid: string;
        name: string;
    } | null;
    latestVersionNumber: number | null;
    latestVersionStatus: AppVersionStatus | null;
    latestReadyVersionNumber: number | null;
    pinnedList: {
        uuid: string;
        order: number;
    } | null;
    // 'data_app_viz' marks a reusable chart-type viz rather than a standalone app.
    template: DataAppTemplate | null;
}

export interface SpaceContentBase extends Content {
    contentType: ContentType.SPACE;
    inheritParentPermissions: boolean;
    dashboardCount: number;
    chartCount: number;
    childSpaceCount: number;
    appCount: number;
    documentCount: number;
    pinnedList: {
        uuid: string;
        order: number;
    } | null;
    parentSpaceUuid: string | null;
    path: string;
}

export interface SpaceContent extends SpaceContentBase {
    access: string[];
}

// Group types

// What the model returns (spaces without access data)
export type SummaryContentBase =
    | ChartContent
    | DashboardContent
    | SpaceContentBase
    | DocumentContentItem
    | DataAppContent
    | ComposerChartContent;

// What the API returns (spaces enriched with access data)
export type SummaryContent =
    | ChartContent
    | DashboardContent
    | SpaceContent
    | DocumentContentItem
    | DataAppContent
    | ComposerChartContent;

// API types

export type ApiContentResponse = {
    status: 'ok';
    results: KnexPaginatedData<SummaryContent[]>;
};

export type ApiChartContentResponse = {
    status: 'ok';
    results: KnexPaginatedData<ChartContent[]>;
};

export type ContentActionMove = {
    type: 'move';
    targetSpaceUuid: string | null;
};

export type ContentActionDelete = {
    type: 'delete';
};

type ItemPayload =
    | {
          uuid: string;
          contentType: ContentType.CHART;
          source: ChartSourceType;
      }
    | {
          uuid: string;
          contentType: ContentType.DASHBOARD;
      }
    | {
          uuid: string;
          contentType: ContentType.SPACE;
      }
    | {
          uuid: string;
          contentType: ContentType.DATA_APP;
      }
    | {
          uuid: string;
          contentType: ContentType.DOCUMENT;
      }
    | {
          uuid: string;
          contentType: ContentType.COMPOSER_CHART;
      };

export type ContentAction = ContentActionMove | ContentActionDelete;

export type ApiContentActionBody<T extends ContentAction = ContentAction> = {
    item: ItemPayload;
    action: T;
};

export type ApiContentBulkActionBody<T extends ContentAction = ContentAction> =
    {
        content: ItemPayload[];
        action: T;
    };

export type ContentBulkDeleteSkippedItem = {
    uuid: string;
    contentType: ContentType;
    reason: string;
};

export type ContentBulkDeleteResults = {
    deletedCount: number;
    skipped: ContentBulkDeleteSkippedItem[];
};

export type ApiContentBulkDeleteResponse = {
    status: 'ok';
    results: ContentBulkDeleteResults;
};

export interface BulkActionable<Tx extends unknown> {
    moveToSpace: (
        user: SessionUser,
        args: {
            projectUuid: string;
            itemUuid: string;
            targetSpaceUuid: string | null;
        },
        options?: {
            tx?: Tx;
            checkForAccess?: boolean;
            trackEvent?: boolean;
        },
    ) => Promise<void>;
}
