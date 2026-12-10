import { Ability, type RawRuleOf } from '@casl/ability';
import {
    ContentReviewContentType,
    ContentReviewRequestStatus,
    ContentReviewRequestType,
    ContentReviewRequestView,
    ContentType,
    DashboardTileTypes,
    DEFAULT_USER_SPACES_PARENT_NAME,
    DirectAccessPrincipalType,
    DirectAccessResourceType,
    ForbiddenError,
    MergeJoinType,
    OrganizationMemberRole,
    SpaceMemberRole,
    type ChartSimilarityContext,
    type ContentReviewRequest,
    type ContentReviewSettings,
    type PossibleAbilities,
    type SessionUser,
} from '@lightdash/common';
import { type LightdashAnalytics } from '../../../analytics/LightdashAnalytics';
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
import { type DashboardService } from '../../../services/DashboardService/DashboardService';
import { type DirectAccessFeatureGate } from '../../../services/DirectAccess/DirectAccessFeatureGate';
import { type DocumentService } from '../../../services/DocumentService/DocumentService';
import { type SavedChartService } from '../../../services/SavedChartsService/SavedChartService';
import { type SavedSqlService } from '../../../services/SavedSqlService/SavedSqlService';
import { type SpacePermissionService } from '../../../services/SpaceService/SpacePermissionService';
import { type AiService } from '../AiService/AiService';
import { type ContentReviewNotificationService } from '../ContentReviewNotificationService/ContentReviewNotificationService';
import { ContentReviewRequestService } from './ContentReviewRequestService';

const ORG = 'org-uuid';
const PROJECT = 'project-uuid';
const PERSONAL_SPACE = 'personal-space-uuid';
const SHARED_SPACE = 'shared-space-uuid';
const VERIFIED_SPACE = 'verified-space-uuid';
const NESTED_PERSONAL_SPACE = 'nested-personal-space-uuid';
const CHART = 'chart-uuid';
const REQUESTER = 'requester-uuid';
const REVIEWER = 'reviewer-uuid';

const buildUser = (
    userUuid: string,
    rules: RawRuleOf<Ability<PossibleAbilities>>[] = [],
): SessionUser => ({
    userUuid,
    email: `${userUuid}@test.com`,
    firstName: 'Test',
    lastName: 'User',
    organizationUuid: ORG,
    organizationName: 'Test Org',
    organizationCreatedAt: new Date(),
    isTrackingAnonymized: false,
    isMarketingOptedIn: false,
    avatarUrl: null,
    avatarGradient: null,
    timezone: null,
    isSetupComplete: true,
    userId: 1,
    role: OrganizationMemberRole.EDITOR,
    ability: new Ability<PossibleAbilities>([
        { subject: 'Project', action: 'view' },
        ...rules,
    ]),
    isActive: true,
    abilityRules: [],
    createdAt: new Date(),
    updatedAt: new Date(),
});

const requester = buildUser(REQUESTER);
const reviewer = buildUser(REVIEWER);
const verifier = buildUser(REVIEWER, [
    { subject: 'ContentVerification', action: 'manage' },
]);

const chartLocation: ContentReviewContentLocation = {
    uuid: CHART,
    name: 'Weekly revenue',
    slug: 'weekly-revenue',
    spaceUuid: PERSONAL_SPACE,
    dashboardUuid: null,
    deleted: false,
};

const spaces = new Map<string, ContentReviewSpaceInfo>([
    [
        PERSONAL_SPACE,
        {
            uuid: PERSONAL_SPACE,
            name: 'Personal',
            projectUuid: PROJECT,
            isDefaultUserSpace: true,
            deleted: false,
        },
    ],
    [
        SHARED_SPACE,
        {
            uuid: SHARED_SPACE,
            name: 'Finance',
            projectUuid: PROJECT,
            isDefaultUserSpace: false,
            deleted: false,
        },
    ],
    [
        VERIFIED_SPACE,
        {
            uuid: VERIFIED_SPACE,
            name: 'Finance verified',
            projectUuid: PROJECT,
            isDefaultUserSpace: false,
            deleted: false,
        },
    ],
    [
        NESTED_PERSONAL_SPACE,
        {
            uuid: NESTED_PERSONAL_SPACE,
            name: 'Drafts',
            projectUuid: PROJECT,
            isDefaultUserSpace: false,
            deleted: false,
        },
    ],
]);

const defaultSettings: ContentReviewSettings = {
    projectUuid: PROJECT,
    reviewerGroupUuid: null,
    verifyOnApproveDefault: true,
    slackChannelId: null,
};

const pendingRequest: ContentReviewRequest = {
    uuid: 'request-uuid',
    projectUuid: PROJECT,
    contentType: ContentReviewContentType.CHART,
    contentUuid: CHART,
    requestType: ContentReviewRequestType.PROMOTE,
    sourceSpaceUuid: PERSONAL_SPACE,
    targetSpaceUuid: SHARED_SPACE,
    requestedBy: { userUuid: REQUESTER, firstName: 'Test', lastName: 'User' },
    requestNote: null,
    similarContent: [],
    status: ContentReviewRequestStatus.PENDING,
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
    verifiedOnApprove: null,
    movedContent: [],
    grantedPrincipals: [
        {
            resourceType: DirectAccessResourceType.CHART,
            resourceUuid: CHART,
            principal: { type: DirectAccessPrincipalType.USER, uuid: REVIEWER },
        },
    ],
    createdAt: new Date('2026-09-01T10:00:00Z'),
    updatedAt: new Date('2026-09-01T10:00:00Z'),
};

let dashboardModelMock: { getByIdOrSlug: ReturnType<typeof vi.fn> };

const buildService = () => {
    const contentReviewRequestModel = {
        findSimilarByName: vi.fn().mockResolvedValue([]),
        findChartSimilarityCandidates: vi.fn().mockResolvedValue([]),
        findChartLocations: vi.fn().mockResolvedValue([chartLocation]),
        findDashboardLocations: vi.fn().mockResolvedValue([]),
        findSqlChartLocations: vi.fn().mockResolvedValue([]),
        findDocumentLocations: vi.fn().mockResolvedValue([]),
        findSpaceInfo: vi.fn().mockResolvedValue(spaces),
        findPendingByContentUuids: vi.fn().mockResolvedValue(new Map()),
        findPendingByContent: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(pendingRequest),
        getByUuid: vi.fn().mockResolvedValue(pendingRequest),
        list: vi.fn().mockResolvedValue({ data: [pendingRequest] }),
        approve: vi.fn().mockResolvedValue({
            ...pendingRequest,
            status: ContentReviewRequestStatus.APPROVED,
        }),
        reject: vi.fn().mockResolvedValue({
            ...pendingRequest,
            status: ContentReviewRequestStatus.REJECTED,
        }),
        cancel: vi.fn().mockResolvedValue({
            ...pendingRequest,
            status: ContentReviewRequestStatus.CANCELLED,
        }),
        clearGrantedPrincipals: vi.fn().mockResolvedValue(undefined),
        transaction: vi.fn(
            async (callback: (tx: unknown) => Promise<unknown>) =>
                callback('tx'),
        ),
    };
    const contentReviewSettingsModel = {
        get: vi.fn().mockResolvedValue(defaultSettings),
        upsert: vi.fn(),
    };
    const contentVerificationModel = {
        getByContentUuids: vi.fn().mockResolvedValue(new Map()),
        verify: vi.fn().mockResolvedValue(undefined),
    };
    const dashboardModel = { getByIdOrSlug: vi.fn() };
    dashboardModelMock = dashboardModel;
    const dashboardService = { moveToSpace: vi.fn() };
    const directAccessFeatureGate = {
        isEnabledForUser: vi.fn().mockResolvedValue(true),
    };
    const directAccessModel = {
        listUsers: vi
            .fn()
            .mockResolvedValue([
                { userUuid: REVIEWER },
                { userUuid: 'viewer-uuid' },
                { userUuid: REQUESTER },
            ]),
        upsertAccess: vi.fn().mockResolvedValue({}),
        revokeAccess: vi.fn().mockResolvedValue({}),
    };
    const documentService = {
        get: vi.fn(),
        moveApprovedToSpace: vi.fn().mockResolvedValue(undefined),
    };
    const groupsModel = {
        findUserInGroups: vi.fn().mockResolvedValue([]),
        getGroup: vi.fn(),
    };
    const projectModel = {
        getSummary: vi.fn().mockResolvedValue({ organizationUuid: ORG }),
        getProjectsWithDefaultUserSpaces: vi.fn().mockResolvedValue([]),
    };
    const aiService = {
        isAmbientAiEnabled: vi.fn().mockResolvedValue(true),
        compareCharts: vi.fn().mockResolvedValue(undefined),
    };
    const savedChartModel = { getSimilarityContexts: vi.fn() };
    const savedChartService = {
        get: vi.fn().mockResolvedValue({ name: chartLocation.name }),
        moveToSpace: vi.fn().mockResolvedValue(undefined),
    };
    const savedSqlService = {
        moveToSpace: vi.fn().mockResolvedValue(undefined),
    };
    const spaceModel = {
        getSpacesByProjectUuid: vi
            .fn()
            .mockResolvedValue([
                { uuid: SHARED_SPACE },
                { uuid: PERSONAL_SPACE },
            ]),
        findPersonalSpace: vi.fn().mockResolvedValue({
            uuid: PERSONAL_SPACE,
            name: 'Personal',
            slug: 'personal',
        }),
        getDescendantSpaceUuids: vi
            .fn()
            .mockResolvedValue([NESTED_PERSONAL_SPACE]),
        getSpaceBreadcrumbs: vi.fn(async (spaceUuid: string) =>
            spaceUuid === NESTED_PERSONAL_SPACE
                ? [{ uuid: PERSONAL_SPACE }, { uuid: NESTED_PERSONAL_SPACE }]
                : [{ uuid: spaceUuid }],
        ),
    };
    const spacePermissionService = {
        can: vi.fn().mockResolvedValue(true),
        getAccessibleSpaceUuids: vi.fn().mockResolvedValue([SHARED_SPACE]),
        getPaginatedSpaceAccess: vi.fn().mockResolvedValue({
            data: [
                { userUuid: REVIEWER, role: SpaceMemberRole.EDITOR },
                { userUuid: 'viewer-uuid', role: SpaceMemberRole.VIEWER },
                { userUuid: REQUESTER, role: SpaceMemberRole.ADMIN },
            ],
        }),
    };
    const analytics = { track: vi.fn() };
    const contentReviewNotificationService = {
        notifySubmitted: vi.fn().mockResolvedValue(undefined),
        notifyDecided: vi.fn().mockResolvedValue(undefined),
    };

    const service = new ContentReviewRequestService({
        analytics: analytics as unknown as LightdashAnalytics,
        aiService: aiService as unknown as AiService,
        savedChartModel: savedChartModel as unknown as SavedChartModel,
        contentReviewNotificationService:
            contentReviewNotificationService as unknown as ContentReviewNotificationService,
        contentReviewRequestModel:
            contentReviewRequestModel as unknown as ContentReviewRequestModel,
        contentReviewSettingsModel:
            contentReviewSettingsModel as unknown as ContentReviewSettingsModel,
        contentVerificationModel:
            contentVerificationModel as unknown as ContentVerificationModel,
        dashboardModel: dashboardModel as unknown as DashboardModel,
        dashboardService: dashboardService as unknown as DashboardService,
        directAccessFeatureGate:
            directAccessFeatureGate as unknown as DirectAccessFeatureGate,
        directAccessModel: directAccessModel as unknown as DirectAccessModel,
        documentService: documentService as unknown as DocumentService,
        groupsModel: groupsModel as unknown as GroupsModel,
        projectModel: projectModel as unknown as ProjectModel,
        savedChartService: savedChartService as unknown as SavedChartService,
        savedSqlService: savedSqlService as unknown as SavedSqlService,
        spaceModel: spaceModel as unknown as SpaceModel,
        spacePermissionService:
            spacePermissionService as unknown as SpacePermissionService,
    });

    return {
        service,
        aiService,
        savedChartModel,
        contentReviewRequestModel,
        savedSqlService,
        dashboardService,
        contentReviewSettingsModel,
        contentVerificationModel,
        directAccessFeatureGate,
        directAccessModel,
        documentService,
        groupsModel,
        projectModel,
        savedChartService,
        spaceModel,
        spacePermissionService,
        analytics,
        contentReviewNotificationService,
    };
};

