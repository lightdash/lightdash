import { Ability, AbilityBuilder, subject } from '@casl/ability';
import {
    CreateEmbedJwt,
    FilterInteractivityValues,
    ForbiddenError,
    MemberAbility,
    OrganizationMemberRole,
    OssEmbed,
    SessionUser,
    UserAccessControls,
} from '@lightdash/common';
// Import the functions we want to test
import {
    fromJwt,
    fromSession,
    getAccountApiAccessContext,
    getAccountWriteContext,
    getEmbedActorChartSpaceUuids,
    getEmbedContentListingSpaceUuids,
} from './account';
import { defaultSessionUser } from './account.mock';
import { serializeAccount } from './serializeAccount';

describe('account', () => {
    describe('fromJwt', () => {
        const mockEmbed: OssEmbed = {
            organization: {
                organizationUuid: 'test-org-uuid',
                name: 'Test Organization',
            },
            projectUuid: 'test-project-uuid',
            encodedSecret: 'test-encoded-secret',
            dashboardUuids: ['test-dashboard-uuid'],
            allowAllDashboards: false,
            chartUuids: [],
            allowAllCharts: false,
            allowAllApps: false,
            appUuids: [],
            createdAt: '2021-01-01',
            user: {
                userUuid: 'test-user-uuid',
                firstName: 'Test',
                lastName: 'User',
            },
        };

        const mockDecodedToken: CreateEmbedJwt = {
            user: {
                externalId: 'external-user-123',
                email: 'external@example.com',
            },
            content: {
                type: 'dashboard',
                dashboardUuid: 'test-dashboard-uuid',
                dashboardFiltersInteractivity: {
                    enabled: true,
                    allowedFilters: ['department', 'region'],
                },
            },
        };

        const mockUserAttributes: UserAccessControls = {
            userAttributes: {
                department: ['engineering'],
                region: ['us-west'],
            },
            intrinsicUserAttributes: {
                email: 'external@example.com',
            },
        };

        it.each(['userUuid', 'serviceAccountUserUuid'] as const)(
            'uses %s scopes consistently in authorization and the serialized UI account',
            (actorField) => {
                const actorBuilder = new AbilityBuilder<MemberAbility>(Ability);
                actorBuilder.can(
                    'view',
                    [
                        'EmbedExplore',
                        'EmbedCsvExport',
                        'EmbedDashboardParameters',
                    ],
                    {
                        projectUuid: mockEmbed.projectUuid,
                    },
                );
                const decodedToken: CreateEmbedJwt = {
                    content: {
                        type: 'dashboard',
                        dashboardUuid: 'test-dashboard-uuid',
                        canExplore: false,
                        canExportCsv: false,
                        parameterInteractivity: { enabled: false },
                    },
                    writeActions: {
                        [actorField]: defaultSessionUser.userUuid,
                        spaceUuid: 'space',
                        permissionsMode: 'roles',
                    },
                };
                const original = structuredClone(decodedToken);
                const result = fromJwt({
                    decodedToken,
                    embed: mockEmbed,
                    source: 'test-jwt-token',
                    content: {
                        type: 'dashboard',
                        dashboardUuid: 'test-dashboard-uuid',
                        chartUuids: [],
                        explores: [],
                    },
                    userAttributes: mockUserAttributes,
                    embedWriteUser: {
                        ...defaultSessionUser,
                        ability: actorBuilder.build(),
                    },
                });

                expect(result.access.parameters).toEqual({ enabled: true });
                expect(
                    result.user.ability.can(
                        'view',
                        subject('EmbedExplore', {
                            projectUuid: mockEmbed.projectUuid,
                            organizationUuid:
                                mockEmbed.organization.organizationUuid,
                        }),
                    ),
                ).toBe(true);
                expect(serializeAccount(result)).toMatchObject({
                    user: { abilityRules: result.user.ability.rules },
                });
                expect(
                    result.user.ability.can(
                        'view',
                        subject('Explore', {
                            projectUuid: mockEmbed.projectUuid,
                            organizationUuid:
                                mockEmbed.organization.organizationUuid,
                        }),
                    ),
                ).toBe(true);
                expect(
                    result.user.ability.can(
                        'export',
                        subject('Dashboard', {
                            organizationUuid:
                                mockEmbed.organization.organizationUuid,
                            type: 'csv',
                        }),
                    ),
                ).toBe(true);
                expect(result.user.ability.can('manage', 'Organization')).toBe(
                    false,
                );
                expect(serializeAccount(result)).not.toHaveProperty(
                    'embedPermissions',
                );
                expect(
                    serializeAccount({
                        ...result,
                        user: { ...result.user, embedActorAccess: 'read' },
                    }).user,
                ).not.toHaveProperty('embedActorAccess');
                expect(result.authentication.data).toEqual(original);
                expect(decodedToken).toEqual(original);
            },
        );

        it.each([true, false])(
            'keeps the token parameter rules in roles mode when the actor can view parameters: %s',
            (canViewParameters) => {
                const actorBuilder = new AbilityBuilder<MemberAbility>(Ability);
                if (canViewParameters) {
                    actorBuilder.can('view', 'EmbedDashboardParameters', {
                        projectUuid: mockEmbed.projectUuid,
                    });
                }
                const result = fromJwt({
                    decodedToken: {
                        content: {
                            type: 'dashboard',
                            dashboardUuid: 'test-dashboard-uuid',
                            parameterInteractivity: {
                                enabled: !canViewParameters,
                                allowedParameters: ['region'],
                                hidden: true,
                                values: { tenant: 'acme' },
                            },
                        },
                        writeActions: {
                            userUuid: defaultSessionUser.userUuid,
                            spaceUuid: 'space',
                            permissionsMode: 'roles',
                        },
                    },
                    embed: mockEmbed,
                    source: 'test-jwt-token',
                    content: {
                        type: 'dashboard',
                        dashboardUuid: 'test-dashboard-uuid',
                        chartUuids: [],
                        explores: [],
                    },
                    userAttributes: mockUserAttributes,
                    embedWriteUser: {
                        ...defaultSessionUser,
                        ability: actorBuilder.build(),
                    },
                });

                expect(result.access.parameters).toEqual({
                    enabled: canViewParameters,
                    allowedParameters: ['region'],
                    hidden: true,
                    values: { tenant: 'acme' },
                });
            },
        );

        describe.each([undefined, 'default', 'roles'] as const)(
            'dashboard permission mode %s',
            (permissionsMode) => {
                it.each(['userUuid', 'serviceAccountUserUuid'] as const)(
                    'resolves structured controls independently for %s',
                    (actorField) => {
                        for (const enabled of [
                            false,
                            true,
                            FilterInteractivityValues.some,
                        ]) {
                            for (const scope of [
                                undefined,
                                'EmbedDashboardFilters',
                                'EmbedDashboardFilterAddition',
                                'EmbedDashboardParameters',
                            ] as const) {
                                const actor = new AbilityBuilder<MemberAbility>(
                                    Ability,
                                );
                                if (scope)
                                    actor.can('view', scope, {
                                        projectUuid: mockEmbed.projectUuid,
                                    });
                                const decodedToken: CreateEmbedJwt = {
                                    content: {
                                        type: 'dashboard',
                                        dashboardUuid: 'test-dashboard-uuid',
                                        dashboardFiltersInteractivity: {
                                            enabled,
                                            allowedFilters: ['department'],
                                            hidden: true,
                                            canAddFilters: enabled === true,
                                        },
                                        parameterInteractivity: {
                                            enabled: enabled === true,
                                        },
                                    },
                                    writeActions: {
                                        [actorField]:
                                            defaultSessionUser.userUuid,
                                        spaceUuid: 'space',
                                        permissionsMode,
                                    },
                                };
                                const original = structuredClone(decodedToken);
                                const result = fromJwt({
                                    decodedToken,
                                    embed: mockEmbed,
                                    source: 'test-jwt-token',
                                    content: {
                                        type: 'dashboard',
                                        dashboardUuid: 'test-dashboard-uuid',
                                        chartUuids: [],
                                        explores: [],
                                    },
                                    userAttributes: mockUserAttributes,
                                    embedWriteUser: {
                                        ...defaultSessionUser,
                                        ability: actor.build(),
                                    },
                                });
                                const roleFilterInteractivity =
                                    scope === 'EmbedDashboardFilters'
                                        ? FilterInteractivityValues.all
                                        : false;
                                expect(result.access.filtering).toEqual({
                                    enabled:
                                        permissionsMode === 'roles'
                                            ? roleFilterInteractivity
                                            : enabled,
                                    allowedFilters: ['department'],
                                    hidden: true,
                                    canAddFilters:
                                        permissionsMode === 'roles'
                                            ? scope ===
                                              'EmbedDashboardFilterAddition'
                                            : enabled === true,
                                });
                                expect(result.access.parameters).toEqual({
                                    enabled:
                                        permissionsMode === 'roles'
                                            ? scope ===
                                              'EmbedDashboardParameters'
                                            : enabled === true,
                                });
                                expect(result.access.controls).toEqual(
                                    mockUserAttributes,
                                );
                                expect(decodedToken).toEqual(original);
                            }
                        }
                    },
                );

                it('fails closed only in role mode when the actor cannot be resolved', () => {
                    const create = () =>
                        fromJwt({
                            decodedToken: {
                                ...mockDecodedToken,
                                writeActions: {
                                    userUuid: 'missing',
                                    spaceUuid: 'space',
                                    permissionsMode,
                                },
                            },
                            embed: mockEmbed,
                            source: 'test-jwt-token',
                            content: {
                                type: 'dashboard',
                                dashboardUuid: 'test-dashboard-uuid',
                                chartUuids: [],
                                explores: [],
                            },
                            userAttributes: mockUserAttributes,
                        });
                    if (permissionsMode === 'roles')
                        expect(create).toThrow(ForbiddenError);
                    else
                        expect(create().access.filtering).toEqual({
                            enabled: true,
                            allowedFilters: ['department', 'region'],
                        });
                });
            },
        );

        it('should create an ExternalAccount from JWT with user externalId', () => {
            const result = fromJwt({
                decodedToken: mockDecodedToken,
                embed: mockEmbed,
                source: 'test-jwt-token',
                content: {
                    type: 'dashboard',
                    dashboardUuid: 'test-dashboard-uuid',
                    chartUuids: [],
                    explores: [],
                },
                userAttributes: mockUserAttributes,
            });

            expect(result.authentication.type).toBe('jwt');
            expect(result.authentication.data).toBe(mockDecodedToken);
            expect(result.authentication.source).toBe('test-jwt-token');

            expect(result.organization).toEqual(mockEmbed.organization);

            expect(result.access.content.dashboardUuid).toBe(
                'test-dashboard-uuid',
            );
            expect(result.access.filtering).toEqual(
                mockDecodedToken.content.type === 'dashboard'
                    ? mockDecodedToken.content.dashboardFiltersInteractivity
                    : undefined,
            );
            expect(result.access.controls).toBe(mockUserAttributes);

            expect(result.user.id).toBe('external::external-user-123');
            expect(result.user.type).toBe('anonymous');
            expect(result.user.email).toBe('external@example.com');
            expect(result.user.isActive).toBe(true);
            expect(result.user.ability.can).toBeDefined();
            expect(result.user.abilityRules.length).toBeGreaterThan(0);
            expect(result.isAuthenticated()).toBe(true);
            expect(result.isJwtUser()).toBe(true);
            expect(result.isAnonymousUser()).toBe(true);
            expect(result.isRegisteredUser()).toBe(false);
            expect(result.isSessionUser()).toBe(false);
        });

        it('should create an ExternalAccount with anonymous ID when no externalId is provided', () => {
            const tokenWithoutExternalId: CreateEmbedJwt = {
                user: {
                    email: 'anonymous@example.com',
                },
                content: {
                    type: 'dashboard',
                    dashboardUuid: 'test-dashboard-uuid',
                    dashboardFiltersInteractivity: {
                        enabled: false,
                        allowedFilters: [],
                    },
                },
            };

            const result = fromJwt({
                decodedToken: tokenWithoutExternalId,
                embed: mockEmbed,
                source: 'anonymous-jwt-token',
                content: {
                    type: 'dashboard',
                    dashboardUuid: 'test-dashboard-uuid',
                    chartUuids: [],
                    explores: [],
                },
                userAttributes: mockUserAttributes,
            });

            expect(result.user.id).toMatch(
                new RegExp(
                    `^external::${mockEmbed.organization.organizationUuid}_[0-9a-f]{64}$`,
                ),
            );
            expect(result.user.id).not.toContain('anonymous-jwt-token');
            expect(result.user.email).toBe('anonymous@example.com');
            expect(result.isAuthenticated()).toBe(true);
        });

        it('should create an AnonymousAccount when user object is undefined', () => {
            const tokenWithoutUser: CreateEmbedJwt = {
                content: {
                    type: 'dashboard',
                    dashboardUuid: 'test-dashboard-uuid',
                    dashboardFiltersInteractivity: {
                        enabled: true,
                        allowedFilters: ['department'],
                    },
                },
            };

            const result = fromJwt({
                decodedToken: tokenWithoutUser,
                embed: mockEmbed,
                source: 'no-user-jwt-token',
                content: {
                    type: 'dashboard',
                    dashboardUuid: 'test-dashboard-uuid',
                    chartUuids: [],
                    explores: [],
                },
                userAttributes: mockUserAttributes,
            });

            expect(result.user.id).toMatch(
                new RegExp(
                    `^external::${mockEmbed.organization.organizationUuid}_[0-9a-f]{64}$`,
                ),
            );
            expect(result.user.id).not.toContain('no-user-jwt-token');
            expect(result.user.email).toBeUndefined();
            expect(result.isAuthenticated()).toBe(true);
        });

        it('derives a stable, per-token fallback ID that never embeds the JWT', () => {
            const signedJwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(
                JSON.stringify({ user: { email: 'viewer@customer.example' } }),
            ).toString('base64url')}.signature`;
            const build = (source: string) =>
                fromJwt({
                    decodedToken: {
                        user: { email: 'viewer@customer.example' },
                        content: {
                            type: 'dashboard',
                            dashboardUuid: 'test-dashboard-uuid',
                        },
                    },
                    embed: mockEmbed,
                    source,
                    content: {
                        type: 'dashboard',
                        dashboardUuid: 'test-dashboard-uuid',
                        chartUuids: [],
                        explores: [],
                    },
                    userAttributes: mockUserAttributes,
                }).user.id;

            const id = build(signedJwt);
            expect(build(signedJwt)).toBe(id);
            expect(build(`${signedJwt}x`)).not.toBe(id);
            expect(id).not.toContain('eyJ');
            expect(id).not.toContain(signedJwt.split('.')[1].slice(0, 16));
        });

        it('should handle empty userAttributes', () => {
            const emptyUserAttributes: UserAccessControls = {
                userAttributes: {},
                intrinsicUserAttributes: {},
            };

            const result = fromJwt({
                decodedToken: mockDecodedToken,
                embed: mockEmbed,
                source: 'test-jwt-token',
                content: {
                    type: 'dashboard',
                    dashboardUuid: 'test-dashboard-uuid',
                    chartUuids: [],
                    explores: [],
                },
                userAttributes: emptyUserAttributes,
            });

            expect(result.access.controls).toEqual(emptyUserAttributes);
        });
    });

    describe('fromSession', () => {
        const mockSessionUser: SessionUser = {
            userUuid: 'session-user-uuid',
            userId: 123,
            role: OrganizationMemberRole.DEVELOPER,
            email: 'session@example.com',
            firstName: 'Session',
            lastName: 'User',
            organizationUuid: 'session-org-uuid',
            organizationName: 'Session Organization',
            organizationCreatedAt: new Date('2024-01-01'),
            isActive: true,
            isTrackingAnonymized: false,
            isMarketingOptedIn: false,
            avatarUrl: null,
            avatarGradient: null,
            timezone: null,
            isSetupComplete: true,
            createdAt: new Date('2024-01-01'),
            updatedAt: new Date('2024-01-01'),
            ability: {
                can: vi.fn(),
                cannot: vi.fn(),
            } as unknown as MemberAbility,
            abilityRules: [{}] as AbilityBuilder<MemberAbility>['rules'],
        };

        it('should create a SessionAccount from session user', () => {
            const result = fromSession(mockSessionUser, 'session-cookie');

            expect(result.authentication.type).toBe('session');
            expect(result.authentication.source).toBe('session-cookie');

            expect(result.organization.organizationUuid).toBe(
                'session-org-uuid',
            );
            expect(result.organization.name).toBe('Session Organization');

            expect(result.user.id).toBe('session-user-uuid');
            expect(result.user.type).toBe('registered');
            expect(result.user.email).toBe('session@example.com');
            expect(result.user.firstName).toBe('Session');
            expect(result.user.lastName).toBe('User');
            expect(result.user.isActive).toBe(true);
            expect(result.user.isTrackingAnonymized).toBe(false);
            expect(result.user.isMarketingOptedIn).toBe(false);
            expect(result.user.isSetupComplete).toBe(true);
            expect(result.user.ability.can).toBeDefined();
            expect(result.user.abilityRules.length).toBeGreaterThan(0);
            expect(result.isAuthenticated()).toBe(true);
            expect(result.isJwtUser()).toBe(false);
            expect(result.isAnonymousUser()).toBe(false);
            expect(result.isRegisteredUser()).toBe(true);
            expect(result.isSessionUser()).toBe(true);
        });

        it('should handle session user with minimal required fields', () => {
            const minimalUser: SessionUser = {
                userUuid: 'minimal-user-uuid',
                userId: 456,
                email: 'minimal@example.com',
                firstName: 'Minimal',
                lastName: 'User',
                organizationUuid: 'minimal-org-uuid',
                organizationName: 'Minimal Organization',
                organizationCreatedAt: new Date(),
                role: OrganizationMemberRole.DEVELOPER,
                isActive: true,
                isTrackingAnonymized: false,
                isMarketingOptedIn: false,
                avatarUrl: null,
                avatarGradient: null,
                timezone: null,
                isSetupComplete: true,
                createdAt: new Date(),
                updatedAt: new Date(),
                ability: {} as MemberAbility,
                abilityRules: {} as AbilityBuilder<MemberAbility>['rules'],
            };

            const result = fromSession(minimalUser, 'minimal-cookie');

            expect(result.user.id).toBe('minimal-user-uuid');
            expect(result.user.email).toBe('minimal@example.com');
            expect(result.user.firstName).toBe('Minimal');
            expect(result.user.lastName).toBe('User');
            expect(result.organization.organizationUuid).toBe(
                'minimal-org-uuid',
            );
            expect(result.organization.name).toBe('Minimal Organization');
            expect(result.isAuthenticated()).toBe(true);
        });

        it('should handle session user with undefined email', () => {
            const userWithUndefinedEmail = {
                ...mockSessionUser,
                email: undefined,
            };

            const result = fromSession(userWithUndefinedEmail);

            expect(result.user.email).toBeUndefined();
            expect(result.isAuthenticated()).toBe(true);
        });
    });

    describe('getAccountWriteContext', () => {
        const mockSessionUser: SessionUser = {
            userUuid: 'session-user-uuid',
            userId: 123,
            role: OrganizationMemberRole.DEVELOPER,
            email: 'session@example.com',
            firstName: 'Session',
            lastName: 'User',
            organizationUuid: 'session-org-uuid',
            organizationName: 'Session Organization',
            organizationCreatedAt: new Date('2024-01-01'),
            isActive: true,
            isTrackingAnonymized: false,
            isMarketingOptedIn: false,
            avatarUrl: null,
            avatarGradient: null,
            timezone: null,
            isSetupComplete: true,
            createdAt: new Date('2024-01-01'),
            updatedAt: new Date('2024-01-01'),
            ability: {
                can: vi.fn(),
                cannot: vi.fn(),
            } as unknown as MemberAbility,
            abilityRules: [{}] as AbilityBuilder<MemberAbility>['rules'],
        };

        const buildJwtAccount = ({
            content = {
                type: 'dashboard',
                dashboardUuid: 'dashboard-uuid',
            } as CreateEmbedJwt['content'],
            writeActions,
            embedWriteUser,
        }: {
            content?: CreateEmbedJwt['content'];
            writeActions?: CreateEmbedJwt['writeActions'];
            embedWriteUser?: SessionUser;
        }) =>
            ({
                isJwtUser: () => true,
                authentication: {
                    type: 'jwt',
                    data: {
                        content,
                        writeActions,
                    },
                },
                embedWriteUser,
            }) as Parameters<typeof getAccountWriteContext>[0];

        it('returns the session user for registered accounts', () => {
            const account = fromSession(mockSessionUser, 'session-cookie');
            const context = getAccountWriteContext(account);

            expect(context.embedWriteActions).toBeUndefined();
            expect(context.user).toEqual(
                expect.objectContaining({
                    type: 'registered',
                    userUuid: account.user.userUuid,
                    organizationUuid: account.organization.organizationUuid,
                    email: account.user.email,
                }),
            );
        });

        it('rejects JWT accounts without write actions', () => {
            expect(() =>
                getAccountWriteContext(buildJwtAccount({})),
            ).toThrowError(ForbiddenError);
        });

        it('returns the embed write actor and space for write-action JWTs', () => {
            expect(
                getAccountWriteContext(
                    buildJwtAccount({
                        writeActions: {
                            spaceUuid: 'write-space-uuid',
                            userUuid: mockSessionUser.userUuid,
                        },
                        embedWriteUser: mockSessionUser,
                    }),
                ),
            ).toEqual({
                user: mockSessionUser,
                embedWriteActions: {
                    writeSpaceUuids: ['write-space-uuid'],
                },
            });
        });

        it('rejects apiAccess JWTs for write actions even when a write space is present', () => {
            expect(() =>
                getAccountWriteContext(
                    buildJwtAccount({
                        content: {
                            type: 'apiAccess',
                            serviceAccountUserUuid: mockSessionUser.userUuid,
                        },
                        writeActions: {
                            spaceUuid: 'write-space-uuid',
                            serviceAccountUserUuid: mockSessionUser.userUuid,
                        },
                        embedWriteUser: mockSessionUser,
                    }),
                ),
            ).toThrowError(ForbiddenError);
        });

        it('returns the embed service account actor for legacy service account write-action JWT API access', () => {
            expect(
                getAccountApiAccessContext(
                    buildJwtAccount({
                        writeActions: {
                            spaceUuid: 'write-space-uuid',
                            serviceAccountUserUuid: mockSessionUser.userUuid,
                        },
                        embedWriteUser: mockSessionUser,
                    }),
                ),
            ).toEqual({
                user: mockSessionUser,
            });
        });

        it('rejects user write-action JWTs for API access', () => {
            expect(() =>
                getAccountApiAccessContext(
                    buildJwtAccount({
                        writeActions: {
                            spaceUuid: 'write-space-uuid',
                            userUuid: mockSessionUser.userUuid,
                        },
                        embedWriteUser: mockSessionUser,
                    }),
                ),
            ).toThrowError(ForbiddenError);
        });

        describe('embed chart source spaces', () => {
            const writeActions = {
                spaceUuid: 'write-space-uuid',
                serviceAccountUserUuid: mockSessionUser.userUuid,
            };

            it('includes source spaces for dashboard tokens', () => {
                const account = buildJwtAccount({
                    writeActions: {
                        ...writeActions,
                        sourceSpaceUuids: ['source-space-uuid'],
                    },
                    embedWriteUser: mockSessionUser,
                });

                expect(getEmbedActorChartSpaceUuids(account)).toEqual([
                    'write-space-uuid',
                    'source-space-uuid',
                ]);
                expect(getEmbedContentListingSpaceUuids(account)).toEqual([
                    'write-space-uuid',
                    'source-space-uuid',
                ]);
            });

            it('includes source spaces for AI agent tokens', () => {
                const account = buildJwtAccount({
                    content: {
                        type: 'aiAgent',
                        agentUuid: 'agent-uuid',
                    },
                    writeActions: {
                        ...writeActions,
                        sourceSpaceUuids: ['source-space-uuid'],
                    },
                    embedWriteUser: mockSessionUser,
                });

                expect(getEmbedActorChartSpaceUuids(account)).toEqual([
                    'write-space-uuid',
                    'source-space-uuid',
                ]);
            });

            it('returns the source spaces of a read-only AI agent token', () => {
                const account = buildJwtAccount({
                    content: {
                        type: 'aiAgent',
                        agentUuid: 'agent-uuid',
                    },
                    writeActions: {
                        serviceAccountUserUuid: 'service-account-user-uuid',
                        sourceSpaceUuids: ['source-space-uuid'],
                    },
                    embedWriteUser: mockSessionUser,
                });

                expect(getEmbedActorChartSpaceUuids(account)).toEqual([
                    'source-space-uuid',
                ]);
            });

            it('ignores source spaces for non-dashboard tokens', () => {
                const account = buildJwtAccount({
                    content: {
                        type: 'chart',
                        contentId: 'chart-uuid',
                    },
                    writeActions: {
                        ...writeActions,
                        sourceSpaceUuids: ['source-space-uuid'],
                    },
                    embedWriteUser: mockSessionUser,
                });

                expect(getEmbedActorChartSpaceUuids(account)).toEqual([
                    'write-space-uuid',
                ]);
            });

            it('returns no spaces without a write actor', () => {
                const account = buildJwtAccount({
                    writeActions: {
                        ...writeActions,
                        sourceSpaceUuids: ['source-space-uuid'],
                    },
                });

                expect(getEmbedActorChartSpaceUuids(account)).toEqual([]);
            });

            it('leaves content listing unscoped without the claim', () => {
                const account = buildJwtAccount({
                    writeActions,
                    embedWriteUser: mockSessionUser,
                });

                expect(
                    getEmbedContentListingSpaceUuids(account),
                ).toBeUndefined();
            });

            it('ignores source spaces for apiAccess tokens without a write space', () => {
                const account = buildJwtAccount({
                    content: {
                        type: 'apiAccess',
                        serviceAccountUserUuid: mockSessionUser.userUuid,
                    },
                    writeActions: {
                        sourceSpaceUuids: ['source-space-uuid'],
                    } as CreateEmbedJwt['writeActions'],
                    embedWriteUser: mockSessionUser,
                });

                expect(getEmbedActorChartSpaceUuids(account)).toEqual([]);
                expect(
                    getEmbedContentListingSpaceUuids(account),
                ).toBeUndefined();
            });

            it('leaves content listing unscoped for registered accounts', () => {
                expect(
                    getEmbedContentListingSpaceUuids(
                        fromSession(mockSessionUser, 'session-cookie'),
                    ),
                ).toBeUndefined();
            });
        });
    });
});
