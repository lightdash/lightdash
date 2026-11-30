import { getAppDisplayName, type AppVersionStatus } from '../ee/apps/types';
import assertUnreachable from '../utils/assertUnreachable';
import {
    ContentType as ResourceViewItemType,
    type ChartSourceType,
    type ComposerChartContent,
    type DataAppContent,
    type SummaryContent,
} from './content';
import { type ContentVerificationInfo } from './contentVerification';
import { type DashboardBasicDetails } from './dashboard';
import { type ChartKind, type SpaceQuery } from './savedCharts';
import { type Space, type SpaceMemberRole, type SpaceSummary } from './space';

export { ResourceViewItemType };

export enum ResourceItemCategory {
    MOST_POPULAR = 'mostPopular',
    RECENTLY_UPDATED = 'recentlyUpdated',
    PINNED = 'pinned',
    FAVORITES = 'favorites',
    VERIFIED = 'verified',
}

export type ResourceViewChartItem = {
    type: ResourceViewItemType.CHART;
    data: Pick<
        SpaceQuery,
        | 'uuid'
        | 'name'
        | 'chartType'
        | 'chartKind'
        | 'chartTypeIcon'
        | 'firstViewedAt'
        | 'views'
        | 'pinnedListUuid'
        | 'pinnedListOrder'
        | 'spaceUuid'
        | 'description'
        | 'updatedAt'
        | 'updatedByUser'
        | 'validationErrors'
        | 'verification'
        | 'slug'
    > & { source?: ChartSourceType };
    category?: ResourceItemCategory;
};

export type ResourceViewDashboardItem = {
    type: ResourceViewItemType.DASHBOARD;
    data: Pick<
        DashboardBasicDetails,
        | 'uuid'
        | 'slug'
        | 'spaceUuid'
        | 'description'
        | 'name'
        | 'views'
        | 'firstViewedAt'
        | 'pinnedListUuid'
        | 'pinnedListOrder'
        | 'updatedAt'
        | 'updatedByUser'
        | 'validationErrors'
        | 'verification'
        | 'owner'
    >;
    category?: ResourceItemCategory;
};

export type ResourceViewSpaceItem = {
    type: ResourceViewItemType.SPACE;
    data: Pick<
        Space,
        | 'projectUuid'
        | 'uuid'
        | 'name'
        | 'pinnedListUuid'
        | 'pinnedListOrder'
        | 'organizationUuid'
        | 'parentSpaceUuid'
        | 'path'
        | 'inheritParentPermissions'
    > & {
        access: string[];
        accessListLength: number;
        dashboardCount: number;
        chartCount: number;
        childSpaceCount: number;
        appCount: number;
        documentCount?: number;
    };
};

export type ResourceViewDocumentItem = {
    type: ResourceViewItemType.DOCUMENT;
    data: Omit<
        ResourceViewDashboardItem['data'],
        'validationErrors' | 'spaceUuid'
    > & {
        spaceUuid: string | null;
        projectUuid: string;
        organizationUuid: string;
        createdByUserUuid: string | null;
        directAccessRoles: SpaceMemberRole[];
    };
    category?: ResourceItemCategory;
};

export type ResourceViewDataAppItem = {
    type: ResourceViewItemType.DATA_APP;
    data: {
        uuid: string;
        name: string;
        description: string | undefined;
        spaceUuid: string | null;
        createdByUserUuid: string | null;
        updatedAt: Date;
        updatedByUser: {
            userUuid: string;
            firstName: string;
            lastName: string;
        } | null;
        views: number;
        firstViewedAt: Date | null;
        latestVersionNumber: number | null;
        latestVersionStatus: AppVersionStatus | null;
        latestReadyVersionNumber: number | null;
        pinnedListUuid: string | null;
        pinnedListOrder: number | null;
        verification: ContentVerificationInfo | null;
    };
    category?: ResourceItemCategory;
};

export type ResourceViewComposerChartItem = {
    type: ResourceViewItemType.COMPOSER_CHART;
    data: {
        uuid: string;
        slug: string;
        name: string;
        description: string | undefined;
        spaceUuid: string;
        projectUuid: string;
        organizationUuid: string;
        chartKind: ChartKind;
        updatedAt: Date;
        updatedByUser: {
            userUuid: string;
            firstName: string;
            lastName: string;
        } | null;
    };
    category?: ResourceItemCategory;
};

type ResourceViewAcceptedItems =
    | ResourceViewSpaceItem['data']
    | ResourceViewChartItem['data']
    | ResourceViewDashboardItem['data']
    | ResourceViewDocumentItem['data']
    | ResourceViewDataAppItem['data']
    | ResourceViewComposerChartItem['data'];

