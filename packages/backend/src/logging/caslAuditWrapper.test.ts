import { defineAbility, subject } from '@casl/ability';
import { ForcedSubject, type AnyObject } from '@casl/ability/dist/types/types';
import {
    CaslSubjectNames,
    OrganizationMemberRole,
    type Account,
    type ImpersonationContext,
} from '@lightdash/common';
import { type AuditLogEvent } from './auditLog';
import {
    CaslAuditWrapper,
    createActorFromAccount,
    type AuditableUser,
    type AuditLogger,
} from './caslAuditWrapper';

// Test subjects
const createDashboard = (uuid: string, attributes: AnyObject = {}) =>
    subject('Dashboard', {
        organizationUuid: 'test-org-uuid',
        metadata: { dashboardUuid: uuid },
        ...attributes,
    });

const createSavedChart = (uuid: string, attributes: AnyObject = {}) =>
    subject('SavedChart', {
        organizationUuid: 'test-org-uuid',
        metadata: { savedChartUuid: uuid },
        ...attributes,
    });

describe('CaslAuditWrapper', () => {
    // Create a user with only the required fields for AuditableUser
    const mockUser: AuditableUser = {
        userUuid: 'test-user-uuid',
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'User',
        organizationUuid: 'test-org-uuid',
        role: OrganizationMemberRole.MEMBER,
    };

    // Use function to create fresh instances for each test
    const createMockLogger = (): import('vitest').Mock<
        (event: AuditLogEvent) => void
    > => vi.fn<(event: AuditLogEvent) => void>();

    // Tests run with a simple set of mock abilities - this does not test the real abilities/permissions in Lightdash
    const createTestAbility = () =>
        defineAbility((can, cannot) => {
            // Simple rule
            can('read', 'Dashboard');

            // Rule with conditions
            can('update', 'Dashboard', { authorId: mockUser.userUuid });

            // Rule with reason
            can('delete', 'Dashboard', { authorId: mockUser.userUuid }).because(
                'User is the author',
            );

            // Forbidden rule with conditions
            cannot('read', 'Dashboard', {
                inheritsFromOrgOrProject: false,
            }).because('Private dashboards are not readable');

            // Rule with multiple conditions
            can('manage', 'SavedChart', {
                authorId: mockUser.userUuid,
                status: 'published',
            });
        });

    // Create a new wrapper for each test - cast ability to avoid complex type issues
    const createWrapper = (
        mockLogger: import('vitest').Mock<(event: AuditLogEvent) => void>,
    ) =>
        new CaslAuditWrapper(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            createTestAbility() as any,
            mockUser,
            {
                ip: '127.0.0.1',
                userAgent: 'test-agent',
                requestId: 'test-request-id',
                auditLogger: mockLogger as AuditLogger,
            },
        );

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('direct grant provenance', () => {
        const grant = {
            userUuid: mockUser.userUuid,
            role: 'editor',
            grantedVia: 'dashboard',
            grantSourceUuid: 'grant-dashboard',
        };
        const provenance = [
            {
                grantedVia: 'dashboard',
                grantSourceUuid: 'grant-dashboard',
            },
        ];
        const createGrantWrapper = (auditEnabled = true) => {
            const logger = createMockLogger();
            const ability = defineAbility((can, cannot) => {
                can(['view', 'update'], 'Dashboard', {
                    access: {
                        $elemMatch: {
                            userUuid: mockUser.userUuid,
                            role: 'editor',
                        },
                    },
                });
                can('view', 'Dashboard', {
                    access: {
                        $elemMatch: {
                            userUuid: mockUser.userUuid,
                            role: 'viewer',
                        },
                    },
                });
                can(['view', 'update'], 'Dashboard', { isAdmin: true });
                cannot('update', 'Dashboard', { locked: true });
            });
            return {
                logger,
                wrapper: new CaslAuditWrapper(ability, mockUser, {
                    auditLogger: logger,
                    auditEnabled,
                }),
            };
        };

        it.each(['view', 'update'])(
            'records the source of a grant-dependent %s',
            (action) => {
                const { logger, wrapper } = createGrantWrapper();
                expect(
                    wrapper.can(
                        action,
                        createDashboard('content', { access: [grant] }),
                    ),
                ).toBe(true);
                expect(logger.mock.calls[0][0].resource.metadata).toEqual({
                    dashboardUuid: 'content',
                    directGrants: provenance,
                });
            },
        );

        it('records an editor grant when inherited access only permits viewing', () => {
            const { logger, wrapper } = createGrantWrapper();
            const dashboard = createDashboard('content', {
                access: [
                    { userUuid: mockUser.userUuid, role: 'viewer' },
                    grant,
                ],
            });
            expect(wrapper.can('view', dashboard)).toBe(true);
            expect(logger.mock.calls[0][0].resource.metadata).toEqual({
                dashboardUuid: 'content',
            });
            expect(wrapper.cannot('update', dashboard)).toBe(false);
            expect(logger.mock.calls[1][0].resource.metadata).toEqual({
                dashboardUuid: 'content',
                directGrants: provenance,
            });
        });

        it.each([
            {
                name: 'administrator',
                attributes: { isAdmin: true, access: [grant] },
                allowed: true,
            },
            {
                name: 'inherited editor',
                attributes: {
                    access: [
                        { userUuid: mockUser.userUuid, role: 'editor' },
                        grant,
                    ],
                },
                allowed: true,
            },
            {
                name: 'denied action',
                attributes: { locked: true, access: [grant] },
                allowed: false,
            },
            {
                name: 'another user',
                attributes: { access: [{ ...grant, userUuid: 'other-user' }] },
                allowed: false,
            },
            {
                name: 'insufficient role',
                attributes: { access: [{ ...grant, role: 'viewer' }] },
                allowed: false,
            },
            {
                name: 'legacy grant without source',
                attributes: {
                    access: [{ ...grant, grantSourceUuid: undefined }],
                },
                allowed: true,
            },
        ])(
            'does not attribute $name to a direct grant',
            ({ attributes, allowed }) => {
                const { logger, wrapper } = createGrantWrapper();
                expect(
                    wrapper.can(
                        'update',
                        createDashboard('content', attributes),
                    ),
                ).toBe(allowed);
                expect(logger.mock.calls[0][0].resource.metadata).toEqual({
                    dashboardUuid: 'content',
                });
            },
        );

        it('deduplicates user and group grants and excludes insufficient grants', () => {
            const { logger, wrapper } = createGrantWrapper();
            expect(
                wrapper.can(
                    'update',
                    createDashboard('content', {
                        access: [
                            grant,
                            { ...grant },
                            {
                                ...grant,
                                role: 'viewer',
                                grantSourceUuid: 'unrelated',
                            },
                            {
                                ...grant,
                                userUuid: 'other-user',
                                grantSourceUuid: 'other-user-grant',
                            },
                        ],
                    }),
                ),
            ).toBe(true);
            expect(logger.mock.calls[0][0].resource.metadata).toEqual({
                dashboardUuid: 'content',
                directGrants: provenance,
            });
        });

        it('keeps grant provenance on each resource in a bulk event', () => {
            const { logger, wrapper } = createGrantWrapper();
            expect(
                wrapper.canBulk('update', [
                    createDashboard('one', { access: [grant] }),
                    createDashboard('two', {
                        access: [
                            { ...grant, grantSourceUuid: 'second-dashboard' },
                        ],
                    }),
                    createDashboard('three', {
                        access: [
                            { userUuid: mockUser.userUuid, role: 'editor' },
                        ],
                    }),
                ]),
            ).toEqual([true, true, true]);
            expect(logger.mock.calls[0][0].resource.metadata).toEqual({
                resources: [
                    { dashboardUuid: 'one', directGrants: provenance },
                    {
                        dashboardUuid: 'two',
                        directGrants: [
                            {
                                grantedVia: 'dashboard',
                                grantSourceUuid: 'second-dashboard',
                            },
                        ],
                    },
                    { dashboardUuid: 'three' },
                ],
            });
        });

        it('preserves decisions with auditing disabled', () => {
            const { logger, wrapper } = createGrantWrapper(false);
            expect(
                wrapper.can(
                    'update',
                    createDashboard('content', { access: [grant] }),
                ),
            ).toBe(true);
            expect(
                wrapper.canBulk('update', [
                    createDashboard('content', { access: [grant] }),
                ]),
            ).toEqual([true]);
            expect(logger).not.toHaveBeenCalled();
        });
    });

    describe('can method', () => {
        it('should return the same result as the original ability', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const ability = createTestAbility();

            const publicDashboard = createDashboard('1', {
                authorId: 'someone-else',
            });
            const userDashboard = createDashboard('2', {
                authorId: mockUser.userUuid,
            });
            const privateDashboard = createDashboard('3', {
                inheritsFromOrgOrProject: false,
            });

            // Test various scenarios
            expect(wrapper.can('read', publicDashboard)).toBe(
                ability.can('read', publicDashboard),
            );
            expect(wrapper.can('update', userDashboard)).toBe(
                ability.can('update', userDashboard),
            );
            expect(wrapper.can('update', publicDashboard)).toBe(
                ability.can('update', publicDashboard),
            );
            expect(wrapper.can('read', privateDashboard)).toBe(
                ability.can('read', privateDashboard),
            );
        });

        it('should evaluate the relevant rule only once', () => {
            const mockLogger = createMockLogger();
            const ability = createTestAbility();
            const relevantRuleFor = vi.spyOn(ability, 'relevantRuleFor');
            const wrapper = new CaslAuditWrapper(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                ability as any,
                mockUser,
                { auditLogger: mockLogger },
            );

            expect(wrapper.can('read', createDashboard('1'))).toBe(true);
            expect(relevantRuleFor).toHaveBeenCalledTimes(1);
        });

        it('should log the audit event with allowed status when permission is granted', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const userDashboard = createDashboard('2', {
                authorId: mockUser.userUuid,
            });

            // Act
            wrapper.can('update', userDashboard);

            // Assert
            expect(mockLogger).toHaveBeenCalledTimes(1);

            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.actor.uuid).toBe(mockUser.userUuid);
            expect(loggedEvent.action).toBe('update');
            expect(loggedEvent.resource.type).toBe('Dashboard');
            expect(loggedEvent.resource.metadata?.dashboardUuid).toBe('2');
            expect(loggedEvent.status).toBe('allowed');
            expect(loggedEvent.context.ip).toBe('127.0.0.1');
            expect(loggedEvent.context.userAgent).toBe('test-agent');
            expect(loggedEvent.context.requestId).toBe('test-request-id');
        });

        it('should log the audit event with denied status when permission is denied', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const privateDashboard = createDashboard('3', {
                inheritsFromOrgOrProject: false,
            });

            // Act
            wrapper.can('read', privateDashboard);

            // Assert
            expect(mockLogger).toHaveBeenCalledTimes(1);

            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.actor.uuid).toBe(mockUser.userUuid);
            expect(loggedEvent.action).toBe('read');
            expect(loggedEvent.resource.type).toBe('Dashboard');
            expect(loggedEvent.resource.metadata?.dashboardUuid).toBe('3');
            expect(loggedEvent.status).toBe('denied');
        });

        it('should include the reason when provided by a rule', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const userDashboard = createDashboard('2', {
                authorId: mockUser.userUuid,
            });

            // Act
            wrapper.can('delete', userDashboard);

            // Assert
            expect(mockLogger).toHaveBeenCalledTimes(1);

            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.reason).toBe('User is the author');
        });

        it('should include properly formatted rule conditions', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const userDashboard = createDashboard('2', {
                authorId: mockUser.userUuid,
            });

            // Act
            wrapper.can('update', userDashboard);

            // Assert
            expect(mockLogger).toHaveBeenCalledTimes(1);

            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.ruleConditions).toBe(
                JSON.stringify({ authorId: mockUser.userUuid }),
            );
        });

        it('should include complex rule conditions correctly', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const userSavedChart = createSavedChart('1', {
                authorId: mockUser.userUuid,
                status: 'published',
            });

            // Act
            wrapper.can('manage', userSavedChart);

            // Assert
            expect(mockLogger).toHaveBeenCalledTimes(1);

            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.ruleConditions).toBe(
                JSON.stringify({
                    authorId: mockUser.userUuid,
                    status: 'published',
                }),
            );
        });
    });

    describe('cannot method', () => {
        it('should return the same result as the original ability', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const ability = createTestAbility();

            const publicDashboard = createDashboard('1', {
                authorId: 'someone-else',
            });
            const userDashboard = createDashboard('2', {
                authorId: mockUser.userUuid,
            });
            const privateDashboard = createDashboard('3', {
                inheritsFromOrgOrProject: false,
            });

            // Test various scenarios
            expect(wrapper.cannot('read', publicDashboard)).toBe(
                ability.cannot('read', publicDashboard),
            );
            expect(wrapper.cannot('update', userDashboard)).toBe(
                ability.cannot('update', userDashboard),
            );
            expect(wrapper.cannot('update', publicDashboard)).toBe(
                ability.cannot('update', publicDashboard),
            );
            expect(wrapper.cannot('read', privateDashboard)).toBe(
                ability.cannot('read', privateDashboard),
            );
        });

        it('should log the audit event with denied status when permission is denied', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const privateDashboard = createDashboard('3', {
                inheritsFromOrgOrProject: false,
            });

            // Act
            wrapper.cannot('read', privateDashboard);

            // Assert
            expect(mockLogger).toHaveBeenCalledTimes(1);

            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.actor.uuid).toBe(mockUser.userUuid);
            expect(loggedEvent.action).toBe('read');
            expect(loggedEvent.resource.type).toBe('Dashboard');
            expect(loggedEvent.resource.metadata?.dashboardUuid).toBe('3');
            expect(loggedEvent.status).toBe('denied');
        });

        it('should log the audit event with allowed status when permission is granted', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const publicDashboard = createDashboard('1');

            // Act
            wrapper.cannot('read', publicDashboard);

            // Assert
            expect(mockLogger).toHaveBeenCalledTimes(1);

            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.status).toBe('allowed');
        });

        it('should include the reason from cannot rules', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const privateDashboard = createDashboard('3', {
                inheritsFromOrgOrProject: false,
            });

            // Act
            wrapper.cannot('read', privateDashboard);

            // Assert
            expect(mockLogger).toHaveBeenCalledTimes(1);

            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.reason).toBe(
                'Private dashboards are not readable',
            );
        });
    });

    describe('canBulk method', () => {
        it('returns results in subject order and groups audit events by rule', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const subjects = [
                createDashboard('allowed-1'),
                createDashboard('denied', {
                    inheritsFromOrgOrProject: false,
                }),
                createDashboard('allowed-2'),
            ];

            expect(wrapper.canBulk('read', subjects)).toEqual([
                true,
                false,
                true,
            ]);
            expect(mockLogger).toHaveBeenCalledTimes(2);

            const allowedEvent = mockLogger.mock.calls
                .map(([event]) => event)
                .find(({ status }) => status === 'allowed');
            expect(allowedEvent?.resource.metadata).toEqual({
                resources: [
                    { dashboardUuid: 'allowed-1' },
                    { dashboardUuid: 'allowed-2' },
                ],
            });
            expect(allowedEvent?.ruleConditions).toBeUndefined();

            const deniedEvent = mockLogger.mock.calls
                .map(([event]) => event)
                .find(({ status }) => status === 'denied');
            expect(deniedEvent?.resource.metadata).toEqual({
                resources: [{ dashboardUuid: 'denied' }],
            });
            expect(deniedEvent?.reason).toBe(
                'Private dashboards are not readable',
            );
            expect(deniedEvent?.ruleConditions).toBeUndefined();
        });

        it('omits project scope when a rule group spans projects', () => {
            const mockLogger = createMockLogger();
            const ability = defineAbility((can) => can('read', 'Project'));
            const wrapper = new CaslAuditWrapper(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                ability as any,
                mockUser,
                { auditLogger: mockLogger },
            );

            wrapper.canBulk('read', [
                subject('Project', {
                    organizationUuid: 'test-org-uuid',
                    projectUuid: 'project-1',
                    metadata: { projectUuid: 'project-1' },
                }),
                subject('Project', {
                    organizationUuid: 'test-org-uuid',
                    projectUuid: 'project-2',
                    metadata: { projectUuid: 'project-2' },
                }),
            ]);

            expect(mockLogger).toHaveBeenCalledTimes(1);
            expect(
                mockLogger.mock.calls[0][0].resource.projectUuid,
            ).toBeUndefined();
            expect(mockLogger.mock.calls[0][0].resource.metadata).toEqual({
                resources: [
                    { projectUuid: 'project-1' },
                    { projectUuid: 'project-2' },
                ],
            });
        });

        it('splits rule groups by resource type and organization', () => {
            const mockLogger = createMockLogger();
            const ability = defineAbility((can) =>
                can('read', ['Dashboard', 'SavedChart']),
            );
            const wrapper = new CaslAuditWrapper(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                ability as any,
                mockUser,
                { auditLogger: mockLogger },
            );

            wrapper.canBulk('read', [
                createDashboard('dashboard-1'),
                createSavedChart('chart-1'),
                createDashboard('dashboard-2', {
                    organizationUuid: 'other-org-uuid',
                }),
            ]);

            expect(mockLogger).toHaveBeenCalledTimes(3);
            expect(
                mockLogger.mock.calls.map(([event]) => ({
                    type: event.resource.type,
                    organizationUuid: event.resource.organizationUuid,
                })),
            ).toEqual(
                expect.arrayContaining([
                    {
                        type: 'Dashboard',
                        organizationUuid: 'test-org-uuid',
                    },
                    {
                        type: 'SavedChart',
                        organizationUuid: 'test-org-uuid',
                    },
                    {
                        type: 'Dashboard',
                        organizationUuid: 'other-org-uuid',
                    },
                ]),
            );
        });

        it('does not construct audit events when auditing is disabled', () => {
            const mockLogger = createMockLogger();
            const wrapper = new CaslAuditWrapper(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                createTestAbility() as any,
                mockUser,
                { auditLogger: mockLogger, auditEnabled: false },
            );

            expect(
                wrapper.canBulk('read', [createDashboard('allowed')]),
            ).toEqual([true]);
            expect(mockLogger).not.toHaveBeenCalled();
        });
    });

    describe('rules property', () => {
        it('should expose the original ability rules', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const ability = createTestAbility();

            expect(wrapper.rules).toEqual(ability.rules);
        });
    });

    describe('default logger', () => {
        it('should not throw if no logger is provided', () => {
            // Use type assertion to satisfy the compiler
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const ability = createTestAbility() as any;
            const wrapperWithoutLogger = new CaslAuditWrapper(
                ability,
                mockUser,
            );
            const userDashboard = createDashboard('2', {
                authorId: mockUser.userUuid,
            });

            // Act & Assert - should not throw
            expect(() =>
                wrapperWithoutLogger.can('update', userDashboard),
            ).not.toThrow();
        });
    });

    describe('audit logging resilience', () => {
        it('should return correct result when audit logger throws on can()', () => {
            const throwingLogger = vi.fn(() => {
                throw new Error('Logging infrastructure down');
            }) as unknown as import('vitest').Mock<
                (event: AuditLogEvent) => void
            >;

            const wrapper = new CaslAuditWrapper(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                createTestAbility() as any,
                mockUser,
                { auditLogger: throwingLogger as AuditLogger },
            );

            const dashboard = createDashboard('1');
            expect(wrapper.can('read', dashboard)).toBe(true);
            expect(throwingLogger).toHaveBeenCalledTimes(1);
        });

        it('should return correct result when audit logger throws on cannot()', () => {
            const throwingLogger = vi.fn(() => {
                throw new Error('Logging infrastructure down');
            }) as unknown as import('vitest').Mock<
                (event: AuditLogEvent) => void
            >;

            const wrapper = new CaslAuditWrapper(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                createTestAbility() as any,
                mockUser,
                { auditLogger: throwingLogger as AuditLogger },
            );

            const dashboard = createDashboard('1');
            expect(wrapper.cannot('read', dashboard)).toBe(false);
            expect(throwingLogger).toHaveBeenCalledTimes(1);
        });

        it('should return denied result correctly when audit logger throws', () => {
            const throwingLogger = vi.fn(() => {
                throw new Error('Logging infrastructure down');
            }) as unknown as import('vitest').Mock<
                (event: AuditLogEvent) => void
            >;

            const wrapper = new CaslAuditWrapper(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                createTestAbility() as any,
                mockUser,
                { auditLogger: throwingLogger as AuditLogger },
            );

            const privateDashboard = createDashboard('3', {
                inheritsFromOrgOrProject: false,
            });
            expect(wrapper.can('read', privateDashboard)).toBe(false);
            expect(wrapper.cannot('read', privateDashboard)).toBe(true);
        });
    });

    describe('capability checks (no resource uuid)', () => {
        it('should handle subjects without uuid', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);

            const capabilitySubject = subject('Dashboard', {
                organizationUuid: 'test-org-uuid',
                projectUuid: 'test-project-uuid',
            }) as ForcedSubject<CaslSubjectNames> & {
                organizationUuid: string;
            };

            wrapper.can('read', capabilitySubject);

            expect(mockLogger).toHaveBeenCalledTimes(1);
            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.resource.metadata).toBeUndefined();
            expect(loggedEvent.resource.type).toBe('Dashboard');
            expect(loggedEvent.resource.organizationUuid).toBe('test-org-uuid');
        });
    });

    describe('createResourceFromSubject behavior', () => {
        it('should forward metadata object directly', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);

            const s = subject('Dashboard', {
                organizationUuid: 'test-org-uuid',
                metadata: {
                    dashboardUuid: 'meta-uuid',
                    dashboardName: 'meta-name',
                },
            });

            wrapper.can('read', s);

            const { resource } = mockLogger.mock.calls[0][0];
            expect(resource.metadata).toEqual({
                dashboardUuid: 'meta-uuid',
                dashboardName: 'meta-name',
            });
        });

        it('should have undefined metadata when absent on the subject', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);

            const s = subject('Dashboard', {
                organizationUuid: 'test-org-uuid',
            });

            wrapper.can('read', s);

            const { resource } = mockLogger.mock.calls[0][0];
            expect(resource.metadata).toBeUndefined();
        });
    });

    describe('bare-string subjects', () => {
        it('should return the same result as the raw ability for can() with bare-string subject', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const ability = createTestAbility();

            expect(wrapper.can('read', 'Dashboard')).toBe(
                ability.can('read', 'Dashboard'),
            );
        });

        it('should return the same result as the raw ability for cannot() with bare-string subject', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);
            const ability = createTestAbility();

            expect(wrapper.cannot('read', 'Dashboard')).toBe(
                ability.cannot('read', 'Dashboard'),
            );
        });

        it('should log audit event with type from bare-string subject', () => {
            const mockLogger = createMockLogger();
            const wrapper = createWrapper(mockLogger);

            wrapper.can('read', 'Dashboard');

            expect(mockLogger).toHaveBeenCalledTimes(1);
            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.resource.type).toBe('Dashboard');
            expect(loggedEvent.resource.organizationUuid).toBe('unknown');
            expect(loggedEvent.resource.metadata).toBeUndefined();
            expect(loggedEvent.resource.projectUuid).toBeUndefined();
        });

        it('should return true for bare-string when conditional rules exist (can-create-somewhere semantics)', () => {
            const conditionalAbility = defineAbility((can) => {
                can('create', 'SavedChart', {
                    authorId: mockUser.userUuid,
                    status: 'published',
                });
            });

            const mockLogger = createMockLogger();
            const wrapper = new CaslAuditWrapper(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                conditionalAbility as any,
                mockUser,
                { auditLogger: mockLogger as AuditLogger },
            );

            expect(wrapper.can('create', 'SavedChart')).toBe(true);
            expect(wrapper.cannot('create', 'SavedChart')).toBe(false);

            expect(mockLogger).toHaveBeenCalledTimes(2);
            const loggedEvent = mockLogger.mock.calls[0][0];
            expect(loggedEvent.status).toBe('allowed');
            expect(loggedEvent.resource.type).toBe('SavedChart');
        });

        it('should not throw when audit logger fails on bare-string subject', () => {
            const throwingLogger = vi.fn(() => {
                throw new Error('Logging infrastructure down');
            }) as unknown as import('vitest').Mock<
                (event: AuditLogEvent) => void
            >;

            const wrapper = new CaslAuditWrapper(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                createTestAbility() as any,
                mockUser,
                { auditLogger: throwingLogger as AuditLogger },
            );

            expect(wrapper.can('read', 'Dashboard')).toBe(true);
            expect(throwingLogger).toHaveBeenCalledTimes(1);
        });
    });

    describe('createActorFromAccount impersonation', () => {
        const impersonation: ImpersonationContext = {
            adminId: 'admin-001',
            adminEmail: 'admin@example.com',
            adminFirstName: 'Jane',
            adminLastName: 'Admin',
            adminRole: OrganizationMemberRole.ADMIN,
        };

        const buildSessionAccount = (overrides: {
            authType: 'session' | 'pat' | 'oauth' | 'service-account';
            withImpersonation: boolean;
        }): Account =>
            ({
                authentication:
                    overrides.authType === 'service-account'
                        ? {
                              type: 'service-account',
                              source: 'src',
                              serviceAccountUuid: 'sa-uuid',
                              serviceAccountDescription: 'ci-deploy',
                          }
                        : { type: overrides.authType, source: 'src' },
                organization: { organizationUuid: 'org-uuid' },
                user: {
                    id: 'user-789',
                    type: 'registered',
                    userUuid: 'user-789',
                    email: 'user@example.com',
                    firstName: 'Target',
                    lastName: 'User',
                    role: OrganizationMemberRole.VIEWER,
                    ...(overrides.withImpersonation ? { impersonation } : {}),
                },
                isAnonymousUser: () => false,
                isServiceAccount: () =>
                    overrides.authType === 'service-account',
            }) as unknown as Account;

        it('should populate impersonatedBy on session actor when impersonation is present', () => {
            const account = buildSessionAccount({
                authType: 'session',
                withImpersonation: true,
            });
            const actor = createActorFromAccount(account);

            expect(actor.type).toBe('session');
            if (actor.type !== 'session') return;
            expect(actor.impersonatedBy).toEqual({
                uuid: 'admin-001',
                email: 'admin@example.com',
                firstName: 'Jane',
                lastName: 'Admin',
                role: OrganizationMemberRole.ADMIN,
            });
        });

        it('should omit impersonatedBy on session actor when impersonation is absent', () => {
            const account = buildSessionAccount({
                authType: 'session',
                withImpersonation: false,
            });
            const actor = createActorFromAccount(account);

            expect(actor.type).toBe('session');
            if (actor.type !== 'session') return;
            expect(actor.impersonatedBy).toBeUndefined();
        });

        it('should not propagate impersonation onto PAT actors', () => {
            const account = buildSessionAccount({
                authType: 'pat',
                withImpersonation: true,
            });
            const actor = createActorFromAccount(account);

            expect(actor.type).toBe('pat');
            if (actor.type !== 'pat') return;
            expect(actor.impersonatedBy).toBeUndefined();
        });

        it('should not propagate impersonation onto OAuth actors', () => {
            const account = buildSessionAccount({
                authType: 'oauth',
                withImpersonation: true,
            });
            const actor = createActorFromAccount(account);

            expect(actor.type).toBe('oauth');
            if (actor.type !== 'oauth') return;
            expect(actor.impersonatedBy).toBeUndefined();
        });

        it('should map service-account UUID and description from authentication', () => {
            const account = buildSessionAccount({
                authType: 'service-account',
                withImpersonation: false,
            });
            const actor = createActorFromAccount(account);

            expect(actor.type).toBe('service-account');
            if (actor.type !== 'service-account') return;
            expect(actor.uuid).toBe('sa-uuid');
            expect(actor.description).toBe('ci-deploy');
            expect(actor.organizationUuid).toBe('org-uuid');
            expect(actor.organizationRole).toBe(OrganizationMemberRole.VIEWER);
        });
    });
});

