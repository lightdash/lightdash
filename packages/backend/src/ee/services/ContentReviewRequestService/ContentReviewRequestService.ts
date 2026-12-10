import { subject } from '@casl/ability';
import {
    assertUnreachable,
    ConflictError,
    ContentReviewContentType,
    ContentReviewNotificationEvent,
    ContentReviewRequestStatus,
    ContentReviewRequestType,
    ContentReviewRequestView,
    ContentType,
    DEFAULT_USER_SPACES_PARENT_NAME,
    DirectAccessPrincipalType,
    DirectAccessResourceType,
    ForbiddenError,
    getContentReviewSpaceUuid,
    getErrorMessage,
    isDashboardChartTileType,
    isDashboardSqlChartTile,
    isVerificationReviewRequest,
    normalizeSavedMergeDefinition,
    NotFoundError,
    ParameterError,
    SpaceMemberRole,
    type ApproveContentReviewRequestBody,
    type ChartSimilarityContext,
    type ContentReviewGrantedPrincipal,
    type ContentReviewMovedItem,
    type ContentReviewRequest,
    type ContentReviewRequestDetail,
    type ContentReviewRequestListItem,
    type ContentReviewSettings,
    type ContentReviewSimilarContentItem,
    type CreateContentReviewRequestBody,
    type DirectAccessPrincipalRef,
    type FindSimilarContentBody,
    type KnexPaginateArgs,
    type KnexPaginatedData,
    type RejectContentReviewRequestBody,
    type SessionUser,
    type UpdateContentReviewSettings,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { type LightdashAnalytics } from '../../../analytics/LightdashAnalytics';
import { fromSession } from '../../../auth/account';
import Logger from '../../../logging/logger';
import {
    type ContentReviewContentLocation,
    type ContentReviewRequestModel,
    type ContentReviewSpaceInfo,
} from '../../../models/ContentReviewRequestModel';
import { type ContentReviewSettingsModel } from '../../../models/ContentReviewSettingsModel';
import { type ContentVerificationModel } from '../../../models/ContentVerificationModel';
import { type DashboardModel } from '../../../models/DashboardModel/DashboardModel';
import { type DirectAccessModel } from '../../../models/DirectAccessModel';
import { type GroupsModel } from '../../../models/GroupsModel';
import { type ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { type SavedChartModel } from '../../../models/SavedChartModel';
import { type SpaceModel } from '../../../models/SpaceModel';
import { BaseService } from '../../../services/BaseService';
import { type DashboardService } from '../../../services/DashboardService/DashboardService';
import { type DirectAccessFeatureGate } from '../../../services/DirectAccess/DirectAccessFeatureGate';
import { type DocumentService } from '../../../services/DocumentService/DocumentService';
import { type SavedChartService } from '../../../services/SavedChartsService/SavedChartService';
import { type SavedSqlService } from '../../../services/SavedSqlService/SavedSqlService';
import { type SpacePermissionService } from '../../../services/SpaceService/SpacePermissionService';
import { type AiService } from '../AiService/AiService';
import { type ContentReviewNotificationService } from '../ContentReviewNotificationService/ContentReviewNotificationService';
import { resolveSpaceReviewerUserUuids } from './resolveSpaceReviewerUserUuids';

type ContentReviewRequestServiceArguments = {
    analytics: LightdashAnalytics;
    aiService: AiService;
    savedChartModel: SavedChartModel;
    contentReviewNotificationService: ContentReviewNotificationService;
    contentReviewRequestModel: ContentReviewRequestModel;
    contentReviewSettingsModel: ContentReviewSettingsModel;
    contentVerificationModel: ContentVerificationModel;
    dashboardModel: DashboardModel;
    dashboardService: DashboardService;
    directAccessFeatureGate: DirectAccessFeatureGate;
    directAccessModel: DirectAccessModel;
    documentService: DocumentService;
    groupsModel: GroupsModel;
    projectModel: ProjectModel;
    savedChartService: SavedChartService;
    savedSqlService: SavedSqlService;
    spaceModel: SpaceModel;
    spacePermissionService: SpacePermissionService;
};

type ProjectContext = { organizationUuid: string; projectUuid: string };

type MoveSet = {
    items: ContentReviewMovedItem[];
    sourceSpaceUuids: string[];
};

const SIMILAR_CANDIDATE_LIMIT = 20;
const SIMILAR_RESULT_LIMIT = 5;
const VERIFIED_SCORE_BOOST = 2;

type ContentLookups = {
    locations: Map<string, ContentReviewContentLocation>;
    spaces: Map<string, ContentReviewSpaceInfo>;
};

const toSourceSpaceType = (
    requestType: ContentReviewRequestType,
): 'personal' | 'shared' => {
    switch (requestType) {
        case ContentReviewRequestType.PROMOTE:
            return 'personal';
        case ContentReviewRequestType.VERIFY_IN_PLACE:
        case ContentReviewRequestType.VERIFY_AND_MOVE:
            return 'shared';
        default:
            return assertUnreachable(
                requestType,
                'Unknown review request type',
            );
    }
};

const toDirectAccessResourceType = (
    contentType: ContentReviewContentType,
): DirectAccessResourceType => {
    switch (contentType) {
        case ContentReviewContentType.CHART:
            return DirectAccessResourceType.CHART;
        case ContentReviewContentType.SQL_CHART:
            return DirectAccessResourceType.SQL_CHART;
        case ContentReviewContentType.DASHBOARD:
            return DirectAccessResourceType.DASHBOARD;
        case ContentReviewContentType.DOCUMENT:
            return DirectAccessResourceType.DOCUMENT;
        default:
            return assertUnreachable(
                contentType,
                'Unsupported review content type',
            );
    }
};

// Personal content is promoted into the target. Shared content is verified,
// and moved too when the requester names a target
const getSubmittedRequestType = (
    isPersonal: boolean,
    hasTarget: boolean,
): ContentReviewRequestType => {
    if (isPersonal) return ContentReviewRequestType.PROMOTE;
    return hasTarget
        ? ContentReviewRequestType.VERIFY_AND_MOVE
        : ContentReviewRequestType.VERIFY_IN_PLACE;
};

export class ContentReviewRequestService extends BaseService {
    private readonly analytics: LightdashAnalytics;

    private readonly aiService: AiService;

    private readonly savedChartModel: SavedChartModel;

    private readonly contentReviewNotificationService: ContentReviewNotificationService;

    private readonly contentReviewRequestModel: ContentReviewRequestModel;

    private readonly contentReviewSettingsModel: ContentReviewSettingsModel;

    private readonly contentVerificationModel: ContentVerificationModel;

    private readonly dashboardModel: DashboardModel;

    private readonly dashboardService: DashboardService;

    private readonly directAccessFeatureGate: DirectAccessFeatureGate;

    private readonly directAccessModel: DirectAccessModel;

    private readonly documentService: DocumentService;

    private readonly groupsModel: GroupsModel;

    private readonly projectModel: ProjectModel;

    private readonly savedChartService: SavedChartService;

    private readonly savedSqlService: SavedSqlService;

    private readonly spaceModel: SpaceModel;

    private readonly spacePermissionService: SpacePermissionService;

    constructor(args: ContentReviewRequestServiceArguments) {
        super({ serviceName: 'ContentReviewRequestService' });
        this.analytics = args.analytics;
        this.aiService = args.aiService;
        this.savedChartModel = args.savedChartModel;
        this.contentReviewNotificationService =
            args.contentReviewNotificationService;
        this.contentReviewRequestModel = args.contentReviewRequestModel;
        this.contentReviewSettingsModel = args.contentReviewSettingsModel;
        this.contentVerificationModel = args.contentVerificationModel;
        this.dashboardModel = args.dashboardModel;
        this.dashboardService = args.dashboardService;
        this.directAccessFeatureGate = args.directAccessFeatureGate;
        this.directAccessModel = args.directAccessModel;
        this.documentService = args.documentService;
        this.groupsModel = args.groupsModel;
        this.projectModel = args.projectModel;
        this.savedChartService = args.savedChartService;
        this.savedSqlService = args.savedSqlService;
        this.spaceModel = args.spaceModel;
        this.spacePermissionService = args.spacePermissionService;
    }

    async isEnabled(user: SessionUser): Promise<boolean> {
        return this.directAccessFeatureGate.isEnabledForUser({
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid,
        });
    }

    private async getProjectContext(
        user: SessionUser,
        projectUuid: string,
    ): Promise<ProjectContext> {
        if (!(await this.isEnabled(user))) {
            throw new ForbiddenError('Content review requests are not enabled');
        }
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        if (
            this.createAuditedAbility(user).cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return { organizationUuid, projectUuid };
    }

    private findLocations(
        contentType: ContentReviewContentType,
        contentUuids: string[],
    ): Promise<ContentReviewContentLocation[]> {
        switch (contentType) {
            case ContentReviewContentType.CHART:
                return this.contentReviewRequestModel.findChartLocations(
                    contentUuids,
                );
            case ContentReviewContentType.SQL_CHART:
                return this.contentReviewRequestModel.findSqlChartLocations(
                    contentUuids,
                );
            case ContentReviewContentType.DASHBOARD:
                return this.contentReviewRequestModel.findDashboardLocations(
                    contentUuids,
                );
            case ContentReviewContentType.DOCUMENT:
                return this.contentReviewRequestModel.findDocumentLocations(
                    contentUuids,
                );
            default:
                return assertUnreachable(
                    contentType,
                    'Unknown review content type',
                );
        }
    }

    private async getContentLocation(
        contentType: ContentReviewContentType,
        contentUuid: string,
    ): Promise<ContentReviewContentLocation> {
        const [location] = await this.findLocations(contentType, [contentUuid]);
        if (location === undefined || location.deleted) {
            throw new NotFoundError('Content not found');
        }
        return location;
    }

    private async getSpaceInfo(
        spaceUuid: string,
    ): Promise<ContentReviewSpaceInfo> {
        const space = (
            await this.contentReviewRequestModel.findSpaceInfo([spaceUuid])
        ).get(spaceUuid);
        if (space === undefined || space.deleted) {
            throw new NotFoundError('Space not found');
        }
        return space;
    }

    private async getSpaceTreeUuids(
        rootSpaceUuid: string,
    ): Promise<Set<string>> {
        const descendantSpaceUuids =
            await this.spaceModel.getDescendantSpaceUuids(rootSpaceUuid);
        return new Set([rootSpaceUuid, ...descendantSpaceUuids]);
    }

    // The personal space at the root of a space's ancestry, or null when the
    // space is shared
    private async findPersonalSpaceRootUuid(
        spaceUuid: string,
        projectUuid: string,
    ): Promise<string | null> {
        const breadcrumbs = await this.spaceModel.getSpaceBreadcrumbs(
            spaceUuid,
            projectUuid,
        );
        const spaceInfo = await this.contentReviewRequestModel.findSpaceInfo(
            breadcrumbs.map((breadcrumb) => breadcrumb.uuid),
        );
        const personalRoot = breadcrumbs.find(
            (breadcrumb) =>
                spaceInfo.get(breadcrumb.uuid)?.isDefaultUserSpace === true,
        );
        return personalRoot?.uuid ?? null;
    }

    // The managed parent that holds every personal space is neither personal
    // nor a shared space anyone works in
    private async isPersonalSpacesParent(
        space: ContentReviewSpaceInfo,
        context: ProjectContext,
    ): Promise<boolean> {
        if (space.name !== DEFAULT_USER_SPACES_PARENT_NAME) return false;
        const projects =
            await this.projectModel.getProjectsWithDefaultUserSpaces(
                context.organizationUuid,
            );
        return projects.some(
            (project) =>
                project.projectUuid === context.projectUuid &&
                project.parentSpaceUuid === space.uuid,
        );
    }

    private async getPendingRequest(
        projectUuid: string,
        requestUuid: string,
    ): Promise<ContentReviewRequest> {
        const request =
            await this.contentReviewRequestModel.getByUuid(requestUuid);
        if (request.projectUuid !== projectUuid) {
            throw new NotFoundError('Review request not found');
        }
        if (request.status !== ContentReviewRequestStatus.PENDING) {
            throw new ConflictError('This request has already been decided');
        }
        return request;
    }

    // A promoted dashboard brings the personal-space charts its tiles use,
    // including those in nested spaces. A dashboard moved out of a shared
    // space brings only the tile charts saved in that same space: nested and
    // sibling spaces hold content others work with. Charts saved inside the
    // dashboard follow it either way. Nothing moves when content is verified
    // in place.
    private async computeMoveSet(request: {
        contentType: ContentReviewContentType;
        contentUuid: string;
        requestType: ContentReviewRequestType;
        sourceSpaceUuid: string;
    }): Promise<MoveSet> {
        const primary = await this.getContentLocation(
            request.contentType,
            request.contentUuid,
        );
        const primarySpaceUuids =
            primary.spaceUuid === null ? [] : [primary.spaceUuid];
        if (request.requestType === ContentReviewRequestType.VERIFY_IN_PLACE) {
            return { items: [], sourceSpaceUuids: primarySpaceUuids };
        }
        const primaryItem: ContentReviewMovedItem = {
            contentType: request.contentType,
            contentUuid: primary.uuid,
            name: primary.name,
        };
        if (request.contentType !== ContentReviewContentType.DASHBOARD) {
            return {
                items: [primaryItem],
                sourceSpaceUuids: primarySpaceUuids,
            };
        }
        const [dashboard, sourceTreeUuids] = await Promise.all([
            this.dashboardModel.getByIdOrSlug(request.contentUuid),
            request.requestType === ContentReviewRequestType.PROMOTE
                ? this.getSpaceTreeUuids(request.sourceSpaceUuid)
                : new Set([request.sourceSpaceUuid]),
        ]);
        const isInSourceScope = (chart: ContentReviewContentLocation) =>
            !chart.deleted &&
            chart.spaceUuid !== null &&
            sourceTreeUuids.has(chart.spaceUuid);
        const tileChartUuids = [
            ...new Set(
                dashboard.tiles
                    .filter(isDashboardChartTileType)
                    .flatMap((tile) =>
                        tile.properties.savedChartUuid
                            ? [tile.properties.savedChartUuid]
                            : [],
                    ),
            ),
        ];
        const charts = (
            await this.contentReviewRequestModel.findChartLocations(
                tileChartUuids,
            )
        ).filter(isInSourceScope);
        // SQL runner tiles travel with the dashboard the same way
        const tileSqlChartUuids = [
            ...new Set(
                dashboard.tiles
                    .filter(isDashboardSqlChartTile)
                    .flatMap((tile) =>
                        tile.properties.savedSqlUuid
                            ? [tile.properties.savedSqlUuid]
                            : [],
                    ),
            ),
        ];
        const sqlCharts = (
            await this.contentReviewRequestModel.findSqlChartLocations(
                tileSqlChartUuids,
            )
        ).filter(isInSourceScope);
        const toMovedItem =
            (contentType: ContentReviewContentType) =>
            (chart: ContentReviewContentLocation): ContentReviewMovedItem => ({
                contentType,
                contentUuid: chart.uuid,
                name: chart.name,
            });
        return {
            items: [
                primaryItem,
                ...charts.map(toMovedItem(ContentReviewContentType.CHART)),
                ...sqlCharts.map(
                    toMovedItem(ContentReviewContentType.SQL_CHART),
                ),
            ],
            sourceSpaceUuids: [primary, ...charts, ...sqlCharts].flatMap(
                (location) =>
                    location.spaceUuid === null ? [] : [location.spaceUuid],
            ),
        };
    }

    private async isReviewerGroupMember(
        user: SessionUser,
        settings: ContentReviewSettings,
        organizationUuid: string,
    ): Promise<boolean> {
        if (settings.reviewerGroupUuid === null) return false;
        const memberships = await this.groupsModel.findUserInGroups({
            userUuid: user.userUuid,
            organizationUuid,
            groupUuids: [settings.reviewerGroupUuid],
        });
        return memberships.length > 0;
    }

    // Reviewers are the configured group, otherwise whoever can edit the
    // review space. Either way the decision needs update rights on it, and
    // nobody signs off their own request.
    private async canReview(
        user: SessionUser,
        request: ContentReviewRequest,
        settings: ContentReviewSettings,
        organizationUuid: string,
    ): Promise<boolean> {
        if (request.requestedBy.userUuid === user.userUuid) return false;
        const reviewSpaceUuid = getContentReviewSpaceUuid(request);
        if (reviewSpaceUuid === null) return false;
        const canUpdateReviewSpace = await this.spacePermissionService.can(
            'update',
            user,
            reviewSpaceUuid,
        );
        if (!canUpdateReviewSpace) return false;
        if (settings.reviewerGroupUuid === null) return true;
        return this.isReviewerGroupMember(user, settings, organizationUuid);
    }

    private moveItem(
        user: SessionUser,
        contentType: ContentReviewContentType,
        moveArgs: {
            projectUuid: string;
            itemUuid: string;
            targetSpaceUuid: string;
        },
        moveOptions: {
            tx: Knex.Transaction;
            checkForAccess: boolean;
            trackEvent: boolean;
        },
    ): Promise<unknown> {
        switch (contentType) {
            case ContentReviewContentType.CHART:
                return this.savedChartService.moveToSpace(
                    user,
                    moveArgs,
                    moveOptions,
                );
            case ContentReviewContentType.SQL_CHART:
                return this.savedSqlService.moveToSpace(
                    user,
                    moveArgs,
                    moveOptions,
                );
            case ContentReviewContentType.DASHBOARD:
                return this.dashboardService.moveToSpace(
                    user,
                    moveArgs,
                    moveOptions,
                );
            // Document moves always check access, so approval has its own path
            case ContentReviewContentType.DOCUMENT:
                return this.documentService.moveApprovedToSpace(
                    fromSession(user),
                    {
                        projectUuid: moveArgs.projectUuid,
                        documentUuid: moveArgs.itemUuid,
                        targetSpaceUuid: moveArgs.targetSpaceUuid,
                    },
                    { tx: moveOptions.tx },
                );
            default:
                return assertUnreachable(
                    contentType,
                    'Unknown review content type',
                );
        }
    }

    // SQL charts have no verification
    private static toVerifiableContentType(
        contentType: ContentReviewContentType,
    ): ContentType | null {
        switch (contentType) {
            case ContentReviewContentType.CHART:
                return ContentType.CHART;
            case ContentReviewContentType.DASHBOARD:
                return ContentType.DASHBOARD;
            case ContentReviewContentType.DOCUMENT:
                return ContentType.DOCUMENT;
            case ContentReviewContentType.SQL_CHART:
                return null;
            default:
                return assertUnreachable(
                    contentType,
                    'Unknown review content type',
                );
        }
    }

    private canVerify(
        user: SessionUser,
        context: ProjectContext,
        contentType: ContentReviewContentType,
    ): boolean {
        if (
            ContentReviewRequestService.toVerifiableContentType(contentType) ===
            null
        ) {
            return false;
        }
        return this.createAuditedAbility(user).can(
            'manage',
            subject('ContentVerification', {
                organizationUuid: context.organizationUuid,
                projectUuid: context.projectUuid,
                metadata: { projectUuid: context.projectUuid },
            }),
        );
    }

    private async resolveReviewerPrincipals({
        settings,
        organizationUuid,
        projectUuid,
        reviewSpaceUuid,
        requesterUuid,
    }: {
        settings: ContentReviewSettings;
        organizationUuid: string;
        projectUuid: string;
        reviewSpaceUuid: string;
        requesterUuid: string;
    }): Promise<DirectAccessPrincipalRef[]> {
        if (settings.reviewerGroupUuid !== null) {
            return [
                {
                    type: DirectAccessPrincipalType.GROUP,
                    uuid: settings.reviewerGroupUuid,
                },
            ];
        }
        const reviewerUserUuids = await resolveSpaceReviewerUserUuids({
            spacePermissionService: this.spacePermissionService,
            directAccessModel: this.directAccessModel,
            organizationUuid,
            projectUuid,
            spaceUuid: reviewSpaceUuid,
            requesterUuid,
        });
        return reviewerUserUuids.map((uuid) => ({
            type: DirectAccessPrincipalType.USER,
            uuid,
        }));
    }

    private async grantReviewerAccess(
        moveSet: ContentReviewMovedItem[],
        principals: DirectAccessPrincipalRef[],
        organizationUuid: string,
        requesterUuid: string,
    ): Promise<ContentReviewGrantedPrincipal[]> {
        const granted: ContentReviewGrantedPrincipal[] = [];
        try {
            for (const item of moveSet) {
                const resourceType = toDirectAccessResourceType(
                    item.contentType,
                );
                for (const principal of principals) {
                    // Sequential on purpose: each grant locks the owner chain
                    // eslint-disable-next-line no-await-in-loop
                    await this.directAccessModel.upsertAccess({
                        resourceType,
                        resourceUuid: item.contentUuid,
                        principal,
                        role: SpaceMemberRole.VIEWER,
                        organizationUuid,
                        grantedByUserUuid: requesterUuid,
                    });
                    granted.push({
                        resourceType,
                        resourceUuid: item.contentUuid,
                        principal,
                    });
                }
            }
        } catch (error) {
            await this.revokeGrants(granted, organizationUuid);
            throw error;
        }
        return granted;
    }

    private async revokeGrants(
        grants: ContentReviewGrantedPrincipal[],
        organizationUuid: string,
    ): Promise<void> {
        for (const grant of grants) {
            // eslint-disable-next-line no-await-in-loop
            await this.directAccessModel.revokeAccess({
                resourceType: grant.resourceType,
                resourceUuid: grant.resourceUuid,
                principal: grant.principal,
                organizationUuid,
            });
        }
    }

    private async releaseRequestGrants(
        request: ContentReviewRequest,
        organizationUuid: string,
    ): Promise<void> {
        await this.revokeGrants(request.grantedPrincipals, organizationUuid);
        await this.contentReviewRequestModel.clearGrantedPrincipals(
            request.uuid,
        );
    }

    private async lookupContent(
        requests: ContentReviewRequest[],
    ): Promise<ContentLookups> {
        const uuidsOf = (contentType: ContentReviewContentType) =>
            requests
                .filter((r) => r.contentType === contentType)
                .map((r) => r.contentUuid);
        const chartUuids = uuidsOf(ContentReviewContentType.CHART);
        const sqlChartUuids = uuidsOf(ContentReviewContentType.SQL_CHART);
        const dashboardUuids = uuidsOf(ContentReviewContentType.DASHBOARD);
        const documentUuids = uuidsOf(ContentReviewContentType.DOCUMENT);
        const spaceUuids = [
            ...new Set(
                requests.flatMap((r) =>
                    r.targetSpaceUuid === null
                        ? [r.sourceSpaceUuid]
                        : [r.sourceSpaceUuid, r.targetSpaceUuid],
                ),
            ),
        ];
        const [charts, sqlCharts, dashboards, documents, spaces] =
            await Promise.all([
                this.contentReviewRequestModel.findChartLocations(chartUuids),
                this.contentReviewRequestModel.findSqlChartLocations(
                    sqlChartUuids,
                ),
                this.contentReviewRequestModel.findDashboardLocations(
                    dashboardUuids,
                ),
                this.contentReviewRequestModel.findDocumentLocations(
                    documentUuids,
                ),
                this.contentReviewRequestModel.findSpaceInfo(spaceUuids),
            ]);
        return {
            locations: new Map(
                [...charts, ...sqlCharts, ...dashboards, ...documents].map(
                    (location) => [location.uuid, location],
                ),
            ),
            spaces,
        };
    }

    private static toListItem(
        request: ContentReviewRequest,
        lookups: ContentLookups,
    ): ContentReviewRequestListItem {
        const location = lookups.locations.get(request.contentUuid);
        return {
            ...request,
            content:
                location === undefined || location.deleted
                    ? null
                    : { name: location.name, slug: location.slug },
            sourceSpaceName:
                lookups.spaces.get(request.sourceSpaceUuid)?.name ?? null,
            targetSpaceName:
                request.targetSpaceUuid === null
                    ? null
                    : (lookups.spaces.get(request.targetSpaceUuid)?.name ??
                      null),
        };
    }

    private async toDetail(
        user: SessionUser,
        context: ProjectContext,
        request: ContentReviewRequest,
        settings: ContentReviewSettings,
    ): Promise<ContentReviewRequestDetail> {
        const [lookups, canReview] = await Promise.all([
            this.lookupContent([request]),
            this.canReview(user, request, settings, context.organizationUuid),
        ]);
        const item = ContentReviewRequestService.toListItem(request, lookups);
        const moveSet =
            request.status === ContentReviewRequestStatus.PENDING &&
            item.content !== null
                ? (await this.computeMoveSet(request)).items
                : request.movedContent;
        return {
            ...item,
            moveSet,
            canReview,
            canVerify: this.canVerify(user, context, request.contentType),
            verifyByDefault: settings.verifyOnApproveDefault,
        };
    }

    // Approval moves content into the target with the reviewer's rights, so it
    // has to be a shared space in this project the requester can see
    private async getTargetSpace(
        user: SessionUser,
        context: ProjectContext,
        targetSpaceUuid: string,
    ): Promise<ContentReviewSpaceInfo> {
        const targetSpace = await this.getSpaceInfo(targetSpaceUuid);
        if (
            targetSpace.projectUuid !== context.projectUuid ||
            (await this.findPersonalSpaceRootUuid(
                targetSpace.uuid,
                context.projectUuid,
            )) !== null ||
            (await this.isPersonalSpacesParent(targetSpace, context))
        ) {
            throw new ParameterError(
                'Choose a shared space in this project as the target',
            );
        }
        if (
            !(await this.spacePermissionService.can(
                'view',
                user,
                targetSpace.uuid,
            ))
        ) {
            throw new ForbiddenError(
                'You do not have access to the target space',
            );
        }
        return targetSpace;
    }

    async submit(
        user: SessionUser,
        projectUuid: string,
        body: CreateContentReviewRequestBody,
    ): Promise<ContentReviewRequestDetail> {
        const context = await this.getProjectContext(user, projectUuid);

        const content = await this.getContentLocation(
            body.contentType,
            body.contentUuid,
        );
        if (content.spaceUuid === null) {
            throw new ParameterError(
                'Content saved inside a dashboard is reviewed with that dashboard',
            );
        }
        // Documents are feature-flagged; this also checks the requester's access
        if (body.contentType === ContentReviewContentType.DOCUMENT) {
            await this.documentService.get(
                fromSession(user),
                projectUuid,
                body.contentUuid,
            );
        }
        const contentSpace = await this.getSpaceInfo(content.spaceUuid);
        if (
            contentSpace.projectUuid !== projectUuid ||
            (await this.isPersonalSpacesParent(contentSpace, context))
        ) {
            throw new NotFoundError('Content not found');
        }

        const personalRootUuid = await this.findPersonalSpaceRootUuid(
            content.spaceUuid,
            projectUuid,
        );
        const requestType = getSubmittedRequestType(
            personalRootUuid !== null,
            body.targetSpaceUuid !== undefined,
        );
        // Personal content moves out of the whole personal tree; shared
        // content is reviewed from the space it sits in
        const sourceSpaceUuid = personalRootUuid ?? content.spaceUuid;
        let targetSpace: ContentReviewSpaceInfo | null;
        switch (requestType) {
            case ContentReviewRequestType.PROMOTE: {
                // Admins can edit every personal space, but only its owner
                // asks to publish what is in it
                const personalSpace = await this.spaceModel.findPersonalSpace(
                    projectUuid,
                    user.userId,
                );
                if (personalSpace?.uuid !== personalRootUuid) {
                    throw new ForbiddenError(
                        'Only the owner of a personal space can request a review for its content',
                    );
                }
                if (body.targetSpaceUuid === undefined) {
                    throw new ParameterError(
                        'Choose a shared space in this project to move this content into',
                    );
                }
                targetSpace = await this.getTargetSpace(
                    user,
                    context,
                    body.targetSpaceUuid,
                );
                break;
            }
            case ContentReviewRequestType.VERIFY_IN_PLACE:
            case ContentReviewRequestType.VERIFY_AND_MOVE: {
                // Approving shared-space content is its verification
                if (
                    ContentReviewRequestService.toVerifiableContentType(
                        body.contentType,
                    ) === null
                ) {
                    throw new ParameterError(
                        'SQL charts cannot be verified yet',
                    );
                }
                if (body.targetSpaceUuid === undefined) {
                    targetSpace = null;
                    break;
                }
                if (body.targetSpaceUuid === content.spaceUuid) {
                    throw new ParameterError(
                        'This content is already in that space. Leave the target out to verify it where it is',
                    );
                }
                targetSpace = await this.getTargetSpace(
                    user,
                    context,
                    body.targetSpaceUuid,
                );
                break;
            }
            default:
                return assertUnreachable(
                    requestType,
                    'Unknown review request type',
                );
        }
        const reviewSpaceUuid = targetSpace?.uuid ?? content.spaceUuid;

        const { items: moveSet, sourceSpaceUuids } = await this.computeMoveSet({
            contentType: body.contentType,
            contentUuid: body.contentUuid,
            requestType,
            sourceSpaceUuid,
        });
        // Approval moves and verifies without re-checking source access, so
        // only content the requester could edit themselves may be submitted.
        // Nested spaces can stop inheriting, so owning the root isn't enough.
        if (
            !(await this.spacePermissionService.can(
                'update',
                user,
                sourceSpaceUuids,
            ))
        ) {
            throw new ForbiddenError(
                'You can only request a review for content you can edit',
            );
        }
        // Reviewers get read access to what they are asked to look at
        const reviewedItems: ContentReviewMovedItem[] =
            moveSet.length > 0
                ? moveSet
                : [
                      {
                          contentType: body.contentType,
                          contentUuid: content.uuid,
                          name: content.name,
                      },
                  ];
        const pendingByType = await Promise.all(
            Object.values(ContentReviewContentType).map((contentType) =>
                this.contentReviewRequestModel.findPendingByContentUuids(
                    contentType,
                    reviewedItems
                        .filter((i) => i.contentType === contentType)
                        .map((i) => i.contentUuid),
                ),
            ),
        );
        if (pendingByType.some((pending) => pending.size > 0)) {
            throw new ConflictError(
                'This content is already waiting for review',
            );
        }

        const similarContent = await this.findSimilarContentWithAi(
            user,
            projectUuid,
            {
                contentType: body.contentType,
                name: content.name,
                excludeContentUuid: content.uuid,
            },
            true,
        );
        const settings = await this.contentReviewSettingsModel.get(projectUuid);
        const principals = await this.resolveReviewerPrincipals({
            settings,
            organizationUuid: context.organizationUuid,
            projectUuid,
            reviewSpaceUuid,
            requesterUuid: user.userUuid,
        });
        // In place, reviewers can already edit the space the content sits in,
        // so nobody gets temporary access. Reviewers of a target space may not
        // see where the content is now, so they get read access until the
        // decision.
        const grantedPrincipals =
            requestType === ContentReviewRequestType.VERIFY_IN_PLACE
                ? []
                : await this.grantReviewerAccess(
                      reviewedItems,
                      principals,
                      context.organizationUuid,
                      user.userUuid,
                  );

        let request: ContentReviewRequest;
        try {
            request = await this.contentReviewRequestModel.create({
                projectUuid,
                contentType: body.contentType,
                contentUuid: body.contentUuid,
                requestType,
                sourceSpaceUuid,
                targetSpaceUuid: targetSpace?.uuid ?? null,
                requestedByUserUuid: user.userUuid,
                requestNote: body.note,
                similarContent,
                grantedPrincipals,
            });
        } catch (error) {
            await this.revokeGrants(
                grantedPrincipals,
                context.organizationUuid,
            );
            throw error;
        }

        this.analytics.track({
            event: 'content_review_request.submitted',
            userId: user.userUuid,
            properties: {
                organizationId: context.organizationUuid,
                projectId: projectUuid,
                contentType: body.contentType,
                contentId: body.contentUuid,
                targetSpaceId: targetSpace?.uuid ?? null,
                sourceSpaceType: toSourceSpaceType(requestType),
                requestType,
                routedTo:
                    settings.reviewerGroupUuid === null
                        ? 'space_editors'
                        : 'group',
                reviewerCount: principals.length,
                movedItemCount: moveSet.length,
                similarContentShown: similarContent.filter((item) =>
                    body.similarContent.some(
                        (shown) =>
                            shown.contentType === item.contentType &&
                            shown.contentUuid === item.contentUuid,
                    ),
                ).length,
            },
        });

        const detail = await this.toDetail(user, context, request, settings);
        await this.notify(() =>
            this.contentReviewNotificationService.notifySubmitted({
                item: detail,
                settings,
                organizationUuid: context.organizationUuid,
            }),
        );
        return detail;
    }

    // A failed notification must not fail the request itself
    private async notify(send: () => Promise<void>): Promise<void> {
        try {
            await send();
        } catch (error) {
            Logger.error(
                `Content review notification failed: ${getErrorMessage(error)}`,
            );
        }
    }

    async list(
        user: SessionUser,
        projectUuid: string,
        filters: {
            view: ContentReviewRequestView;
            status: ContentReviewRequestStatus | null;
        },
        paginateArgs: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<ContentReviewRequestListItem[]>> {
        const context = await this.getProjectContext(user, projectUuid);
        const settings = await this.contentReviewSettingsModel.get(projectUuid);

        let requests: ContentReviewRequest[];
        switch (filters.view) {
            case ContentReviewRequestView.MINE: {
                const { data } = await this.contentReviewRequestModel.list({
                    projectUuid,
                    status: filters.status,
                    requestedByUserUuid: user.userUuid,
                    targetSpaceUuids: null,
                });
                requests = data;
                break;
            }
            case ContentReviewRequestView.TO_REVIEW: {
                const { data } = await this.contentReviewRequestModel.list({
                    projectUuid,
                    status: filters.status,
                    requestedByUserUuid: null,
                    targetSpaceUuids: null,
                });
                requests = await this.filterReviewable(
                    user,
                    data,
                    settings,
                    context.organizationUuid,
                );
                break;
            }
            default:
                return assertUnreachable(
                    filters.view,
                    'Unknown review request view',
                );
        }

        const offset = (paginateArgs.page - 1) * paginateArgs.pageSize;
        const page = requests.slice(offset, offset + paginateArgs.pageSize);
        const lookups = await this.lookupContent(page);
        return {
            data: page.map((request) =>
                ContentReviewRequestService.toListItem(request, lookups),
            ),
            pagination: {
                ...paginateArgs,
                totalResults: requests.length,
                totalPageCount: Math.ceil(
                    requests.length / paginateArgs.pageSize,
                ),
            },
        };
    }

    private async filterReviewable(
        user: SessionUser,
        requests: ContentReviewRequest[],
        settings: ContentReviewSettings,
        organizationUuid: string,
    ): Promise<ContentReviewRequest[]> {
        const withReviewSpace = requests.flatMap((request) => {
            if (request.requestedBy.userUuid === user.userUuid) return [];
            const reviewSpaceUuid = getContentReviewSpaceUuid(request);
            return reviewSpaceUuid === null
                ? []
                : [{ request, reviewSpaceUuid }];
        });
        if (withReviewSpace.length === 0) return [];
        if (
            settings.reviewerGroupUuid !== null &&
            !(await this.isReviewerGroupMember(
                user,
                settings,
                organizationUuid,
            ))
        ) {
            return [];
        }
        const updatable = new Set(
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'update',
                user,
                [...new Set(withReviewSpace.map((r) => r.reviewSpaceUuid))],
            ),
        );
        return withReviewSpace
            .filter((r) => updatable.has(r.reviewSpaceUuid))
            .map((r) => r.request);
    }

    async get(
        user: SessionUser,
        projectUuid: string,
        requestUuid: string,
    ): Promise<ContentReviewRequestDetail> {
        const context = await this.getProjectContext(user, projectUuid);
        const request =
            await this.contentReviewRequestModel.getByUuid(requestUuid);
        if (request.projectUuid !== projectUuid) {
            throw new NotFoundError('Review request not found');
        }
        const settings = await this.contentReviewSettingsModel.get(projectUuid);
        const detail = await this.toDetail(user, context, request, settings);
        if (
            request.requestedBy.userUuid !== user.userUuid &&
            !detail.canReview
        ) {
            throw new ForbiddenError(
                'You do not have permission to view this review request',
            );
        }
        return detail;
    }

    // For headers and badges: the open request on an item, if the caller
    // may see it
    async findPendingForContent(
        user: SessionUser,
        projectUuid: string,
        contentType: ContentReviewContentType,
        contentUuid: string,
    ): Promise<ContentReviewRequest | null> {
        const context = await this.getProjectContext(user, projectUuid);
        const request =
            await this.contentReviewRequestModel.findPendingByContent(
                contentType,
                contentUuid,
            );
        if (request === null || request.projectUuid !== projectUuid) {
            return null;
        }
        if (request.requestedBy.userUuid === user.userUuid) return request;
        const settings = await this.contentReviewSettingsModel.get(projectUuid);
        return (await this.canReview(
            user,
            request,
            settings,
            context.organizationUuid,
        ))
            ? request
            : null;
    }

    async approve(
        user: SessionUser,
        projectUuid: string,
        requestUuid: string,
        body: ApproveContentReviewRequestBody,
    ): Promise<ContentReviewRequestDetail> {
        const context = await this.getProjectContext(user, projectUuid);
        const request = await this.getPendingRequest(projectUuid, requestUuid);
        const settings = await this.contentReviewSettingsModel.get(projectUuid);
        if (
            !(await this.canReview(
                user,
                request,
                settings,
                context.organizationUuid,
            ))
        ) {
            throw new ForbiddenError(
                'You do not have permission to review this request',
            );
        }
        // Approving shared-space content is its verification, so it has to
        // verify
        if (isVerificationReviewRequest(request.requestType) && !body.verify) {
            throw new ParameterError(
                request.requestType === ContentReviewRequestType.VERIFY_AND_MOVE
                    ? 'Approving this request verifies the content and moves it'
                    : 'Approving this request verifies the content where it is',
            );
        }
        if (
            body.verify &&
            !this.canVerify(user, context, request.contentType)
        ) {
            throw new ForbiddenError(
                'You do not have permission to verify content',
            );
        }
        const { targetSpaceUuid } = request;
        if (
            request.requestType !== ContentReviewRequestType.VERIFY_IN_PLACE &&
            targetSpaceUuid === null
        ) {
            throw new ConflictError('The target space no longer exists');
        }

        const { items: moveSet, sourceSpaceUuids } =
            await this.computeMoveSet(request);
        // The requester's edit rights were checked where the content was, and
        // reviewers were asked about it there, not wherever it has gone since
        if (
            isVerificationReviewRequest(request.requestType) &&
            !sourceSpaceUuids.includes(request.sourceSpaceUuid)
        ) {
            throw new ConflictError(
                'The content has moved since this review was requested',
            );
        }
        // Access was checked above against the review space; the per-type move
        // would otherwise fail on a source space the reviewer cannot edit
        const approved = await this.contentReviewRequestModel.transaction(
            async (tx) => {
                if (targetSpaceUuid !== null) {
                    for (const item of moveSet) {
                        const moveArgs = {
                            projectUuid,
                            itemUuid: item.contentUuid,
                            targetSpaceUuid,
                        };
                        const moveOptions = {
                            tx,
                            checkForAccess: false,
                            trackEvent: true,
                        };
                        // eslint-disable-next-line no-await-in-loop
                        await this.moveItem(
                            user,
                            item.contentType,
                            moveArgs,
                            moveOptions,
                        );
                    }
                }
                return this.contentReviewRequestModel.approve(
                    request.uuid,
                    {
                        reviewedByUserUuid: user.userUuid,
                        reviewNote: body.note,
                        verifiedOnApprove: body.verify,
                        movedContent: moveSet,
                    },
                    { tx },
                );
            },
        );

        const verifiableType =
            ContentReviewRequestService.toVerifiableContentType(
                request.contentType,
            );
        if (body.verify && verifiableType !== null) {
            await this.contentVerificationModel.verify(
                verifiableType,
                request.contentUuid,
                projectUuid,
                user.userUuid,
            );
        }
        await this.releaseRequestGrants(request, context.organizationUuid);

        this.analytics.track({
            event: 'content_review_request.approved',
            userId: user.userUuid,
            properties: {
                organizationId: context.organizationUuid,
                projectId: projectUuid,
                contentType: request.contentType,
                contentId: request.contentUuid,
                targetSpaceId: targetSpaceUuid,
                sourceSpaceType: toSourceSpaceType(request.requestType),
                requestType: request.requestType,
                verified: body.verify,
                movedItemCount: moveSet.length,
                turnaroundSeconds: Math.round(
                    (Date.now() - request.createdAt.getTime()) / 1000,
                ),
            },
        });

        const detail = await this.toDetail(
            user,
            context,
            { ...approved, grantedPrincipals: [] },
            settings,
        );
        await this.notify(() =>
            this.contentReviewNotificationService.notifyDecided({
                item: detail,
                event: ContentReviewNotificationEvent.APPROVED,
                organizationUuid: context.organizationUuid,
                actorUserUuid: user.userUuid,
            }),
        );
        return detail;
    }

    async reject(
        user: SessionUser,
        projectUuid: string,
        requestUuid: string,
        body: RejectContentReviewRequestBody,
    ): Promise<ContentReviewRequestDetail> {
        const context = await this.getProjectContext(user, projectUuid);
        if (body.note.trim().length === 0) {
            throw new ParameterError(
                'Tell the requester why the request was rejected',
            );
        }
        const request = await this.getPendingRequest(projectUuid, requestUuid);
        const settings = await this.contentReviewSettingsModel.get(projectUuid);
        if (
            !(await this.canReview(
                user,
                request,
                settings,
                context.organizationUuid,
            ))
        ) {
            throw new ForbiddenError(
                'You do not have permission to review this request',
            );
        }

        const rejected = await this.contentReviewRequestModel.reject(
            request.uuid,
            {
                reviewedByUserUuid: user.userUuid,
                reviewNote: body.note,
            },
        );
        await this.releaseRequestGrants(request, context.organizationUuid);

        this.analytics.track({
            event: 'content_review_request.rejected',
            userId: user.userUuid,
            properties: {
                organizationId: context.organizationUuid,
                projectId: projectUuid,
                contentType: request.contentType,
                contentId: request.contentUuid,
                targetSpaceId: request.targetSpaceUuid,
                sourceSpaceType: toSourceSpaceType(request.requestType),
                requestType: request.requestType,
                turnaroundSeconds: Math.round(
                    (Date.now() - request.createdAt.getTime()) / 1000,
                ),
            },
        });

        const detail = await this.toDetail(
            user,
            context,
            { ...rejected, grantedPrincipals: [] },
            settings,
        );
        await this.notify(() =>
            this.contentReviewNotificationService.notifyDecided({
                item: detail,
                event: ContentReviewNotificationEvent.REJECTED,
                organizationUuid: context.organizationUuid,
                actorUserUuid: user.userUuid,
            }),
        );
        return detail;
    }

    async cancel(
        user: SessionUser,
        projectUuid: string,
        requestUuid: string,
    ): Promise<ContentReviewRequestDetail> {
        const context = await this.getProjectContext(user, projectUuid);
        const request = await this.getPendingRequest(projectUuid, requestUuid);
        if (request.requestedBy.userUuid !== user.userUuid) {
            throw new ForbiddenError(
                'Only the requester can cancel a review request',
            );
        }

        const cancelled = await this.contentReviewRequestModel.cancel(
            request.uuid,
        );
        await this.releaseRequestGrants(request, context.organizationUuid);

        this.analytics.track({
            event: 'content_review_request.cancelled',
            userId: user.userUuid,
            properties: {
                organizationId: context.organizationUuid,
                projectId: projectUuid,
                contentType: request.contentType,
                contentId: request.contentUuid,
                targetSpaceId: request.targetSpaceUuid,
                sourceSpaceType: toSourceSpaceType(request.requestType),
                requestType: request.requestType,
            },
        });

        const settings = await this.contentReviewSettingsModel.get(projectUuid);
        return this.toDetail(
            user,
            context,
            { ...cancelled, grantedPrincipals: [] },
            settings,
        );
    }

    /** @deprecated Retained only for GET /similar until its sunset. */
    async findSimilarContent(
        user: SessionUser,
        projectUuid: string,
        params: {
            contentType: ContentReviewContentType;
            name: string;
            excludeContentUuid: string | null;
        },
    ): Promise<ContentReviewSimilarContentItem[]> {
        const context = await this.getProjectContext(user, projectUuid);
        if (params.name.trim().length === 0) return [];
        const spaces =
            await this.spaceModel.getSpacesByProjectUuid(projectUuid);
        const accessibleSpaceUuids =
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'view',
                user,
                spaces.map((space) => space.uuid),
            );
        const candidates =
            await this.contentReviewRequestModel.findSimilarByName({
                projectUuid,
                contentType: params.contentType,
                name: params.name,
                excludeContentUuid: params.excludeContentUuid,
                accessibleSpaceUuids,
                limit: SIMILAR_CANDIDATE_LIMIT,
            });
        if (candidates.length === 0) return [];
        const visible = candidates;
        const verifiedByType = new Map<ContentReviewContentType, Set<string>>();
        await Promise.all(
            [...new Set(visible.map((c) => c.contentType))].map(
                async (candidateType) => {
                    const verifiableType =
                        ContentReviewRequestService.toVerifiableContentType(
                            candidateType,
                        );
                    if (verifiableType === null) return;
                    const verified =
                        await this.contentVerificationModel.getByContentUuids(
                            verifiableType,
                            visible
                                .filter((c) => c.contentType === candidateType)
                                .map((c) => c.uuid),
                        );
                    verifiedByType.set(candidateType, new Set(verified.keys()));
                },
            ),
        );
        const results = visible
            .map((c) => {
                const isVerified =
                    verifiedByType.get(c.contentType)?.has(c.uuid) ?? false;
                return {
                    contentType: c.contentType,
                    contentUuid: c.uuid,
                    name: c.name,
                    slug: c.slug,
                    spaceUuid: c.spaceUuid,
                    spaceName: c.spaceName,
                    isVerified,
                    score: c.score + (isVerified ? VERIFIED_SCORE_BOOST : 0),
                    matchReason: c.matchReason,
                };
            })
            .sort((a, b) => b.score - a.score)
            .slice(0, SIMILAR_RESULT_LIMIT);
        if (results.length > 0) {
            this.analytics.track({
                event: 'content_review_request.similar_content_found',
                userId: user.userUuid,
                properties: {
                    organizationId: context.organizationUuid,
                    projectId: projectUuid,
                    contentType: params.contentType,
                    contentId: params.excludeContentUuid,
                    matchCount: results.length,
                    verifiedMatchCount: results.filter((r) => r.isVerified)
                        .length,
                },
            });
        }
        return results;
    }

    async findSimilarContentWithAi(
        user: SessionUser,
        projectUuid: string,
        params: FindSimilarContentBody,
        cachedOnly = false,
    ): Promise<ContentReviewSimilarContentItem[]> {
        await this.getProjectContext(user, projectUuid);
        let { name } = params;
        if (
            params.contentType !== ContentReviewContentType.CHART ||
            (!params.chart && !params.excludeContentUuid) ||
            !(await this.aiService.isAmbientAiEnabled(user))
        )
            return [];

        // Saved source context comes from the server, with chart-level access.
        // Never accept a client's replacement query for a saved chart.
        let chart: ChartSimilarityContext | undefined = params.chart
            ? {
                  ...params.chart,
                  merge: params.chart.merge
                      ? normalizeSavedMergeDefinition(
                            params.chart.merge,
                            params.chart.metricQuery,
                        )
                      : params.chart.merge,
              }
            : undefined;
        if (params.excludeContentUuid) {
            const source = await this.savedChartService.get(
                params.excludeContentUuid,
                fromSession(user),
                { projectUuid },
            );
            chart = source;
            name = source.name;
        }
        if (!chart) return [];

        try {
            const spaces =
                await this.spaceModel.getSpacesByProjectUuid(projectUuid);
            const accessibleSpaceUuids =
                await this.spacePermissionService.getAccessibleSpaceUuids(
                    'view',
                    user,
                    spaces.map((space) => space.uuid),
                );
            const candidates =
                await this.contentReviewRequestModel.findChartSimilarityCandidates(
                    {
                        projectUuid,
                        chart,
                        excludeContentUuid: params.excludeContentUuid,
                        accessibleSpaceUuids,
                    },
                );
            if (candidates.length === 0) return [];
            const context = (
                value: ChartSimilarityContext,
            ): ChartSimilarityContext => ({
                metricQuery: value.metricQuery,
                parameters: value.parameters,
                merge: value.merge,
            });
            const definitions =
                await this.savedChartModel.getSimilarityContexts({
                    projectUuid,
                    uuids: candidates.map((candidate) => candidate.uuid),
                });
            const visible = candidates.flatMap((candidate) => {
                const saved = definitions.find(
                    (definition) => definition.uuid === candidate.uuid,
                );
                // Recheck location after retrieval, including moves during the request.
                if (
                    saved === undefined ||
                    saved.spaceUuid !== candidate.spaceUuid ||
                    !accessibleSpaceUuids.includes(saved.spaceUuid)
                )
                    return [];
                return [
                    {
                        ...context(saved),
                        uuid: candidate.uuid,
                        name: saved.name,
                    },
                ];
            });
            if (visible.length === 0) return [];
            const matches = await this.aiService.compareCharts(
                user,
                projectUuid,
                {
                    source: { ...context(chart), name },
                    candidates: visible,
                },
                cachedOnly,
            );
            if (matches === undefined) return [];
            const verified =
                await this.contentVerificationModel.getByContentUuids(
                    ContentType.CHART,
                    visible.map((candidate) => candidate.uuid),
                );
            return matches.flatMap((match) => {
                const candidate = candidates.find((c) => c.uuid === match.uuid);
                if (
                    !candidate ||
                    !visible.some((c) => c.uuid === match.uuid) ||
                    match.relationship === 'unrelated'
                )
                    return [];
                return [
                    {
                        contentType: candidate.contentType,
                        slug: candidate.slug,
                        spaceUuid: candidate.spaceUuid,
                        spaceName: candidate.spaceName,
                        name: visible.find((c) => c.uuid === candidate.uuid)!
                            .name,
                        contentUuid: candidate.uuid,
                        isVerified: verified.has(candidate.uuid),
                        score:
                            match.relationship === 'potential_duplicate'
                                ? 100
                                : 75,
                        matchReason: match.relationship,
                        explanation: match.explanation,
                    },
                ];
            });
        } catch (error) {
            // Ambient AI is advisory. Provider failures must not prevent saving
            // or submitting a review. Omit suggestions when the check fails.
            if (error instanceof Error && error.name === 'KnexTimeoutError') {
                this.logger.warn(
                    `Chart similarity lookup timed out for project ${projectUuid}`,
                );
            } else {
                this.logger.debug(
                    `Chart similarity AI unavailable: ${getErrorMessage(error)}`,
                );
            }
            return [];
        }
    }

    private assertCanManageSettings(
        user: SessionUser,
        context: ProjectContext,
    ): void {
        if (
            this.createAuditedAbility(user).cannot(
                'manage',
                subject('Project', {
                    organizationUuid: context.organizationUuid,
                    projectUuid: context.projectUuid,
                    metadata: { projectUuid: context.projectUuid },
                }),
            )
        ) {
            throw new ForbiddenError(
                'You do not have permission to manage review settings',
            );
        }
    }

    async getSettings(
        user: SessionUser,
        projectUuid: string,
    ): Promise<ContentReviewSettings> {
        await this.getProjectContext(user, projectUuid);
        return this.contentReviewSettingsModel.get(projectUuid);
    }

    async updateSettings(
        user: SessionUser,
        projectUuid: string,
        update: UpdateContentReviewSettings,
    ): Promise<ContentReviewSettings> {
        const context = await this.getProjectContext(user, projectUuid);
        this.assertCanManageSettings(user, context);
        if (
            update.reviewerGroupUuid !== undefined &&
            update.reviewerGroupUuid !== null
        ) {
            const group = await this.groupsModel.getGroup(
                update.reviewerGroupUuid,
            );
            if (group.organizationUuid !== context.organizationUuid) {
                throw new NotFoundError('Group not found');
            }
        }
        const settings = await this.contentReviewSettingsModel.upsert(
            projectUuid,
            update,
        );
        this.analytics.track({
            event: 'content_review_settings.updated',
            userId: user.userUuid,
            properties: {
                organizationId: context.organizationUuid,
                projectId: projectUuid,
                routedTo:
                    settings.reviewerGroupUuid === null
                        ? 'space_editors'
                        : 'group',
                verifyOnApproveDefault: settings.verifyOnApproveDefault,
                slackNotificationsEnabled: settings.slackChannelId !== null,
            },
        });
        return settings;
    }
}