export type ResourceViewItem =
    | ResourceViewChartItem
    | ResourceViewDashboardItem
    | ResourceViewSpaceItem
    | ResourceViewDocumentItem
    | ResourceViewDataAppItem
    | ResourceViewComposerChartItem;

export const isResourceViewItemChart = (
    item: ResourceViewItem,
): item is ResourceViewChartItem => item.type === ResourceViewItemType.CHART;

export const isResourceViewItemDashboard = (
    item: ResourceViewItem,
): item is ResourceViewDashboardItem =>
    item.type === ResourceViewItemType.DASHBOARD;

export const isResourceViewSpaceItem = (
    item: ResourceViewItem,
): item is ResourceViewSpaceItem => item.type === ResourceViewItemType.SPACE;

export const isResourceViewDataAppItem = (
    item: ResourceViewItem,
): item is ResourceViewDataAppItem =>
    item.type === ResourceViewItemType.DATA_APP;

export const isResourceViewComposerChartItem = (
    item: ResourceViewItem,
): item is ResourceViewComposerChartItem =>
    item.type === ResourceViewItemType.COMPOSER_CHART;

export const isResourceViewDocumentItem = (
    item: ResourceViewItem,
): item is ResourceViewDocumentItem =>
    item.type === ResourceViewItemType.DOCUMENT;

/**
 * Display name for any resource view item. Identical to `item.data.name` for
 * every type except data apps, which fall back to a placeholder when unnamed
 * (see `getAppDisplayName`). Use this anywhere a resource item's name is
 * rendered so unnamed apps never show up blank.
 */
export const getResourceViewItemName = (item: ResourceViewItem): string =>
    isResourceViewDataAppItem(item)
        ? getAppDisplayName(item.data.name, item.data.uuid)
        : item.data.name;

export const wrapResource = <T extends ResourceViewAcceptedItems>(
    resource: T,
    type: ResourceViewItemType,
): ResourceViewItem => {
    switch (type) {
        case ResourceViewItemType.CHART:
            return { type, data: resource as SpaceQuery };
        case ResourceViewItemType.DASHBOARD:
            return { type, data: resource as DashboardBasicDetails };
        case ResourceViewItemType.SPACE:
            return { type, data: resource as ResourceViewSpaceItem['data'] };
        case ResourceViewItemType.DATA_APP:
            return {
                type,
                data: resource as ResourceViewDataAppItem['data'],
            };
        case ResourceViewItemType.DOCUMENT:
            return { type, data: resource as ResourceViewDocumentItem['data'] };
        case ResourceViewItemType.COMPOSER_CHART:
            return {
                type,
                data: resource as ResourceViewComposerChartItem['data'],
            };
        default:
            return assertUnreachable(type, `Unknown resource type: ${type}`);
    }
};

export const wrapResourceView = (
    resources: ResourceViewAcceptedItems[],
    type: ResourceViewItemType,
): ResourceViewItem[] =>
    resources.map((resource) => wrapResource(resource, type));

export const spaceToResourceViewItem = (
    space: Omit<SpaceSummary, 'inheritsFromOrgOrProject'>,
): ResourceViewSpaceItem['data'] => ({
    organizationUuid: space.organizationUuid,
    projectUuid: space.projectUuid,
    uuid: space.uuid,
    name: space.name,
    inheritParentPermissions: space.inheritParentPermissions,
    pinnedListUuid: space.pinnedListUuid,
    pinnedListOrder: space.pinnedListOrder,
    accessListLength: space.access.length,
    dashboardCount: space.dashboardCount,
    chartCount: space.chartCount,
    childSpaceCount: space.childSpaceCount,
    appCount: space.appCount,
    documentCount: space.documentCount,
    access: space.access,
    parentSpaceUuid: space.parentSpaceUuid,
    path: space.path,
});

export type MostPopularAndRecentlyUpdated = {
    mostPopular: (DashboardBasicDetails | SpaceQuery | DataAppContent)[];
    recentlyUpdated: (DashboardBasicDetails | SpaceQuery)[];
};

const composerChartToResourceViewItem = (
    content: ComposerChartContent,
): ResourceViewComposerChartItem['data'] => {
    const updatedByUser = content.lastUpdatedBy ?? content.createdBy;
    return {
        uuid: content.uuid,
        slug: content.slug,
        name: content.name,
        description: content.description || undefined,
        spaceUuid: content.space.uuid,
        projectUuid: content.project.uuid,
        organizationUuid: content.organization.uuid,
        chartKind: content.chartKind,
        updatedAt: content.lastUpdatedAt ?? content.createdAt,
        updatedByUser: updatedByUser
            ? {
                  userUuid: updatedByUser.uuid,
                  firstName: updatedByUser.firstName,
                  lastName: updatedByUser.lastName,
              }
            : null,
    };
};