describe('CaslAuditWrapper stored owner provenance', () => {
    const actorOrg = '11111111-1111-4111-8111-111111111111';
    const otherOrg = '22222222-2222-4222-8222-222222222222';
    const user: AuditableUser = {
        userUuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Example',
        organizationUuid: actorOrg,
        role: OrganizationMemberRole.EDITOR,
    };
    const ability = () =>
        defineAbility((can, cannot) => {
            can('view', 'Group', { organizationUuid: actorOrg });
            can('update', 'Group', { organizationUuid: actorOrg });
            cannot('update', 'Group', { isProtected: true }).because(
                'Protected group',
            );
            can('view', 'Organization');
            can('view', 'Space', { storedOwnerOrganizationUuid: otherOrg });
        });
    const wrapper = (auditEnabled: boolean, logger = vi.fn()) =>
        new CaslAuditWrapper(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            ability() as any,
            user,
            { auditLogger: logger as AuditLogger, auditEnabled },
        );
    const subjects = [
        subject('Group', { organizationUuid: actorOrg }),
        subject('Group', { organizationUuid: otherOrg }),
        subject('Group', { organizationUuid: actorOrg, isProtected: true }),
        subject('Space', { organizationUuid: actorOrg }),
        subject('Space', { organizationUuid: otherOrg }),
    ] as unknown as (ForcedSubject<CaslSubjectNames> & {
        organizationUuid: string;
        metadata: Record<string, unknown>;
    })[];
    const storedOwners = [undefined, null, actorOrg, otherOrg, 'unknown'];
    const actions = ['view', 'update', 'delete'];

    it.each([true, false])(
        'returns the same decisions with and without a stored owner (audit enabled: %s)',
        (auditEnabled) => {
            actions.forEach((action) => {
                subjects.forEach((target) => {
                    const expected = wrapper(auditEnabled).can(action, target);
                    storedOwners.forEach((storedOwner) => {
                        const view =
                            wrapper(auditEnabled).withStoredOwner(storedOwner);
                        expect(view.can(action, target)).toBe(expected);
                        expect(view.cannot(action, target)).toBe(!expected);
                    });
                });
                const expectedBulk = wrapper(auditEnabled).canBulk(
                    action,
                    subjects,
                );
                storedOwners.forEach((storedOwner) => {
                    expect(
                        wrapper(auditEnabled).canBulk(
                            action,
                            subjects,
                            subjects.map(() => ({
                                storedOwnerOrganizationUuid:
                                    storedOwner ?? undefined,
                            })),
                        ),
                    ).toEqual(expectedBulk);
                });
            });
        },
    );

    it('never lets the stored owner reach the permission rules', () => {
        const target = subject('Space', {
            organizationUuid: actorOrg,
        }) as unknown as ForcedSubject<CaslSubjectNames> & {
            organizationUuid: string;
        };
        expect(
            wrapper(true).withStoredOwner(otherOrg).can('view', target),
        ).toBe(false);
        expect(target).not.toHaveProperty('storedOwnerOrganizationUuid');
    });

    it('records a stored owner only when it is an organization identifier', () => {
        const logger = vi.fn();
        const audited = wrapper(true, logger);
        const target = subjects[0];
        audited.withStoredOwner(actorOrg).can('view', target);
        audited.withStoredOwner('unknown').can('view', target);
        audited.can('view', target);

        expect(
            logger.mock.calls.map(
                ([event]) => event.resource.storedOwnerOrganizationUuid,
            ),
        ).toEqual([actorOrg, undefined, undefined]);
        expect(logger.mock.calls[2][0].resource).not.toHaveProperty(
            'storedOwnerOrganizationUuid',
        );
    });

    it('separates bulk resources whose stored owners differ or are absent', () => {
        const logger = vi.fn();
        const group = (uuid: string) =>
            subject('Group', {
                organizationUuid: actorOrg,
                metadata: { groupUuid: uuid },
            }) as unknown as (typeof subjects)[number];

        wrapper(true, logger).canBulk(
            'view',
            [group('g1'), group('g2')],
            [
                { storedOwnerOrganizationUuid: actorOrg },
                { storedOwnerOrganizationUuid: actorOrg },
            ],
        );
        wrapper(true, logger).canBulk(
            'view',
            [group('g1'), group('g2')],
            [
                { storedOwnerOrganizationUuid: actorOrg },
                { storedOwnerOrganizationUuid: otherOrg },
            ],
        );
        wrapper(true, logger).canBulk(
            'view',
            [group('g1'), group('g2')],
            [{ storedOwnerOrganizationUuid: actorOrg }, undefined],
        );

        expect(
            logger.mock.calls.map(([event]) => ({
                storedOwner: event.resource.storedOwnerOrganizationUuid,
                resources: event.resource.metadata?.resources,
            })),
        ).toEqual([
            {
                storedOwner: actorOrg,
                resources: [{ groupUuid: 'g1' }, { groupUuid: 'g2' }],
            },
            { storedOwner: actorOrg, resources: [{ groupUuid: 'g1' }] },
            { storedOwner: otherOrg, resources: [{ groupUuid: 'g2' }] },
            { storedOwner: actorOrg, resources: [{ groupUuid: 'g1' }] },
            { storedOwner: undefined, resources: [{ groupUuid: 'g2' }] },
        ]);
    });
});