const submitBody = {
    contentType: ContentReviewContentType.CHART as const,
    contentUuid: CHART,
    targetSpaceUuid: SHARED_SPACE,
    note: 'Useful for the weekly review',
    similarContent: [],
};

// Shared-space content is verified where it is, so the body names no target
const { targetSpaceUuid: _omittedTarget, ...verifyInPlaceBody } = submitBody;

const inPlaceRequest: ContentReviewRequest = {
    ...pendingRequest,
    requestType: ContentReviewRequestType.VERIFY_IN_PLACE,
    sourceSpaceUuid: SHARED_SPACE,
    targetSpaceUuid: null,
};

// Shared-space content that approval verifies and moves into another space
const verifyAndMoveBody = { ...submitBody, targetSpaceUuid: VERIFIED_SPACE };

const verifyAndMoveRequest: ContentReviewRequest = {
    ...pendingRequest,
    requestType: ContentReviewRequestType.VERIFY_AND_MOVE,
    sourceSpaceUuid: SHARED_SPACE,
    targetSpaceUuid: VERIFIED_SPACE,
};

describe('ContentReviewRequestService', () => {
    describe('submit', () => {
        test('grants viewer access to target-space editors and creates the request', async () => {
            const { service, directAccessModel, contentReviewRequestModel } =
                buildService();

            const detail = await service.submit(requester, PROJECT, submitBody);

            expect(directAccessModel.upsertAccess).toHaveBeenCalledTimes(1);
            expect(directAccessModel.upsertAccess).toHaveBeenCalledWith(
                expect.objectContaining({
                    resourceType: DirectAccessResourceType.CHART,
                    resourceUuid: CHART,
                    principal: {
                        type: DirectAccessPrincipalType.USER,
                        uuid: REVIEWER,
                    },
                    role: SpaceMemberRole.VIEWER,
                    grantedByUserUuid: REQUESTER,
                }),
            );
            expect(contentReviewRequestModel.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    contentUuid: CHART,
                    requestType: ContentReviewRequestType.PROMOTE,
                    sourceSpaceUuid: PERSONAL_SPACE,
                    targetSpaceUuid: SHARED_SPACE,
                    requestedByUserUuid: REQUESTER,
                    grantedPrincipals: [
                        expect.objectContaining({ resourceUuid: CHART }),
                    ],
                }),
            );
            expect(detail.content).toEqual({
                name: 'Weekly revenue',
                slug: 'weekly-revenue',
            });
            expect(detail.targetSpaceName).toBe('Finance');
        });

        test('tracks a promotion as a request from a personal space', async () => {
            const { service, analytics } = buildService();

            await service.submit(requester, PROJECT, submitBody);

            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'content_review_request.submitted',
                    properties: expect.objectContaining({
                        targetSpaceId: SHARED_SPACE,
                        sourceSpaceType: 'personal',
                        requestType: ContentReviewRequestType.PROMOTE,
                        movedItemCount: 1,
                    }),
                }),
            );
        });

        test('verifies shared-space content in place when the requester can edit its space', async () => {
            const {
                service,
                contentReviewRequestModel,
                directAccessModel,
                spacePermissionService,
                analytics,
                contentReviewNotificationService,
            } = buildService();
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
            ]);
            contentReviewRequestModel.create.mockResolvedValue(inPlaceRequest);

            const detail = await service.submit(
                requester,
                PROJECT,
                verifyInPlaceBody,
            );

            expect(spacePermissionService.can).toHaveBeenCalledWith(
                'update',
                requester,
                [SHARED_SPACE],
            );
            // Reviewers come from the content's own space, which they can
            // already open, so nobody is granted access
            expect(
                spacePermissionService.getPaginatedSpaceAccess,
            ).toHaveBeenCalledWith(SHARED_SPACE, {});
            expect(directAccessModel.upsertAccess).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    requestType: ContentReviewRequestType.VERIFY_IN_PLACE,
                    sourceSpaceUuid: SHARED_SPACE,
                    targetSpaceUuid: null,
                    grantedPrincipals: [],
                }),
            );
            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'content_review_request.submitted',
                    properties: expect.objectContaining({
                        targetSpaceId: null,
                        sourceSpaceType: 'shared',
                        requestType: ContentReviewRequestType.VERIFY_IN_PLACE,
                        movedItemCount: 0,
                    }),
                }),
            );
            expect(
                contentReviewNotificationService.notifySubmitted,
            ).toHaveBeenCalledOnce();
            expect(detail.targetSpaceUuid).toBeNull();
            expect(detail.sourceSpaceName).toBe('Finance');
            expect(detail.moveSet).toEqual([]);
        });

        test('rejects shared-space content the requester cannot edit', async () => {
            const {
                service,
                contentReviewRequestModel,
                spacePermissionService,
                directAccessModel,
            } = buildService();
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
            ]);
            spacePermissionService.can.mockImplementation(
                async (action: string) => action !== 'update',
            );

            await expect(
                service.submit(requester, PROJECT, verifyInPlaceBody),
            ).rejects.toThrow('content you can edit');
            expect(directAccessModel.upsertAccess).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
        });

        test('verifies and moves shared-space content into the target it names', async () => {
            const {
                service,
                contentReviewRequestModel,
                directAccessModel,
                spacePermissionService,
                analytics,
            } = buildService();
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
            ]);
            contentReviewRequestModel.create.mockResolvedValue(
                verifyAndMoveRequest,
            );

            const detail = await service.submit(
                requester,
                PROJECT,
                verifyAndMoveBody,
            );

            expect(spacePermissionService.can).toHaveBeenCalledWith(
                'update',
                requester,
                [SHARED_SPACE],
            );
            expect(spacePermissionService.can).toHaveBeenCalledWith(
                'view',
                requester,
                VERIFIED_SPACE,
            );
            // The target's editors review it and may not see where it is now,
            // so they get read access until the decision
            expect(
                spacePermissionService.getPaginatedSpaceAccess,
            ).toHaveBeenCalledWith(VERIFIED_SPACE, {});
            expect(directAccessModel.upsertAccess).toHaveBeenCalledWith(
                expect.objectContaining({
                    resourceUuid: CHART,
                    principal: {
                        type: DirectAccessPrincipalType.USER,
                        uuid: REVIEWER,
                    },
                    role: SpaceMemberRole.VIEWER,
                }),
            );
            expect(contentReviewRequestModel.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    requestType: ContentReviewRequestType.VERIFY_AND_MOVE,
                    sourceSpaceUuid: SHARED_SPACE,
                    targetSpaceUuid: VERIFIED_SPACE,
                    grantedPrincipals: [
                        expect.objectContaining({ resourceUuid: CHART }),
                    ],
                }),
            );
            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'content_review_request.submitted',
                    properties: expect.objectContaining({
                        targetSpaceId: VERIFIED_SPACE,
                        sourceSpaceType: 'shared',
                        requestType: ContentReviewRequestType.VERIFY_AND_MOVE,
                        movedItemCount: 1,
                    }),
                }),
            );
            expect(detail.sourceSpaceName).toBe('Finance');
            expect(detail.targetSpaceName).toBe('Finance verified');
        });

        test('rejects the space shared content already sits in as its target', async () => {
            const { service, contentReviewRequestModel, directAccessModel } =
                buildService();
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
            ]);

            await expect(
                service.submit(requester, PROJECT, {
                    ...submitBody,
                    targetSpaceUuid: SHARED_SPACE,
                }),
            ).rejects.toThrow('already in that space');
            expect(directAccessModel.upsertAccess).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
        });

        test('rejects a personal space as the target for shared-space content', async () => {
            const { service, contentReviewRequestModel, directAccessModel } =
                buildService();
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
            ]);

            await expect(
                service.submit(requester, PROJECT, {
                    ...submitBody,
                    targetSpaceUuid: PERSONAL_SPACE,
                }),
            ).rejects.toThrow(
                'Choose a shared space in this project as the target',
            );
            expect(directAccessModel.upsertAccess).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
        });

        test('rejects moving a shared-space SQL chart through a review', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.findSqlChartLocations.mockResolvedValue([
                {
                    ...chartLocation,
                    uuid: 'sql-chart-uuid',
                    spaceUuid: SHARED_SPACE,
                },
            ]);

            await expect(
                service.submit(requester, PROJECT, {
                    ...verifyAndMoveBody,
                    contentType: ContentReviewContentType.SQL_CHART,
                    contentUuid: 'sql-chart-uuid',
                }),
            ).rejects.toThrow('SQL charts cannot be verified');
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
        });

        test('rejects personal-space content without a target space', async () => {
            const { service, contentReviewRequestModel, directAccessModel } =
                buildService();

            await expect(
                service.submit(requester, PROJECT, verifyInPlaceBody),
            ).rejects.toThrow('Choose a shared space in this project to move');
            expect(directAccessModel.upsertAccess).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
        });

        test('rejects verifying a shared-space SQL chart in place', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.findSqlChartLocations.mockResolvedValue([
                {
                    ...chartLocation,
                    uuid: 'sql-chart-uuid',
                    spaceUuid: SHARED_SPACE,
                },
            ]);

            await expect(
                service.submit(requester, PROJECT, {
                    ...verifyInPlaceBody,
                    contentType: ContentReviewContentType.SQL_CHART,
                    contentUuid: 'sql-chart-uuid',
                }),
            ).rejects.toThrow('SQL charts cannot be verified');
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
        });

        test('only the owner of a personal space can ask to promote what is in it', async () => {
            const { service, contentReviewRequestModel, spaceModel } =
                buildService();
            // An admin browsing someone else's personal space
            spaceModel.findPersonalSpace.mockResolvedValue({
                uuid: 'admins-own-personal-space-uuid',
                name: 'Personal',
                slug: 'personal',
            });

            await expect(
                service.submit(requester, PROJECT, submitBody),
            ).rejects.toThrow('owner of a personal space');
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
        });

        test('rejects content whose space belongs to another project', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.findSpaceInfo.mockResolvedValue(
                new Map([
                    ...spaces,
                    [
                        PERSONAL_SPACE,
                        {
                            ...spaces.get(PERSONAL_SPACE)!,
                            projectUuid: 'other-project',
                        },
                    ],
                ]),
            );

            await expect(
                service.submit(requester, PROJECT, submitBody),
            ).rejects.toThrow('Content not found');
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
        });

        test('skips space admins who cannot receive a grant instead of failing the request', async () => {
            const {
                service,
                directAccessModel,
                spacePermissionService,
                contentReviewRequestModel,
            } = buildService();
            spacePermissionService.getPaginatedSpaceAccess.mockResolvedValue({
                data: [
                    { userUuid: REVIEWER, role: SpaceMemberRole.EDITOR },
                    {
                        userUuid: 'service-account-admin',
                        role: SpaceMemberRole.ADMIN,
                    },
                    { userUuid: REQUESTER, role: SpaceMemberRole.ADMIN },
                ],
            });

            await service.submit(requester, PROJECT, submitBody);

            expect(directAccessModel.listUsers).toHaveBeenCalledWith({
                organizationUuid: ORG,
                projectUuid: PROJECT,
            });
            expect(directAccessModel.upsertAccess).toHaveBeenCalledTimes(1);
            expect(directAccessModel.upsertAccess).toHaveBeenCalledWith(
                expect.objectContaining({
                    principal: {
                        type: DirectAccessPrincipalType.USER,
                        uuid: REVIEWER,
                    },
                }),
            );
            expect(contentReviewRequestModel.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    grantedPrincipals: [
                        expect.objectContaining({
                            principal: {
                                type: DirectAccessPrincipalType.USER,
                                uuid: REVIEWER,
                            },
                        }),
                    ],
                }),
            );
        });

        test('routes to the reviewer group when one is configured', async () => {
            const { service, directAccessModel, contentReviewSettingsModel } =
                buildService();
            contentReviewSettingsModel.get.mockResolvedValue({
                ...defaultSettings,
                reviewerGroupUuid: 'group-uuid',
            });

            await service.submit(requester, PROJECT, submitBody);

            expect(directAccessModel.upsertAccess).toHaveBeenCalledTimes(1);
            expect(directAccessModel.upsertAccess).toHaveBeenCalledWith(
                expect.objectContaining({
                    principal: {
                        type: DirectAccessPrincipalType.GROUP,
                        uuid: 'group-uuid',
                    },
                }),
            );
        });

        test('accepts content in a space nested under the requester personal space', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: NESTED_PERSONAL_SPACE },
            ]);

            await service.submit(requester, PROJECT, submitBody);

            expect(contentReviewRequestModel.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    contentUuid: CHART,
                    sourceSpaceUuid: PERSONAL_SPACE,
                }),
            );
        });

        test('rejects nested content the requester cannot edit', async () => {
            const {
                service,
                contentReviewRequestModel,
                spacePermissionService,
                directAccessModel,
            } = buildService();
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: NESTED_PERSONAL_SPACE },
            ]);
            spacePermissionService.can.mockImplementation(
                async (
                    action: string,
                    _user: SessionUser,
                    spaceUuids: string | string[],
                ) =>
                    action !== 'update' ||
                    ![spaceUuids].flat().includes(NESTED_PERSONAL_SPACE),
            );

            await expect(
                service.submit(requester, PROJECT, submitBody),
            ).rejects.toThrow('content you can edit');
            expect(directAccessModel.upsertAccess).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
        });

        test('rejects a dashboard whose tile chart sits in a space the requester cannot edit', async () => {
            const {
                service,
                contentReviewRequestModel,
                spacePermissionService,
                directAccessModel,
            } = buildService();
            const DASHBOARD = 'dashboard-uuid';
            contentReviewRequestModel.findDashboardLocations.mockResolvedValue([
                {
                    uuid: DASHBOARD,
                    name: 'Ops board',
                    slug: 'ops-board',
                    spaceUuid: PERSONAL_SPACE,
                    dashboardUuid: null,
                    deleted: false,
                },
            ]);
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: NESTED_PERSONAL_SPACE },
            ]);
            dashboardModelMock.getByIdOrSlug.mockResolvedValue({
                tiles: [
                    {
                        type: DashboardTileTypes.SAVED_CHART,
                        properties: { savedChartUuid: CHART },
                    },
                ],
            });
            spacePermissionService.can.mockImplementation(
                async (
                    action: string,
                    _user: SessionUser,
                    spaceUuids: string | string[],
                ) =>
                    action !== 'update' ||
                    ![spaceUuids].flat().includes(NESTED_PERSONAL_SPACE),
            );

            await expect(
                service.submit(requester, PROJECT, {
                    ...submitBody,
                    contentType: ContentReviewContentType.DASHBOARD,
                    contentUuid: DASHBOARD,
                }),
            ).rejects.toThrow('content you can edit');
            expect(spacePermissionService.can).toHaveBeenCalledWith(
                'update',
                requester,
                [PERSONAL_SPACE, NESTED_PERSONAL_SPACE],
            );
            expect(directAccessModel.upsertAccess).not.toHaveBeenCalled();
        });

        test('rejects content saved inside a dashboard rather than a space', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                {
                    ...chartLocation,
                    spaceUuid: null,
                    dashboardUuid: 'dashboard-uuid',
                },
            ]);

            await expect(
                service.submit(requester, PROJECT, submitBody),
            ).rejects.toThrow('reviewed with that dashboard');
        });

        test('rejects the managed Default User Spaces parent as the target before granting access', async () => {
            const {
                service,
                contentReviewRequestModel,
                projectModel,
                directAccessModel,
                contentReviewNotificationService,
            } = buildService();
            contentReviewRequestModel.findSpaceInfo.mockResolvedValue(
                new Map([
                    ...spaces,
                    [
                        SHARED_SPACE,
                        {
                            ...spaces.get(SHARED_SPACE)!,
                            name: DEFAULT_USER_SPACES_PARENT_NAME,
                        },
                    ],
                ]),
            );
            projectModel.getProjectsWithDefaultUserSpaces.mockResolvedValue([
                {
                    projectId: 1,
                    projectUuid: PROJECT,
                    parentSpaceUuid: SHARED_SPACE,
                    parentPath: 'default_user_spaces',
                },
            ]);

            await expect(
                service.submit(requester, PROJECT, submitBody),
            ).rejects.toThrow('Choose a shared space');
            expect(
                projectModel.getProjectsWithDefaultUserSpaces,
            ).toHaveBeenCalledWith(ORG);
            expect(directAccessModel.upsertAccess).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
            expect(
                contentReviewNotificationService.notifySubmitted,
            ).not.toHaveBeenCalled();
        });

        test.each([
            ['default user spaces are disabled', []],
            [
                'the managed parent is a different space',
                [
                    {
                        projectId: 1,
                        projectUuid: PROJECT,
                        parentSpaceUuid: 'reserved-parent',
                        parentPath: 'default_user_spaces',
                    },
                ],
            ],
            [
                'the managed parent belongs to another project',
                [
                    {
                        projectId: 2,
                        projectUuid: 'other-project',
                        parentSpaceUuid: SHARED_SPACE,
                        parentPath: 'default_user_spaces',
                    },
                ],
            ],
        ])(
            'allows a shared target with the reserved name when %s',
            async (_reason, managedProjects) => {
                const { service, contentReviewRequestModel, projectModel } =
                    buildService();
                contentReviewRequestModel.findSpaceInfo.mockResolvedValue(
                    new Map([
                        ...spaces,
                        [
                            SHARED_SPACE,
                            {
                                ...spaces.get(SHARED_SPACE)!,
                                name: DEFAULT_USER_SPACES_PARENT_NAME,
                            },
                        ],
                    ]),
                );
                projectModel.getProjectsWithDefaultUserSpaces.mockResolvedValue(
                    managedProjects,
                );

                await expect(
                    service.submit(requester, PROJECT, submitBody),
                ).resolves.toMatchObject({
                    targetSpaceUuid: SHARED_SPACE,
                });
                expect(contentReviewRequestModel.create).toHaveBeenCalledOnce();
            },
        );

        test('does not query managed parents for an ordinary shared target', async () => {
            const { service, projectModel } = buildService();

            await service.submit(requester, PROJECT, submitBody);

            expect(
                projectModel.getProjectsWithDefaultUserSpaces,
            ).not.toHaveBeenCalled();
        });

        test('rejects a personal space as the target', async () => {
            const { service } = buildService();

            await expect(
                service.submit(requester, PROJECT, {
                    ...submitBody,
                    targetSpaceUuid: PERSONAL_SPACE,
                }),
            ).rejects.toThrow('Choose a shared space');
        });

        test('rejects a space nested under a personal space as the target', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.findSpaceInfo.mockResolvedValue(
                new Map([
                    ...spaces,
                    [
                        NESTED_PERSONAL_SPACE,
                        {
                            uuid: NESTED_PERSONAL_SPACE,
                            name: 'Drafts',
                            projectUuid: PROJECT,
                            isDefaultUserSpace: false,
                            deleted: false,
                        },
                    ],
                ]),
            );

            await expect(
                service.submit(requester, PROJECT, {
                    ...submitBody,
                    targetSpaceUuid: NESTED_PERSONAL_SPACE,
                }),
            ).rejects.toThrow('Choose a shared space');
        });

        test('conflicts when the content already has a pending request', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.findPendingByContentUuids.mockResolvedValue(
                new Map([[CHART, pendingRequest]]),
            );

            await expect(
                service.submit(requester, PROJECT, submitBody),
            ).rejects.toThrow('already waiting for review');
        });

        test('revokes grants when the request row cannot be created', async () => {
            const { service, contentReviewRequestModel, directAccessModel } =
                buildService();
            contentReviewRequestModel.create.mockRejectedValue(
                new Error('boom'),
            );

            await expect(
                service.submit(requester, PROJECT, submitBody),
            ).rejects.toThrow('boom');
            expect(directAccessModel.revokeAccess).toHaveBeenCalledTimes(1);
        });

        test('is forbidden when direct access is off', async () => {
            const { service, directAccessFeatureGate } = buildService();
            directAccessFeatureGate.isEnabledForUser.mockResolvedValue(false);

            await expect(
                service.submit(requester, PROJECT, submitBody),
            ).rejects.toThrow('not enabled');
        });
    });

    describe('approve', () => {
        test('moves without re-checking source access, verifies, and releases grants', async () => {
            const {
                service,
                savedChartService,
                contentVerificationModel,
                directAccessModel,
                contentReviewRequestModel,
            } = buildService();

            await service.approve(verifier, PROJECT, pendingRequest.uuid, {
                verify: true,
                note: null,
            });

            expect(savedChartService.moveToSpace).toHaveBeenCalledWith(
                verifier,
                {
                    projectUuid: PROJECT,
                    itemUuid: CHART,
                    targetSpaceUuid: SHARED_SPACE,
                },
                { tx: 'tx', checkForAccess: false, trackEvent: true },
            );
            expect(contentReviewRequestModel.approve).toHaveBeenCalledWith(
                pendingRequest.uuid,
                expect.objectContaining({
                    reviewedByUserUuid: REVIEWER,
                    verifiedOnApprove: true,
                    movedContent: [
                        {
                            contentType: ContentReviewContentType.CHART,
                            contentUuid: CHART,
                            name: 'Weekly revenue',
                        },
                    ],
                }),
                { tx: 'tx' },
            );
            expect(contentVerificationModel.verify).toHaveBeenCalledWith(
                ContentReviewContentType.CHART,
                CHART,
                PROJECT,
                REVIEWER,
            );
            expect(directAccessModel.revokeAccess).toHaveBeenCalledWith(
                expect.objectContaining({ resourceUuid: CHART }),
            );
            expect(
                contentReviewRequestModel.clearGrantedPrincipals,
            ).toHaveBeenCalledWith(pendingRequest.uuid);
        });

        test('tracks an approved promotion with its request type', async () => {
            const { service, analytics } = buildService();

            await service.approve(verifier, PROJECT, pendingRequest.uuid, {
                verify: true,
                note: null,
            });

            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'content_review_request.approved',
                    properties: expect.objectContaining({
                        targetSpaceId: SHARED_SPACE,
                        sourceSpaceType: 'personal',
                        requestType: ContentReviewRequestType.PROMOTE,
                        movedItemCount: 1,
                        verified: true,
                    }),
                }),
            );
        });

        test('verifies in place without moving anything', async () => {
            const {
                service,
                savedChartService,
                contentVerificationModel,
                contentReviewRequestModel,
                spacePermissionService,
                directAccessModel,
                analytics,
            } = buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                inPlaceRequest,
            );
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
            ]);
            contentReviewRequestModel.approve.mockResolvedValue({
                ...inPlaceRequest,
                status: ContentReviewRequestStatus.APPROVED,
                verifiedOnApprove: true,
            });

            const detail = await service.approve(
                verifier,
                PROJECT,
                inPlaceRequest.uuid,
                {
                    verify: true,
                    note: null,
                },
            );

            // Reviewing needs update rights on the content's own space
            expect(spacePermissionService.can).toHaveBeenCalledWith(
                'update',
                verifier,
                SHARED_SPACE,
            );
            expect(savedChartService.moveToSpace).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.approve).toHaveBeenCalledWith(
                inPlaceRequest.uuid,
                expect.objectContaining({
                    verifiedOnApprove: true,
                    movedContent: [],
                }),
                { tx: 'tx' },
            );
            expect(contentVerificationModel.verify).toHaveBeenCalledWith(
                ContentReviewContentType.CHART,
                CHART,
                PROJECT,
                REVIEWER,
            );
            expect(directAccessModel.revokeAccess).toHaveBeenCalledWith(
                expect.objectContaining({ resourceUuid: CHART }),
            );
            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'content_review_request.approved',
                    properties: expect.objectContaining({
                        targetSpaceId: null,
                        sourceSpaceType: 'shared',
                        requestType: ContentReviewRequestType.VERIFY_IN_PLACE,
                        movedItemCount: 0,
                        verified: true,
                    }),
                }),
            );
            expect(detail.status).toBe(ContentReviewRequestStatus.APPROVED);
        });

        test('approving in place conflicts once the content has moved', async () => {
            const {
                service,
                contentReviewRequestModel,
                contentVerificationModel,
            } = buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                inPlaceRequest,
            );
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: 'another-shared-space-uuid' },
            ]);

            await expect(
                service.approve(verifier, PROJECT, inPlaceRequest.uuid, {
                    verify: true,
                    note: null,
                }),
            ).rejects.toThrow('has moved since');
            expect(contentVerificationModel.verify).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.approve).not.toHaveBeenCalled();
        });

        test('verifies and moves shared-space content in one approval', async () => {
            const {
                service,
                savedChartService,
                contentVerificationModel,
                contentReviewRequestModel,
                spacePermissionService,
                directAccessModel,
                analytics,
            } = buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                verifyAndMoveRequest,
            );
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
            ]);
            contentReviewRequestModel.approve.mockResolvedValue({
                ...verifyAndMoveRequest,
                status: ContentReviewRequestStatus.APPROVED,
                verifiedOnApprove: true,
            });

            await service.approve(
                verifier,
                PROJECT,
                verifyAndMoveRequest.uuid,
                {
                    verify: true,
                    note: null,
                },
            );

            // Reviewing needs update rights on the target, not the source
            expect(spacePermissionService.can).toHaveBeenCalledWith(
                'update',
                verifier,
                VERIFIED_SPACE,
            );
            expect(savedChartService.moveToSpace).toHaveBeenCalledWith(
                verifier,
                {
                    projectUuid: PROJECT,
                    itemUuid: CHART,
                    targetSpaceUuid: VERIFIED_SPACE,
                },
                { tx: 'tx', checkForAccess: false, trackEvent: true },
            );
            expect(contentReviewRequestModel.approve).toHaveBeenCalledWith(
                verifyAndMoveRequest.uuid,
                expect.objectContaining({
                    verifiedOnApprove: true,
                    movedContent: [
                        expect.objectContaining({ contentUuid: CHART }),
                    ],
                }),
                { tx: 'tx' },
            );
            expect(contentVerificationModel.verify).toHaveBeenCalledWith(
                ContentType.CHART,
                CHART,
                PROJECT,
                REVIEWER,
            );
            expect(directAccessModel.revokeAccess).toHaveBeenCalledWith(
                expect.objectContaining({ resourceUuid: CHART }),
            );
            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'content_review_request.approved',
                    properties: expect.objectContaining({
                        targetSpaceId: VERIFIED_SPACE,
                        sourceSpaceType: 'shared',
                        requestType: ContentReviewRequestType.VERIFY_AND_MOVE,
                        movedItemCount: 1,
                        verified: true,
                    }),
                }),
            );
        });

        test('approving a verify-and-move request must verify', async () => {
            const { service, contentReviewRequestModel, savedChartService } =
                buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                verifyAndMoveRequest,
            );

            await expect(
                service.approve(verifier, PROJECT, verifyAndMoveRequest.uuid, {
                    verify: false,
                    note: null,
                }),
            ).rejects.toThrow('verifies the content and moves it');
            expect(savedChartService.moveToSpace).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.approve).not.toHaveBeenCalled();
        });

        test('approving a verify-and-move request needs the verification permission', async () => {
            const { service, contentReviewRequestModel, savedChartService } =
                buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                verifyAndMoveRequest,
            );

            await expect(
                service.approve(reviewer, PROJECT, verifyAndMoveRequest.uuid, {
                    verify: true,
                    note: null,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(savedChartService.moveToSpace).not.toHaveBeenCalled();
        });

        test('approving a verify-and-move request conflicts once the content has moved', async () => {
            const { service, contentReviewRequestModel, savedChartService } =
                buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                verifyAndMoveRequest,
            );
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: 'another-shared-space-uuid' },
            ]);

            await expect(
                service.approve(verifier, PROJECT, verifyAndMoveRequest.uuid, {
                    verify: true,
                    note: null,
                }),
            ).rejects.toThrow('has moved since');
            expect(savedChartService.moveToSpace).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.approve).not.toHaveBeenCalled();
        });

        test('requesters cannot approve their own request, even in a space they edit', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                inPlaceRequest,
            );
            const requesterWhoCanVerify = buildUser(REQUESTER, [
                { subject: 'ContentVerification', action: 'manage' },
            ]);

            await expect(
                service.approve(
                    requesterWhoCanVerify,
                    PROJECT,
                    inPlaceRequest.uuid,
                    {
                        verify: true,
                        note: null,
                    },
                ),
            ).rejects.toThrow('permission to review');
            expect(contentReviewRequestModel.approve).not.toHaveBeenCalled();
        });

        test('approving in place must verify', async () => {
            const { service, contentReviewRequestModel, savedChartService } =
                buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                inPlaceRequest,
            );

            await expect(
                service.approve(verifier, PROJECT, inPlaceRequest.uuid, {
                    verify: false,
                    note: null,
                }),
            ).rejects.toThrow('verifies the content where it is');
            expect(savedChartService.moveToSpace).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.approve).not.toHaveBeenCalled();
        });

        test('approving in place needs the verification permission', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                inPlaceRequest,
            );

            await expect(
                service.approve(reviewer, PROJECT, inPlaceRequest.uuid, {
                    verify: true,
                    note: null,
                }),
            ).rejects.toThrow('permission to verify');
            expect(contentReviewRequestModel.approve).not.toHaveBeenCalled();
        });

        test('refuses to verify without the verification permission', async () => {
            const { service, savedChartService } = buildService();

            await expect(
                service.approve(reviewer, PROJECT, pendingRequest.uuid, {
                    verify: true,
                    note: null,
                }),
            ).rejects.toThrow('permission to verify');
            expect(savedChartService.moveToSpace).not.toHaveBeenCalled();
        });

        test('requires update rights on the target space', async () => {
            const { service, spacePermissionService } = buildService();
            spacePermissionService.can.mockResolvedValue(false);

            await expect(
                service.approve(reviewer, PROJECT, pendingRequest.uuid, {
                    verify: false,
                    note: null,
                }),
            ).rejects.toThrow('permission to review');
        });

        test('requires reviewer group membership when a group is configured', async () => {
            const { service, contentReviewSettingsModel, groupsModel } =
                buildService();
            contentReviewSettingsModel.get.mockResolvedValue({
                ...defaultSettings,
                reviewerGroupUuid: 'group-uuid',
            });
            groupsModel.findUserInGroups.mockResolvedValue([]);

            await expect(
                service.approve(reviewer, PROJECT, pendingRequest.uuid, {
                    verify: false,
                    note: null,
                }),
            ).rejects.toThrow('permission to review');
        });

        test('conflicts when the request is no longer pending', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue({
                ...pendingRequest,
                status: ContentReviewRequestStatus.REJECTED,
            });

            await expect(
                service.approve(reviewer, PROJECT, pendingRequest.uuid, {
                    verify: false,
                    note: null,
                }),
            ).rejects.toThrow('already been decided');
        });
    });

    describe('reject and cancel', () => {
        test('reject needs a note for the requester', async () => {
            const { service } = buildService();

            await expect(
                service.reject(reviewer, PROJECT, pendingRequest.uuid, {
                    note: '   ',
                }),
            ).rejects.toThrow('why the request was rejected');
        });

        test('reject records the note and releases grants', async () => {
            const { service, contentReviewRequestModel, directAccessModel } =
                buildService();

            const detail = await service.reject(
                reviewer,
                PROJECT,
                pendingRequest.uuid,
                {
                    note: 'Duplicate of the finance dashboard',
                },
            );

            expect(contentReviewRequestModel.reject).toHaveBeenCalledWith(
                pendingRequest.uuid,
                {
                    reviewedByUserUuid: REVIEWER,
                    reviewNote: 'Duplicate of the finance dashboard',
                },
            );
            expect(directAccessModel.revokeAccess).toHaveBeenCalledTimes(1);
            expect(detail.status).toBe(ContentReviewRequestStatus.REJECTED);
        });

        test('only the requester can cancel', async () => {
            const { service, contentReviewRequestModel } = buildService();

            await expect(
                service.cancel(reviewer, PROJECT, pendingRequest.uuid),
            ).rejects.toThrow('Only the requester');

            await service.cancel(requester, PROJECT, pendingRequest.uuid);
            expect(contentReviewRequestModel.cancel).toHaveBeenCalledWith(
                pendingRequest.uuid,
            );
        });

        test('reject and cancel track the request type and source space type', async () => {
            const { service, contentReviewRequestModel, analytics } =
                buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                inPlaceRequest,
            );
            contentReviewRequestModel.reject.mockResolvedValue({
                ...inPlaceRequest,
                status: ContentReviewRequestStatus.REJECTED,
            });
            contentReviewRequestModel.cancel.mockResolvedValue({
                ...inPlaceRequest,
                status: ContentReviewRequestStatus.CANCELLED,
            });
            const inPlaceProperties = expect.objectContaining({
                targetSpaceId: null,
                sourceSpaceType: 'shared',
                requestType: ContentReviewRequestType.VERIFY_IN_PLACE,
            });

            await service.reject(reviewer, PROJECT, inPlaceRequest.uuid, {
                note: 'Not ready',
            });
            await service.cancel(requester, PROJECT, inPlaceRequest.uuid);

            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'content_review_request.rejected',
                    properties: inPlaceProperties,
                }),
            );
            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'content_review_request.cancelled',
                    properties: inPlaceProperties,
                }),
            );
        });
    });

    describe('list and get', () => {
        test('to-review only shows requests whose target the caller can update', async () => {
            const { service, spacePermissionService } = buildService();
            spacePermissionService.getAccessibleSpaceUuids.mockResolvedValue(
                [],
            );

            const result = await service.list(
                reviewer,
                PROJECT,
                { view: ContentReviewRequestView.TO_REVIEW, status: null },
                { page: 1, pageSize: 10 },
            );

            expect(result.data).toEqual([]);
            expect(result.pagination?.totalResults).toBe(0);
        });

        test('to-review checks in-place requests against the content space', async () => {
            const {
                service,
                contentReviewRequestModel,
                spacePermissionService,
            } = buildService();
            contentReviewRequestModel.list.mockResolvedValue({
                data: [inPlaceRequest, pendingRequest],
            });
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
            ]);

            const result = await service.list(
                reviewer,
                PROJECT,
                { view: ContentReviewRequestView.TO_REVIEW, status: null },
                { page: 1, pageSize: 10 },
            );

            expect(
                spacePermissionService.getAccessibleSpaceUuids,
            ).toHaveBeenCalledWith('update', reviewer, [SHARED_SPACE]);
            expect(result.data.map((r) => r.requestType)).toEqual([
                ContentReviewRequestType.VERIFY_IN_PLACE,
                ContentReviewRequestType.PROMOTE,
            ]);
            expect(result.data[0].targetSpaceName).toBeNull();
            expect(result.data[0].sourceSpaceName).toBe('Finance');
        });

        test('to-review leaves out the caller own requests, even in spaces they edit', async () => {
            const { service, contentReviewRequestModel } = buildService();
            const someoneElsesRequest: ContentReviewRequest = {
                ...inPlaceRequest,
                uuid: 'other-request-uuid',
                requestedBy: {
                    userUuid: REVIEWER,
                    firstName: 'Other',
                    lastName: 'Editor',
                },
            };
            contentReviewRequestModel.list.mockResolvedValue({
                data: [inPlaceRequest, someoneElsesRequest],
            });
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
            ]);

            const result = await service.list(
                requester,
                PROJECT,
                { view: ContentReviewRequestView.TO_REVIEW, status: null },
                { page: 1, pageSize: 10 },
            );

            expect(result.data.map((r) => r.uuid)).toEqual([
                'other-request-uuid',
            ]);
        });

        test('get shows requesters their own in-place request as waiting, not reviewable', async () => {
            const { service, contentReviewRequestModel } = buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue(
                inPlaceRequest,
            );
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
            ]);

            const detail = await service.get(
                requester,
                PROJECT,
                inPlaceRequest.uuid,
            );

            expect(detail.canReview).toBe(false);
        });

        test('mine lists the caller requests with content and space names', async () => {
            const { service, contentReviewRequestModel } = buildService();

            const result = await service.list(
                requester,
                PROJECT,
                { view: ContentReviewRequestView.MINE, status: null },
                { page: 1, pageSize: 10 },
            );

            expect(contentReviewRequestModel.list).toHaveBeenCalledWith(
                expect.objectContaining({ requestedByUserUuid: REQUESTER }),
            );
            expect(result.data[0].sourceSpaceName).toBe('Personal');
            expect(result.data[0].targetSpaceName).toBe('Finance');
        });

        test('get is forbidden for someone who is neither requester nor reviewer', async () => {
            const { service, spacePermissionService } = buildService();
            spacePermissionService.can.mockResolvedValue(false);

            await expect(
                service.get(
                    buildUser('stranger'),
                    PROJECT,
                    pendingRequest.uuid,
                ),
            ).rejects.toThrow('permission to view');
        });

        test('get reports what approval would move and whether the caller can verify', async () => {
            const { service } = buildService();

            const detail = await service.get(
                verifier,
                PROJECT,
                pendingRequest.uuid,
            );

            expect(detail.canReview).toBe(true);
            expect(detail.canVerify).toBe(true);
            expect(detail.verifyByDefault).toBe(true);
            expect(detail.moveSet).toEqual([
                {
                    contentType: ContentReviewContentType.CHART,
                    contentUuid: CHART,
                    name: 'Weekly revenue',
                },
            ]);
        });
    });

    describe('SQL runner charts', () => {
        const DASHBOARD = 'dashboard-uuid';
        const SQL_CHART = 'sql-chart-uuid';
        const dashboardLocation = {
            uuid: DASHBOARD,
            name: 'Ops board',
            slug: 'ops-board',
            spaceUuid: PERSONAL_SPACE,
            dashboardUuid: null,
            deleted: false,
        };
        const sqlChartLocation = {
            uuid: SQL_CHART,
            name: 'Raw orders',
            slug: 'raw-orders',
            spaceUuid: PERSONAL_SPACE,
            dashboardUuid: null,
            deleted: false,
        };

        test('a dashboard takes its personal-space SQL tiles along', async () => {
            const {
                service,
                contentReviewRequestModel,
                savedSqlService,
                dashboardService,
                contentVerificationModel,
            } = buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue({
                ...pendingRequest,
                contentType: ContentReviewContentType.DASHBOARD,
                contentUuid: DASHBOARD,
            });
            contentReviewRequestModel.findDashboardLocations.mockResolvedValue([
                dashboardLocation,
            ]);
            contentReviewRequestModel.findChartLocations.mockResolvedValue([]);
            contentReviewRequestModel.findSqlChartLocations.mockResolvedValue([
                sqlChartLocation,
            ]);
            dashboardModelMock.getByIdOrSlug.mockResolvedValue({
                tiles: [
                    {
                        type: DashboardTileTypes.SQL_CHART,
                        properties: { savedSqlUuid: SQL_CHART },
                    },
                ],
            });

            await service.approve(verifier, PROJECT, pendingRequest.uuid, {
                verify: true,
                note: null,
            });

            expect(dashboardService.moveToSpace).toHaveBeenCalledWith(
                verifier,
                expect.objectContaining({ itemUuid: DASHBOARD }),
                expect.anything(),
            );
            expect(savedSqlService.moveToSpace).toHaveBeenCalledWith(
                verifier,
                expect.objectContaining({ itemUuid: SQL_CHART }),
                expect.anything(),
            );
            expect(contentVerificationModel.verify).toHaveBeenCalledWith(
                ContentType.DASHBOARD,
                DASHBOARD,
                PROJECT,
                REVIEWER,
            );
        });

        test('a dashboard takes tile charts from nested personal spaces but not shared ones', async () => {
            const {
                service,
                contentReviewRequestModel,
                savedChartService,
                savedSqlService,
            } = buildService();
            const SHARED_CHART = 'shared-chart-uuid';
            contentReviewRequestModel.getByUuid.mockResolvedValue({
                ...pendingRequest,
                contentType: ContentReviewContentType.DASHBOARD,
                contentUuid: DASHBOARD,
            });
            contentReviewRequestModel.findDashboardLocations.mockResolvedValue([
                { ...dashboardLocation, spaceUuid: NESTED_PERSONAL_SPACE },
            ]);
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: NESTED_PERSONAL_SPACE },
                {
                    ...chartLocation,
                    uuid: SHARED_CHART,
                    spaceUuid: SHARED_SPACE,
                },
            ]);
            contentReviewRequestModel.findSqlChartLocations.mockResolvedValue([
                { ...sqlChartLocation, spaceUuid: NESTED_PERSONAL_SPACE },
            ]);
            dashboardModelMock.getByIdOrSlug.mockResolvedValue({
                tiles: [
                    {
                        type: DashboardTileTypes.SAVED_CHART,
                        properties: { savedChartUuid: CHART },
                    },
                    {
                        type: DashboardTileTypes.SAVED_CHART,
                        properties: { savedChartUuid: SHARED_CHART },
                    },
                    {
                        type: DashboardTileTypes.SQL_CHART,
                        properties: { savedSqlUuid: SQL_CHART },
                    },
                ],
            });

            await service.approve(reviewer, PROJECT, pendingRequest.uuid, {
                verify: false,
                note: null,
            });

            expect(savedChartService.moveToSpace).toHaveBeenCalledTimes(1);
            expect(savedChartService.moveToSpace).toHaveBeenCalledWith(
                reviewer,
                expect.objectContaining({ itemUuid: CHART }),
                expect.anything(),
            );
            expect(savedSqlService.moveToSpace).toHaveBeenCalledWith(
                reviewer,
                expect.objectContaining({ itemUuid: SQL_CHART }),
                expect.anything(),
            );
        });

        test('a dashboard moved out of a shared space takes only the tile charts saved in that space', async () => {
            const {
                service,
                contentReviewRequestModel,
                savedChartService,
                savedSqlService,
                dashboardService,
                spaceModel,
            } = buildService();
            const NESTED_CHART = 'nested-shared-chart-uuid';
            contentReviewRequestModel.getByUuid.mockResolvedValue({
                ...verifyAndMoveRequest,
                contentType: ContentReviewContentType.DASHBOARD,
                contentUuid: DASHBOARD,
            });
            contentReviewRequestModel.findDashboardLocations.mockResolvedValue([
                { ...dashboardLocation, spaceUuid: SHARED_SPACE },
            ]);
            contentReviewRequestModel.findChartLocations.mockResolvedValue([
                { ...chartLocation, spaceUuid: SHARED_SPACE },
                {
                    ...chartLocation,
                    uuid: NESTED_CHART,
                    spaceUuid: 'nested-shared-space-uuid',
                },
            ]);
            contentReviewRequestModel.findSqlChartLocations.mockResolvedValue([
                { ...sqlChartLocation, spaceUuid: SHARED_SPACE },
            ]);
            dashboardModelMock.getByIdOrSlug.mockResolvedValue({
                tiles: [
                    {
                        type: DashboardTileTypes.SAVED_CHART,
                        properties: { savedChartUuid: CHART },
                    },
                    {
                        type: DashboardTileTypes.SAVED_CHART,
                        properties: { savedChartUuid: NESTED_CHART },
                    },
                    {
                        type: DashboardTileTypes.SQL_CHART,
                        properties: { savedSqlUuid: SQL_CHART },
                    },
                ],
            });

            await service.approve(
                verifier,
                PROJECT,
                verifyAndMoveRequest.uuid,
                {
                    verify: true,
                    note: null,
                },
            );

            expect(spaceModel.getDescendantSpaceUuids).not.toHaveBeenCalled();
            expect(dashboardService.moveToSpace).toHaveBeenCalledWith(
                verifier,
                expect.objectContaining({
                    itemUuid: DASHBOARD,
                    targetSpaceUuid: VERIFIED_SPACE,
                }),
                expect.anything(),
            );
            expect(savedChartService.moveToSpace).toHaveBeenCalledTimes(1);
            expect(savedChartService.moveToSpace).toHaveBeenCalledWith(
                verifier,
                expect.objectContaining({
                    itemUuid: CHART,
                    targetSpaceUuid: VERIFIED_SPACE,
                }),
                expect.anything(),
            );
            expect(savedSqlService.moveToSpace).toHaveBeenCalledWith(
                verifier,
                expect.objectContaining({ itemUuid: SQL_CHART }),
                expect.anything(),
            );
        });

        test('a SQL chart moves through the SQL service and is never verified', async () => {
            const {
                service,
                contentReviewRequestModel,
                savedSqlService,
                savedChartService,
                contentVerificationModel,
            } = buildService();
            contentReviewRequestModel.getByUuid.mockResolvedValue({
                ...pendingRequest,
                contentType: ContentReviewContentType.SQL_CHART,
                contentUuid: SQL_CHART,
            });
            contentReviewRequestModel.findSqlChartLocations.mockResolvedValue([
                sqlChartLocation,
            ]);

            const detail = await service.get(
                verifier,
                PROJECT,
                pendingRequest.uuid,
            );
            expect(detail.canVerify).toBe(false);

            await service.approve(verifier, PROJECT, pendingRequest.uuid, {
                verify: false,
                note: null,
            });

            expect(savedSqlService.moveToSpace).toHaveBeenCalledWith(
                verifier,
                expect.objectContaining({ itemUuid: SQL_CHART }),
                expect.anything(),
            );
            expect(savedChartService.moveToSpace).not.toHaveBeenCalled();
            expect(contentVerificationModel.verify).not.toHaveBeenCalled();
        });
    });

    describe('Documents', () => {
        const DOCUMENT = 'document-uuid';
        const documentLocation = {
            uuid: DOCUMENT,
            name: 'Q3 review',
            slug: 'q3-review',
            spaceUuid: PERSONAL_SPACE,
            dashboardUuid: null,
            deleted: false,
        };
        const documentRequest: ContentReviewRequest = {
            ...pendingRequest,
            contentType: ContentReviewContentType.DOCUMENT,
            contentUuid: DOCUMENT,
        };
        const documentBody = {
            ...submitBody,
            contentType: ContentReviewContentType.DOCUMENT,
            contentUuid: DOCUMENT,
        };

        const buildDocumentService = () => {
            const built = buildService();
            built.contentReviewRequestModel.findDocumentLocations.mockResolvedValue(
                [documentLocation],
            );
            built.contentReviewRequestModel.getByUuid.mockResolvedValue(
                documentRequest,
            );
            built.documentService.get.mockResolvedValue({
                documentUuid: DOCUMENT,
            });
            return built;
        };

        test('submit shares the Document with reviewers', async () => {
            const { service, contentReviewRequestModel, directAccessModel } =
                buildDocumentService();

            await service.submit(requester, PROJECT, documentBody);

            expect(contentReviewRequestModel.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    contentType: ContentReviewContentType.DOCUMENT,
                    contentUuid: DOCUMENT,
                }),
            );
            expect(directAccessModel.upsertAccess).toHaveBeenCalledWith(
                expect.objectContaining({
                    resourceType: DirectAccessResourceType.DOCUMENT,
                    resourceUuid: DOCUMENT,
                }),
            );
        });

        test('submit fails without creating a request when Documents are off', async () => {
            const {
                service,
                contentReviewRequestModel,
                directAccessModel,
                documentService,
            } = buildDocumentService();
            documentService.get.mockRejectedValue(
                new ForbiddenError('Documents are not enabled'),
            );

            await expect(
                service.submit(requester, PROJECT, documentBody),
            ).rejects.toThrow('Documents are not enabled');
            expect(directAccessModel.upsertAccess).not.toHaveBeenCalled();
            expect(contentReviewRequestModel.create).not.toHaveBeenCalled();
        });

        test('approve moves the Document through its approved-move path and can verify it', async () => {
            const {
                service,
                contentReviewRequestModel,
                documentService,
                contentVerificationModel,
            } = buildDocumentService();

            const detail = await service.get(
                verifier,
                PROJECT,
                pendingRequest.uuid,
            );
            expect(detail.canVerify).toBe(true);

            await service.approve(verifier, PROJECT, pendingRequest.uuid, {
                verify: true,
                note: null,
            });

            expect(documentService.moveApprovedToSpace).toHaveBeenCalledWith(
                expect.anything(),
                {
                    projectUuid: PROJECT,
                    documentUuid: DOCUMENT,
                    targetSpaceUuid: SHARED_SPACE,
                },
                { tx: 'tx' },
            );
            expect(contentReviewRequestModel.approve).toHaveBeenCalledWith(
                pendingRequest.uuid,
                expect.objectContaining({ reviewedByUserUuid: REVIEWER }),
                expect.anything(),
            );
            expect(contentVerificationModel.verify).toHaveBeenCalledWith(
                ContentType.DOCUMENT,
                DOCUMENT,
                PROJECT,
                REVIEWER,
            );
        });
    });

    describe('settings', () => {
        const admin = buildUser('admin-uuid', [
            { subject: 'Project', action: 'manage' },
        ]);

        it('tracks how reviews are routed when settings change', async () => {
            const {
                service,
                contentReviewSettingsModel,
                groupsModel,
                analytics,
            } = buildService();
            groupsModel.getGroup.mockResolvedValue({ organizationUuid: ORG });
            contentReviewSettingsModel.upsert.mockResolvedValue({
                projectUuid: PROJECT,
                reviewerGroupUuid: 'group-uuid',
                verifyOnApproveDefault: true,
                slackChannelId: 'C123',
            });

            await service.updateSettings(admin, PROJECT, {
                reviewerGroupUuid: 'group-uuid',
            });

            expect(analytics.track).toHaveBeenCalledWith({
                event: 'content_review_settings.updated',
                userId: 'admin-uuid',
                properties: {
                    organizationId: ORG,
                    projectId: PROJECT,
                    routedTo: 'group',
                    verifyOnApproveDefault: true,
                    slackNotificationsEnabled: true,
                },
            });
        });
    });
});