export const contentToResourceViewItem = (content: SummaryContent) => {
    const updatedByUser =
        content.lastUpdatedBy || content.createdBy || undefined;

    switch (content.contentType) {
        case ResourceViewItemType.DOCUMENT:
            return wrapResource(
                {
                    ...content,
                    description: content.description || undefined,
                    spaceUuid: content.space?.uuid ?? null,
                    projectUuid: content.project.uuid,
                    organizationUuid: content.organization.uuid,
                    createdByUserUuid: content.createdBy?.uuid ?? null,
                    pinnedListUuid: content.pinnedList?.uuid ?? null,
                    pinnedListOrder: null,
                    updatedAt: content.lastUpdatedAt || content.createdAt,
                    updatedByUser: updatedByUser && {
                        ...updatedByUser,
                        userUuid: updatedByUser.uuid,
                    },
                },
                ResourceViewItemType.DOCUMENT,
            );
        case ResourceViewItemType.CHART:
            const chartViewItem: ResourceViewChartItem['data'] & {
                projectUuid: string;
                organizationUuid: string;
            } = {
                ...content,
                description: content.description || undefined,
                spaceUuid: content.space.uuid,
                pinnedListUuid: content.pinnedList?.uuid || null,
                pinnedListOrder: null,
                updatedAt: content.lastUpdatedAt || content.createdAt,
                updatedByUser: updatedByUser && {
                    ...updatedByUser,
                    userUuid: updatedByUser.uuid,
                },
                verification: content.verification,
                projectUuid: content.project.uuid, // Required for permission checks in ResourceActionMenu
                organizationUuid: content.organization.uuid,
            };
            return wrapResource(chartViewItem, ResourceViewItemType.CHART);
        case ResourceViewItemType.DASHBOARD:
            const dashboardViewItem: ResourceViewDashboardItem['data'] & {
                projectUuid: string;
                organizationUuid: string;
            } = {
                ...content,
                description: content.description || undefined,
                spaceUuid: content.space.uuid,
                pinnedListUuid: content.pinnedList?.uuid || null,
                pinnedListOrder: null,
                updatedAt: content.lastUpdatedAt || content.createdAt,
                updatedByUser: updatedByUser && {
                    ...updatedByUser,
                    userUuid: updatedByUser.uuid,
                },
                verification: content.verification,
                owner: content.owner,
                projectUuid: content.project.uuid,
                organizationUuid: content.organization.uuid,
            };
            return wrapResource(
                dashboardViewItem,
                ResourceViewItemType.DASHBOARD,
            );
        case ResourceViewItemType.SPACE:
            return wrapResource(
                spaceToResourceViewItem({
                    ...content,
                    organizationUuid: content.organization.uuid,
                    projectUuid: content.project.uuid,
                    pinnedListUuid: content.pinnedList?.uuid || null,
                    pinnedListOrder: content.pinnedList?.order || null,
                    userAccess: undefined, // This property is not needed for the resource view item
                    projectMemberAccessRole: null,
                    parentSpaceUuid: content.parentSpaceUuid,
                    path: content.path,
                }),
                ResourceViewItemType.SPACE,
            );
        case ResourceViewItemType.DATA_APP:
            const dataAppViewItem: ResourceViewDataAppItem['data'] = {
                uuid: content.uuid,
                name: content.name,
                description: content.description || undefined,
                spaceUuid: content.space?.uuid ?? null,
                createdByUserUuid: content.createdBy?.uuid ?? null,
                updatedAt: content.lastUpdatedAt || content.createdAt,
                updatedByUser: updatedByUser
                    ? {
                          userUuid: updatedByUser.uuid,
                          firstName: updatedByUser.firstName,
                          lastName: updatedByUser.lastName,
                      }
                    : null,
                views: content.views,
                firstViewedAt: content.firstViewedAt,
                latestVersionNumber: content.latestVersionNumber,
                latestVersionStatus: content.latestVersionStatus,
                latestReadyVersionNumber: content.latestReadyVersionNumber,
                pinnedListUuid: content.pinnedList?.uuid || null,
                pinnedListOrder: content.pinnedList?.order || null,
                verification: content.verification,
            };
            return wrapResource(dataAppViewItem, ResourceViewItemType.DATA_APP);
        case ResourceViewItemType.COMPOSER_CHART:
            return wrapResource(
                composerChartToResourceViewItem(content),
                ResourceViewItemType.COMPOSER_CHART,
            );
        default:
            return assertUnreachable(content, `Unsupported content type`);
    }
};