describe('CaslAuditWrapper bulk stored owner spelling', () => {
    it('treats case-variant spellings of one stored owner as shared', () => {
        const actorOrg = 'abcdef01-aaaa-4bbb-8ccc-dddddddddddd';
        const logger = vi.fn();
        const wrapper = new CaslAuditWrapper(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            defineAbility((can) => can('view', 'Group')) as any,
            {
                userUuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                organizationUuid: actorOrg,
                role: OrganizationMemberRole.EDITOR,
            } as AuditableUser,
            { auditLogger: logger as AuditLogger },
        );
        const group = (uuid: string) =>
            subject('Group', {
                organizationUuid: actorOrg,
                metadata: { groupUuid: uuid },
            }) as unknown as ForcedSubject<CaslSubjectNames> & {
                organizationUuid: string;
                metadata: Record<string, unknown>;
            };

        wrapper.canBulk(
            'view',
            [group('g1'), group('g2')],
            [
                { storedOwnerOrganizationUuid: actorOrg },
                { storedOwnerOrganizationUuid: actorOrg.toUpperCase() },
            ],
        );

        expect(logger).toHaveBeenCalledTimes(1);
        expect(
            logger.mock.calls[0][0].resource.storedOwnerOrganizationUuid,
        ).toBe(actorOrg);
    });
});