describe('Ambient AI content similarity', () => {
    const chart: ChartSimilarityContext = {
        metricQuery: {
            exploreName: 'orders',
            metrics: ['orders_revenue'],
            dimensions: [],
            filters: {},
            sorts: [],
            limit: 500,
            tableCalculations: [],
        },
    };
    const params = {
        contentType: ContentReviewContentType.CHART,
        name: 'Renamed analysis',
        excludeContentUuid: null,
        chart,
    };
    const candidate = {
        uuid: 'existing',
        name: 'Revenue',
        slug: 'revenue',
        contentType: ContentReviewContentType.CHART,
        spaceUuid: SHARED_SPACE,
        spaceName: 'Finance',
    };
    const setup = () => {
        const deps = buildService();
        deps.contentReviewRequestModel.findChartSimilarityCandidates.mockResolvedValue(
            [candidate],
        );
        deps.savedChartModel.getSimilarityContexts.mockResolvedValue([
            { ...candidate, ...chart },
        ]);
        deps.savedChartService.get.mockResolvedValue({
            name: 'Authoritative saved name',
            ...chart,
        });
        deps.aiService.compareCharts.mockResolvedValue([
            {
                uuid: 'existing',
                relationship: 'potential_duplicate',
                explanation: 'Same revenue metric and query settings.',
            },
        ]);
        return deps;
    };
    it('uses AI verdicts without running the deterministic similarity scorer', async () => {
        const deps = setup();
        const result = await deps.service.findSimilarContentWithAi(
            requester,
            PROJECT,
            params,
        );
        expect(result).toMatchObject([
            {
                contentUuid: 'existing',
                matchReason: 'potential_duplicate',
                explanation: 'Same revenue metric and query settings.',
            },
        ]);
        expect(deps.aiService.compareCharts).toHaveBeenCalledWith(
            requester,
            PROJECT,
            {
                source: { name: params.name, ...chart },
                candidates: [
                    { uuid: candidate.uuid, name: candidate.name, ...chart },
                ],
            },
            false,
        );
    });
    it('scopes candidate retrieval to accessible spaces before limiting', async () => {
        const deps = setup();
        await deps.service.findSimilarContentWithAi(requester, PROJECT, params);
        expect(
            deps.contentReviewRequestModel.findChartSimilarityCandidates,
        ).toHaveBeenCalledWith(
            expect.objectContaining({ accessibleSpaceUuids: [SHARED_SPACE] }),
        );
    });
    it('uses server matches instead of fabricated browser matches', async () => {
        const deps = setup();
        await deps.service.submit(requester, PROJECT, {
            ...submitBody,
            note: null,
            similarContent: [
                {
                    ...candidate,
                    contentUuid: 'fabricated',
                    isVerified: true,
                    score: 100,
                },
            ],
        });
        expect(deps.contentReviewRequestModel.create).toHaveBeenCalledWith(
            expect.objectContaining({
                requestNote: null,
                similarContent: [
                    expect.objectContaining({
                        contentUuid: 'existing',
                        isVerified: false,
                    }),
                ],
            }),
        );
    });
    it('keeps filter differences in the comparison and its explanation', async () => {
        const deps = setup();
        const filtered = { ...chart, parameters: { period: 'last_year' } };
        deps.savedChartModel.getSimilarityContexts.mockResolvedValue([
            { ...candidate, ...filtered },
        ]);
        deps.aiService.compareCharts.mockResolvedValue([
            {
                uuid: 'existing',
                relationship: 'related',
                explanation: 'Same metric, different period parameter.',
            },
        ]);
        expect(
            await deps.service.findSimilarContentWithAi(
                requester,
                PROJECT,
                params,
            ),
        ).toMatchObject([
            {
                matchReason: 'related',
                explanation: 'Same metric, different period parameter.',
            },
        ]);
        expect(
            deps.aiService.compareCharts.mock.calls[0][2].candidates[0]
                .parameters,
        ).toEqual(filtered.parameters);
    });
    it('does not resurrect name matches rejected by AI', async () => {
        const deps = setup();
        deps.aiService.compareCharts.mockResolvedValue([]);
        expect(
            await deps.service.findSimilarContentWithAi(
                requester,
                PROJECT,
                params,
            ),
        ).toEqual([]);
    });
    it('omits suggestions on provider failure or timeout', async () => {
        const deps = setup();
        deps.aiService.compareCharts.mockRejectedValue(new Error('Timeout'));
        expect(
            await deps.service.findSimilarContentWithAi(
                requester,
                PROJECT,
                params,
            ),
        ).toEqual([]);
    });
    it('does not read any chart definitions or candidates when AI is disabled', async () => {
        const deps = setup();
        deps.aiService.isAmbientAiEnabled.mockResolvedValue(false);
        expect(
            await deps.service.findSimilarContentWithAi(requester, PROJECT, {
                ...params,
                excludeContentUuid: CHART,
            }),
        ).toEqual([]);
        expect(
            deps.contentReviewRequestModel.findChartSimilarityCandidates,
        ).not.toHaveBeenCalled();
        expect(deps.savedChartService.get).not.toHaveBeenCalled();
        expect(
            deps.savedChartModel.getSimilarityContexts,
        ).not.toHaveBeenCalled();
        expect(deps.aiService.compareCharts).not.toHaveBeenCalled();
    });
    it.each([
        ContentReviewContentType.SQL_CHART,
        ContentReviewContentType.DASHBOARD,
    ])('does not check unsupported content: %s', async (contentType) => {
        const deps = setup();
        expect(
            await deps.service.findSimilarContentWithAi(requester, PROJECT, {
                ...params,
                contentType,
            }),
        ).toEqual([]);
        expect(
            deps.contentReviewRequestModel.findChartSimilarityCandidates,
        ).not.toHaveBeenCalled();
        expect(deps.aiService.compareCharts).not.toHaveBeenCalled();
    });
    it('does not run a name-only request through AI', async () => {
        const deps = setup();
        expect(
            await deps.service.findSimilarContentWithAi(requester, PROJECT, {
                ...params,
                chart: undefined,
            }),
        ).toEqual([]);
        expect(deps.aiService.isAmbientAiEnabled).not.toHaveBeenCalled();
        expect(
            deps.contentReviewRequestModel.findChartSimilarityCandidates,
        ).not.toHaveBeenCalled();
    });
    it.each(['disabled', 'cache-miss', 'failed'] as const)(
        'allows review submission without suggestions when AI is %s',
        async (mode) => {
            const deps = setup();
            if (mode === 'disabled')
                deps.aiService.isAmbientAiEnabled.mockResolvedValue(false);
            if (mode === 'cache-miss')
                deps.aiService.compareCharts.mockResolvedValue(undefined);
            if (mode === 'failed')
                deps.aiService.compareCharts.mockRejectedValue(
                    new Error('Unavailable'),
                );
            await deps.service.submit(requester, PROJECT, {
                ...submitBody,
                similarContent: [
                    {
                        ...candidate,
                        contentUuid: 'fabricated',
                        isVerified: true,
                        score: 100,
                    },
                ],
            });
            expect(deps.contentReviewRequestModel.create).toHaveBeenCalledWith(
                expect.objectContaining({ similarContent: [] }),
            );
        },
    );
    it('rechecks moved candidates before sending their queries to AI', async () => {
        const deps = setup();
        deps.savedChartModel.getSimilarityContexts.mockResolvedValue([
            { ...candidate, ...chart, spaceUuid: PERSONAL_SPACE },
        ]);
        expect(
            await deps.service.findSimilarContentWithAi(
                requester,
                PROJECT,
                params,
            ),
        ).toEqual([]);
        expect(deps.aiService.compareCharts).not.toHaveBeenCalled();
    });
    it('normalizes legacy merge requests before comparing charts', async () => {
        const deps = setup();
        await deps.service.findSimilarContentWithAi(requester, PROJECT, {
            ...params,
            chart: {
                ...chart,
                merge: {
                    primarySourceId: 'a',
                    sources: [
                        { id: 'a', kind: 'chart' },
                        {
                            id: 'b',
                            kind: 'query',
                            metricQuery: chart.metricQuery,
                        },
                    ],
                    joinKey: [],
                    joinType: MergeJoinType.FULL,
                    tableCalculations: [],
                },
            },
        });
        expect(
            deps.aiService.compareCharts.mock.calls[0][2].source.merge,
        ).toEqual({
            chartAs: 'a',
            queries: {
                b: {
                    explore: 'orders',
                    dimensions: [],
                    metrics: ['orders_revenue'],
                },
            },
            join: MergeJoinType.FULL,
            keys: {},
            limit: 500,
        });
    });
    it('ignores a client replacement query for an existing chart', async () => {
        const deps = setup();
        await deps.service.findSimilarContentWithAi(requester, PROJECT, {
            ...params,
            chart: { ...chart, parameters: { malicious: 'replacement' } },
            excludeContentUuid: CHART,
        });
        expect(deps.aiService.compareCharts.mock.calls[0][2].source).toEqual({
            name: 'Authoritative saved name',
            ...chart,
        });
    });
    it('rejects a saved source without chart access before any AI call', async () => {
        const deps = setup();
        deps.savedChartService.get.mockRejectedValue(new Error('Forbidden'));
        await expect(
            deps.service.findSimilarContentWithAi(requester, PROJECT, {
                ...params,
                excludeContentUuid: CHART,
            }),
        ).rejects.toThrow('Forbidden');
        expect(deps.aiService.compareCharts).not.toHaveBeenCalled();
    });
    it('snapshots a completed server verdict without waiting for a model on submit', async () => {
        const deps = setup();
        await deps.service.submit(requester, PROJECT, submitBody);
        expect(deps.aiService.compareCharts.mock.calls[0][3]).toBe(true);
        expect(deps.contentReviewRequestModel.create).toHaveBeenCalledWith(
            expect.objectContaining({
                similarContent: [
                    expect.objectContaining({
                        contentUuid: 'existing',
                        matchReason: 'potential_duplicate',
                    }),
                ],
            }),
        );
    });
    it('enforces the feature gate before reading queries', async () => {
        const deps = setup();
        deps.directAccessFeatureGate.isEnabledForUser.mockResolvedValue(false);
        await expect(
            deps.service.findSimilarContentWithAi(requester, PROJECT, params),
        ).rejects.toThrow('not enabled');
        expect(
            deps.savedChartModel.getSimilarityContexts,
        ).not.toHaveBeenCalled();
        expect(deps.aiService.compareCharts).not.toHaveBeenCalled();
    });
});

