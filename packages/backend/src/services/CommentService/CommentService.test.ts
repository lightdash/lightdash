import { Ability } from '@casl/ability';
import {
    DashboardTileTypes,
    defineUserAbility,
    ForbiddenError,
    InvalidUser,
    NotFoundError,
    OrganizationMemberRole,
    SpaceMemberRole,
    type DashboardDAO,
    type PossibleAbilities,
    type SessionUser,
} from '@lightdash/common';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import type { CommentModel } from '../../models/CommentModel/CommentModel';
import type { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import type { UserModel } from '../../models/UserModel';
import type { NotificationsService } from '../NotificationsService/NotificationsService';
import { SpacePermissionService } from '../SpaceService/SpacePermissionService';
import { CommentService } from './CommentService';

// --- Fixtures ---

const dashboard = {
    organizationUuid: 'org-uuid',
    projectUuid: 'project-uuid',
    uuid: 'dashboard-uuid',
    name: 'Test Dashboard',
    description: '',
    updatedAt: new Date(),
    tiles: [],
    filters: { dimensions: [], metrics: [], tableCalculations: [] },
    tabs: [],
    spaceUuid: 'space-uuid',
    spaceName: 'Test Space',
    views: 0,
    firstViewedAt: null,
    pinnedListUuid: null,
    pinnedListOrder: null,
    slug: 'test-dashboard',
    dashboardVersionId: 1,
    versionUuid: 'version-uuid',
    verification: null,
    colorPaletteUuid: null,
    owner: null,
} as DashboardDAO;

const makeCommentRow = (userUuid: string) => ({
    userUuid,
    dashboardTileUuid: 'tile-uuid',
    replyTo: null,
    mentions: [],
});

const baseUser = {
    email: 'test@test.com',
    firstName: 'Test',
    lastName: 'User',
    organizationUuid: 'org-uuid',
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
    isActive: true,
    abilityRules: [],
    createdAt: new Date(),
    updatedAt: new Date(),
};

// User WITH manage permission on DashboardComments
const adminUser: SessionUser = {
    ...baseUser,
    userUuid: 'admin-uuid',
    ability: new Ability<PossibleAbilities>([
        {
            subject: 'DashboardComments',
            action: ['view', 'create', 'manage'],
        },
    ]),
};

// User WITHOUT manage permission (comment owner scenario)
const ownerUser: SessionUser = {
    ...baseUser,
    userUuid: 'owner-uuid',
    ability: new Ability<PossibleAbilities>([
        {
            subject: 'DashboardComments',
            action: ['view', 'create'],
        },
    ]),
};

// User who is neither admin nor owner
const otherUser: SessionUser = {
    ...baseUser,
    userUuid: 'other-uuid',
    ability: new Ability<PossibleAbilities>([
        {
            subject: 'DashboardComments',
            action: ['view', 'create'],
        },
    ]),
};

// --- Mocks ---

const dashboardModel = {
    getByIdOrSlug: vi.fn(async () => dashboard),
};

const commentModel = {
    getComment: vi.fn(async () => makeCommentRow('owner-uuid')),
    deleteComment: vi.fn(async () => undefined),
    resolveComment: vi.fn(async () => undefined),
    unresolveComment: vi.fn(async () => undefined),
    createComment: vi.fn(
        async (...args: Parameters<CommentModel['createComment']>) => ({
            commentId: 'comment-uuid',
            mentions: args[6],
        }),
    ),
    findCommentsForDashboard: vi.fn(async () => ({})),
    findUsersThatCommentedInDashboardTile: vi.fn<
        CommentModel['findUsersThatCommentedInDashboardTile']
    >(async () => []),
};

const notificationsService = {
    raise: vi.fn<NotificationsService['raise']>(async () => undefined),
};

const userModel = {
    getUserDetailsByUuid: vi.fn(async () => ({
        userUuid: 'owner-uuid',
        firstName: 'Test',
        lastName: 'User',
    })),
    findSessionUserAndOrgByUuid:
        vi.fn<UserModel['findSessionUserAndOrgByUuid']>(),
};

const spacePermissionService = {
    can: vi.fn(async () => true),
    canNonActorView: SpacePermissionService.prototype.canNonActorView,
    resolveAccess: vi.fn<SpacePermissionService['resolveAccess']>(),
};

describe('CommentService', () => {
    let service: CommentService;
    let logBypassEventSpy: import('vitest').MockInstance;
    let analyticsTrackSpy: import('vitest').MockInstance;

    beforeEach(() => {
        vi.clearAllMocks();
        service = new CommentService({
            lightdashConfig: lightdashConfigMock,
            analytics: analyticsMock,
            dashboardModel: dashboardModel as unknown as DashboardModel,
            commentModel: commentModel as unknown as CommentModel,
            notificationsService,
            userModel: userModel as unknown as UserModel,
            spacePermissionService:
                spacePermissionService as unknown as SpacePermissionService,
        });
        logBypassEventSpy = vi.spyOn(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            service as any,
            'logBypassEvent',
        );
        analyticsTrackSpy = vi.spyOn(analyticsMock, 'track');
    });

    describe('createComment', () => {
        const viewerAbility = (userUuid: string) =>
            defineUserAbility(
                {
                    userUuid,
                    organizationUuid: 'org-uuid',
                    role: OrganizationMemberRole.VIEWER,
                    roleUuid: undefined,
                },
                [],
            );
        const orgMembers: Record<string, SessionUser['ability']> = {
            'viewer-uuid': viewerAbility('viewer-uuid'),
            'no-space-access-uuid': viewerAbility('no-space-access-uuid'),
            'no-space-permission-uuid': new Ability<PossibleAbilities>([
                { subject: 'DashboardComments', action: 'view' },
            ]),
            'no-comments-permission-uuid': new Ability<PossibleAbilities>([
                { subject: 'Space', action: 'view' },
                { subject: 'Dashboard', action: 'view' },
            ]),
        };

        beforeEach(() => {
            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...dashboard,
                tiles: [
                    {
                        uuid: 'tile-uuid',
                        type: DashboardTileTypes.MARKDOWN,
                        properties: { title: 'Tile', content: '' },
                        x: 0,
                        y: 0,
                        w: 1,
                        h: 1,
                        tabUuid: undefined,
                    },
                ],
            });
            userModel.findSessionUserAndOrgByUuid.mockImplementation(
                async (userUuid) => {
                    const ability = orgMembers[userUuid];
                    if (!ability) throw new InvalidUser('Not in organization');
                    return { ...baseUser, userUuid, ability };
                },
            );
            spacePermissionService.resolveAccess.mockImplementation(
                async (userUuid) => ({
                    organizationUuid: 'org-uuid',
                    projectUuid: 'project-uuid',
                    inheritsFromOrgOrProject: false,
                    access:
                        userUuid === 'no-space-access-uuid'
                            ? []
                            : [
                                  {
                                      userUuid,
                                      role: SpaceMemberRole.VIEWER,
                                      hasDirectAccess: true,
                                      projectRole: undefined,
                                      inheritedRole: undefined,
                                      inheritedFrom: undefined,
                                  },
                              ],
                    admins: [],
                    directOnly: false,
                }),
            );
        });

        it.each([
            ['top-level comment', null],
            ['reply', 'parent-comment-uuid'],
        ])(
            'saves and notifies only mentioned users who can read the dashboard comments in a %s',
            async (_, replyTo) => {
                await expect(
                    service.createComment(
                        ownerUser,
                        'dashboard-uuid',
                        'tile-uuid',
                        'Hello',
                        '<p>Hello</p>',
                        replyTo,
                        [
                            'other-org-uuid',
                            'no-space-access-uuid',
                            'no-space-permission-uuid',
                            'no-comments-permission-uuid',
                            'viewer-uuid',
                        ],
                    ),
                ).resolves.toBe('comment-uuid');

                const savedComment =
                    await commentModel.createComment.mock.results[0].value;
                expect(savedComment.mentions).toEqual(['viewer-uuid']);
                expect(
                    notificationsService.raise,
                ).toHaveBeenCalledExactlyOnceWith(
                    expect.objectContaining({
                        recipients: { 'viewer-uuid': 'mention' },
                    }),
                );
            },
        );

        it('notifies earlier commenters of the same dashboard once, as mentioned if they are', async () => {
            // Both dashboards have the same tile uuid
            const commenters: Record<string, string[]> = {
                'dashboard-uuid': ['viewer-uuid', 'participant-uuid'],
                'duplicate-uuid': ['duplicate-commenter-uuid'],
            };
            commentModel.findUsersThatCommentedInDashboardTile.mockImplementationOnce(
                async (dashboardUuid) => commenters[dashboardUuid],
            );

            await service.createComment(
                ownerUser,
                'dashboard-uuid',
                'tile-uuid',
                'Hello',
                '<p>Hello</p>',
                null,
                ['viewer-uuid', 'viewer-uuid'],
            );

            expect(notificationsService.raise).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({
                    recipients: {
                        'viewer-uuid': 'mention',
                        'participant-uuid': 'participant',
                    },
                }),
            );
        });
    });

    describe('resolveComment', () => {
        it.each([
            [true, 'resolveComment'],
            [false, 'unresolveComment'],
        ] as const)(
            'passes the canonical dashboard uuid when resolved is %s',
            async (resolved, method) => {
                await service.resolveComment(
                    adminUser,
                    'dashboard-slug',
                    'comment-uuid',
                    resolved,
                );

                expect(commentModel.getComment).toHaveBeenCalledWith(
                    'dashboard-uuid',
                    'comment-uuid',
                );
                expect(commentModel[method]).toHaveBeenCalledWith(
                    'dashboard-uuid',
                    'comment-uuid',
                );
            },
        );

        it('does not mutate or track when the comment is outside the dashboard', async () => {
            commentModel.getComment.mockRejectedValueOnce(
                new NotFoundError('Comment not found'),
            );

            await expect(
                service.resolveComment(
                    adminUser,
                    'dashboard-uuid',
                    'foreign-comment-uuid',
                    true,
                ),
            ).rejects.toThrow(NotFoundError);

            expect(commentModel.resolveComment).not.toHaveBeenCalled();
            expect(commentModel.unresolveComment).not.toHaveBeenCalled();
            expect(analyticsTrackSpy).not.toHaveBeenCalled();
        });
    });

    describe('deleteComment', () => {
        it('allows admin to delete any comment without bypass event', async () => {
            await service.deleteComment(
                adminUser,
                'dashboard-slug',
                'comment-uuid',
            );

            expect(commentModel.getComment).toHaveBeenCalledWith(
                'dashboard-uuid',
                'comment-uuid',
            );
            expect(commentModel.deleteComment).toHaveBeenCalledWith(
                'dashboard-uuid',
                'comment-uuid',
            );
            expect(logBypassEventSpy).not.toHaveBeenCalled();
        });

        it('allows owner to delete their own comment and logs bypass event', async () => {
            await service.deleteComment(
                ownerUser,
                'dashboard-uuid',
                'comment-uuid',
            );

            expect(commentModel.deleteComment).toHaveBeenCalledWith(
                'dashboard-uuid',
                'comment-uuid',
            );
            expect(logBypassEventSpy).toHaveBeenCalledWith(
                ownerUser,
                'delete',
                {
                    type: 'DashboardComments',
                    organizationUuid: 'org-uuid',
                    projectUuid: 'project-uuid',
                    metadata: { dashboardName: 'Test Dashboard' },
                },
            );
        });

        it('throws ForbiddenError for non-owner non-admin', async () => {
            await expect(
                service.deleteComment(
                    otherUser,
                    'dashboard-uuid',
                    'comment-uuid',
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(commentModel.deleteComment).not.toHaveBeenCalled();
            expect(logBypassEventSpy).not.toHaveBeenCalled();
        });

        it('does not throw ForbiddenError after owner deletes own comment (bug fix)', async () => {
            // Verifies the fix for the old bug where owner deletion
            // succeeded but ForbiddenError was still thrown
            const result = service.deleteComment(
                ownerUser,
                'dashboard-uuid',
                'comment-uuid',
            );

            await expect(result).resolves.not.toThrow();
            expect(commentModel.deleteComment).toHaveBeenCalledWith(
                'dashboard-uuid',
                'comment-uuid',
            );
        });

        it('throws ForbiddenError when user lacks space access', async () => {
            spacePermissionService.can.mockResolvedValueOnce(false);

            await expect(
                service.deleteComment(
                    ownerUser,
                    'dashboard-uuid',
                    'comment-uuid',
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(commentModel.deleteComment).not.toHaveBeenCalled();
        });

        it('does not mutate or track when the comment is outside the dashboard', async () => {
            commentModel.getComment.mockRejectedValueOnce(
                new NotFoundError('Comment not found'),
            );

            await expect(
                service.deleteComment(
                    adminUser,
                    'dashboard-uuid',
                    'foreign-comment-uuid',
                ),
            ).rejects.toThrow(NotFoundError);

            expect(commentModel.deleteComment).not.toHaveBeenCalled();
            expect(analyticsTrackSpy).not.toHaveBeenCalled();
        });
    });
});