describe('legacy GET similarity compatibility', () => {
    const candidate = {
        contentType: ContentReviewContentType.CHART,
        uuid: 'existing',
        name: 'Weekly revenue',
        slug: 'weekly-revenue',
        spaceUuid: SHARED_SPACE,
        spaceName: 'Finance',
        score: 100,
        matchReason: 'same_name' as const,
    };
    const params = {
        contentType: ContentReviewContentType.CHART,
        name: 'Weekly revenue',
        excludeContentUuid: CHART,
    };

    it('passes accessible spaces into matching before limiting candidates', async () => {
        const { service, contentReviewRequestModel, spacePermissionService } =
            buildService();
        contentReviewRequestModel.findSimilarByName.mockResolvedValue([
            candidate,
        ]);
        const results = await service.findSimilarContent(
            requester,
            PROJECT,
            params,
        );
        expect(
            spacePermissionService.getAccessibleSpaceUuids,
        ).toHaveBeenCalledWith('view', requester, [
            SHARED_SPACE,
            PERSONAL_SPACE,
        ]);
        expect(
            contentReviewRequestModel.findSimilarByName,
        ).toHaveBeenCalledWith(
            expect.objectContaining({ accessibleSpaceUuids: [SHARED_SPACE] }),
        );
        expect(results[0]).toMatchObject({
            contentUuid: 'existing',
            matchReason: 'same_name',
            isVerified: false,
        });
    });

    it('prefers verified content without letting a weaker name match outrank an exact name', async () => {
        const { service, contentReviewRequestModel, contentVerificationModel } =
            buildService();
        contentReviewRequestModel.findSimilarByName.mockResolvedValue([
            candidate,
            {
                ...candidate,
                uuid: 'verified-related',
                score: 90,
                matchReason: 'similar_name',
            },
        ]);
        contentVerificationModel.getByContentUuids.mockResolvedValue(
            new Map([['verified-related', {}]]),
        );
        const results = await service.findSimilarContent(
            requester,
            PROJECT,
            params,
        );
        expect(results.map((item) => item.contentUuid)).toEqual([
            'existing',
            'verified-related',
        ]);
        expect(results[1].isVerified).toBe(true);
    });

    it.each(Object.values(ContentReviewContentType))(
        'keeps legacy %s matching available without AI',
        async (contentType) => {
            const { service, contentReviewRequestModel, aiService } =
                buildService();
            aiService.isAmbientAiEnabled.mockResolvedValue(false);
            contentReviewRequestModel.findSimilarByName.mockResolvedValue([
                { ...candidate, contentType },
            ]);
            const results = await service.findSimilarContent(
                requester,
                PROJECT,
                {
                    ...params,
                    contentType,
                    excludeContentUuid: null,
                },
            );
            expect(results).toEqual([
                expect.objectContaining({
                    contentUuid: candidate.uuid,
                    contentType,
                    matchReason: 'same_name',
                }),
            ]);
            expect(aiService.isAmbientAiEnabled).not.toHaveBeenCalled();
            expect(aiService.compareCharts).not.toHaveBeenCalled();
            expect(
                contentReviewRequestModel.findChartSimilarityCandidates,
            ).not.toHaveBeenCalled();
        },
    );

    it('enforces the feature gate before searching', async () => {
        const { service, contentReviewRequestModel, directAccessFeatureGate } =
            buildService();
        directAccessFeatureGate.isEnabledForUser.mockResolvedValue(false);
        await expect(
            service.findSimilarContent(requester, PROJECT, params),
        ).rejects.toThrow('not enabled');
        expect(
            contentReviewRequestModel.findSimilarByName,
        ).not.toHaveBeenCalled();
    });
});
