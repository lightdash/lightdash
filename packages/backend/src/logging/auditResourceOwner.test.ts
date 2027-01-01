import { vi } from 'vitest';
import type { AuditLogEvent } from './auditLog';
import {
    getAuditOwnership,
    registerAuditProjectOrganizationLookup,
    resolveAuditOwnership,
} from './auditResourceOwner';

const actorOrg = '11111111-1111-4111-8111-111111111111';
const otherOrg = '22222222-2222-4222-8222-222222222222';
const projectUuid = '33333333-3333-4333-8333-333333333333';

const buildEvent = (
    resource: Partial<AuditLogEvent['resource']> = {},
    actorOrganizationUuid = actorOrg,
): AuditLogEvent => ({
    id: 'event-uuid',
    timestamp: '2026-12-14T12:00:00.000Z',
    actor: {
        type: 'session',
        uuid: 'user-uuid',
        organizationUuid: actorOrganizationUuid,
        organizationRole: 'admin',
    },
    action: 'manage',
    resource: {
        type: 'Validation',
        organizationUuid: actorOrg,
        projectUuid,
        ...resource,
    },
    context: {},
    status: 'allowed',
});

describe('getAuditOwnership', () => {
    it('flags a project owned by another organization even when the resource names the actor organization', () => {
        expect(getAuditOwnership(buildEvent(), otherOrg)).toEqual({
            projectOrganizationUuid: otherOrg,
            crossOrganization: true,
            resourceOrganizationMismatch: true,
            organizationRelation: 'different',
        });
    });

    it('reports no mismatch when the project belongs to the actor organization', () => {
        expect(getAuditOwnership(buildEvent(), actorOrg)).toEqual({
            projectOrganizationUuid: actorOrg,
            crossOrganization: false,
            resourceOrganizationMismatch: false,
            organizationRelation: 'same',
        });
    });

    it('flags a resource in another organization without a project owner', () => {
        expect(
            getAuditOwnership(
                buildEvent({
                    organizationUuid: otherOrg,
                    projectUuid: undefined,
                }),
                undefined,
            ),
        ).toEqual({ crossOrganization: true, organizationRelation: 'unknown' });
    });

    it('uses the project owner when the resource organization is unknown', () => {
        expect(
            getAuditOwnership(
                buildEvent({ organizationUuid: 'unknown' }),
                otherOrg,
            ),
        ).toEqual({
            projectOrganizationUuid: otherOrg,
            crossOrganization: true,
            organizationRelation: 'different',
        });
    });

    it.each(['unknown', ''])(
        'omits the flag when the actor organization is "%s"',
        (actorOrganizationUuid) => {
            expect(
                getAuditOwnership(
                    buildEvent({}, actorOrganizationUuid),
                    otherOrg,
                ),
            ).toEqual({
                projectOrganizationUuid: otherOrg,
                resourceOrganizationMismatch: true,
                organizationRelation: 'unknown',
            });
        },
    );

    it('omits the flag when no resource organization is known', () => {
        expect(
            getAuditOwnership(
                buildEvent({
                    organizationUuid: 'unknown',
                    projectUuid: undefined,
                }),
                undefined,
            ),
        ).toEqual({ organizationRelation: 'unknown' });
    });
});

describe('organizationRelation', () => {
    it('says unknown when only the caller-supplied organization differs', () => {
        expect(
            getAuditOwnership(
                buildEvent({
                    organizationUuid: otherOrg,
                    projectUuid: undefined,
                }),
                undefined,
            ).organizationRelation,
        ).toBe('unknown');
    });

    it('says same when the stored owner stated by the service is the actor organization', () => {
        expect(
            getAuditOwnership(
                buildEvent({
                    projectUuid: undefined,
                    storedOwnerOrganizationUuid: actorOrg,
                }),
                undefined,
            ),
        ).toEqual({ crossOrganization: false, organizationRelation: 'same' });
    });

    it('says different, and flags crossOrganization, when the stated stored owner differs', () => {
        expect(
            getAuditOwnership(
                buildEvent({
                    projectUuid: undefined,
                    storedOwnerOrganizationUuid: otherOrg,
                }),
                undefined,
            ),
        ).toEqual({
            crossOrganization: true,
            organizationRelation: 'different',
        });
    });

    it.each(['unknown', '', 'not-a-uuid'])(
        'ignores a stored owner of "%s"',
        (storedOwnerOrganizationUuid) => {
            expect(
                getAuditOwnership(
                    buildEvent({
                        projectUuid: undefined,
                        storedOwnerOrganizationUuid,
                    }),
                    undefined,
                ).organizationRelation,
            ).toBe('unknown');
        },
    );

    it.each(['unknown', ''])(
        'says unknown when the actor organization is "%s"',
        (actorOrganizationUuid) => {
            expect(
                getAuditOwnership(
                    buildEvent(
                        { storedOwnerOrganizationUuid: otherOrg },
                        actorOrganizationUuid,
                    ),
                    otherOrg,
                ).organizationRelation,
            ).toBe('unknown');
        },
    );

    it('leaves the #185 fields unchanged when no stored owner is stated', () => {
        const organizations = [actorOrg, otherOrg, 'unknown', ''];
        organizations.forEach((actorOrganization) =>
            organizations.forEach((resourceOrganization) =>
                [actorOrg, otherOrg, undefined].forEach((projectOwner) => {
                    const { organizationRelation: _relation, ...legacyFields } =
                        getAuditOwnership(
                            buildEvent(
                                { organizationUuid: resourceOrganization },
                                actorOrganization,
                            ),
                            projectOwner,
                        );
                    const knownOrganizations = [
                        projectOwner,
                        /^[0-9a-f-]{36}$/.test(resourceOrganization)
                            ? resourceOrganization
                            : undefined,
                    ].filter((uuid) => uuid !== undefined);
                    const actorKnown = /^[0-9a-f-]{36}$/.test(
                        actorOrganization,
                    );
                    expect(legacyFields).toEqual({
                        ...(projectOwner !== undefined && {
                            projectOrganizationUuid: projectOwner,
                        }),
                        ...(actorKnown &&
                            knownOrganizations.length > 0 && {
                                crossOrganization: knownOrganizations.some(
                                    (uuid) => uuid !== actorOrganization,
                                ),
                            }),
                        ...(projectOwner !== undefined &&
                            knownOrganizations.length === 2 && {
                                resourceOrganizationMismatch:
                                    projectOwner !== resourceOrganization,
                            }),
                    });
                }),
            ),
        );
    });

    it('never contradicts crossOrganization', () => {
        const organizations = [actorOrg, otherOrg, 'unknown', ''];
        organizations.forEach((actorOrganization) =>
            organizations.forEach((resourceOrganization) =>
                [...organizations, undefined].forEach((storedOwner) =>
                    [actorOrg, otherOrg, undefined].forEach((projectOwner) => {
                        const ownership = getAuditOwnership(
                            buildEvent(
                                {
                                    organizationUuid: resourceOrganization,
                                    storedOwnerOrganizationUuid: storedOwner,
                                },
                                actorOrganization,
                            ),
                            projectOwner,
                        );
                        if (ownership.organizationRelation === 'different') {
                            expect(ownership.crossOrganization).toBe(true);
                        }
                        if (ownership.organizationRelation !== 'unknown') {
                            expect(ownership.crossOrganization).toBeDefined();
                        }
                    }),
                ),
            ),
        );
    });
});

describe('resolveAuditOwnership', () => {
    afterEach(() => {
        registerAuditProjectOrganizationLookup(undefined);
        vi.useRealTimers();
    });

    it('returns synchronously without a lookup', () => {
        expect(resolveAuditOwnership(buildEvent())).toEqual({
            crossOrganization: false,
            organizationRelation: 'unknown',
        });
    });

    it('reads the owner once per project and then answers from the cache', async () => {
        const lookup = vi.fn().mockResolvedValue(otherOrg);
        registerAuditProjectOrganizationLookup(lookup);

        const [first, second] = await Promise.all([
            resolveAuditOwnership(buildEvent()),
            resolveAuditOwnership(buildEvent()),
        ]);
        const cached = resolveAuditOwnership(buildEvent());

        expect(first).toMatchObject({ crossOrganization: true });
        expect(second).toEqual(first);
        expect(cached).toEqual(first);
        expect(lookup).toHaveBeenCalledTimes(1);
        expect(lookup).toHaveBeenCalledWith(projectUuid);
    });

    it('skips the lookup when the project identifier is not a UUID', () => {
        const lookup = vi.fn();
        registerAuditProjectOrganizationLookup(lookup);

        expect(
            resolveAuditOwnership(buildEvent({ projectUuid: 'my-project' })),
        ).toEqual({
            crossOrganization: false,
            organizationRelation: 'unknown',
        });
        expect(lookup).not.toHaveBeenCalled();
    });

    it('records an unknown owner when the project does not exist', async () => {
        registerAuditProjectOrganizationLookup(
            vi.fn().mockResolvedValue(undefined),
        );

        await expect(resolveAuditOwnership(buildEvent())).resolves.toEqual({
            projectOrganizationUuid: 'unknown',
            organizationRelation: 'unknown',
        });
    });

    it('records an unknown owner when the lookup fails, and retries later', async () => {
        const lookup = vi
            .fn()
            .mockRejectedValueOnce(new Error('connection lost'))
            .mockResolvedValueOnce(otherOrg);
        registerAuditProjectOrganizationLookup(lookup);

        await expect(resolveAuditOwnership(buildEvent())).resolves.toEqual({
            projectOrganizationUuid: 'unknown',
            organizationRelation: 'unknown',
        });
        await expect(
            resolveAuditOwnership(buildEvent()),
        ).resolves.toMatchObject({
            projectOrganizationUuid: otherOrg,
            organizationRelation: 'different',
        });
    });

    it('still flags another organization when the owner is unknown', async () => {
        registerAuditProjectOrganizationLookup(
            vi.fn().mockResolvedValue(undefined),
        );

        await expect(
            resolveAuditOwnership(buildEvent({ organizationUuid: otherOrg })),
        ).resolves.toEqual({
            projectOrganizationUuid: 'unknown',
            crossOrganization: true,
            organizationRelation: 'unknown',
        });
    });

    it('records an unknown owner when the lookup does not answer in time', async () => {
        vi.useFakeTimers();
        registerAuditProjectOrganizationLookup(
            vi.fn().mockReturnValue(new Promise(() => {})),
        );

        const ownership = resolveAuditOwnership(buildEvent());
        await vi.advanceTimersByTimeAsync(2_000);

        await expect(ownership).resolves.toEqual({
            projectOrganizationUuid: 'unknown',
            organizationRelation: 'unknown',
        });
    });
});

describe('organizationRelation needs one consistent stored owner', () => {
    const hexActorOrg = 'abcdef01-aaaa-4bbb-8ccc-dddddddddddd';
    const hexOtherOrg = 'fedcba98-eeee-4fff-8aaa-bbbbbbbbbbbb';
    const hexThirdOrg = 'c0ffee00-cccc-4ddd-8eee-ffffffffffff';
    const upper = (uuid: string) => uuid.toUpperCase();
    const buildHexEvent = (
        resource: Partial<AuditLogEvent['resource']> = {},
        actorOrganizationUuid = hexActorOrg,
    ): AuditLogEvent => ({
        id: 'event-uuid',
        timestamp: '2026-12-14T12:00:00.000Z',
        actor: {
            type: 'session',
            uuid: 'user-uuid',
            organizationUuid: actorOrganizationUuid,
            organizationRole: 'admin',
        },
        action: 'manage',
        resource: {
            type: 'Validation',
            organizationUuid: hexActorOrg,
            projectUuid,
            ...resource,
        },
        context: {},
        status: 'allowed',
    });

    it('treats case-variant spellings of the same UUID as the same organization', () => {
        expect(
            getAuditOwnership(
                buildHexEvent({ projectUuid: undefined }, upper(hexActorOrg)),
                undefined,
            ).organizationRelation,
        ).toBe('unknown');
        expect(
            getAuditOwnership(
                buildHexEvent({}, upper(hexActorOrg)),
                hexActorOrg,
            ).organizationRelation,
        ).toBe('same');
        expect(
            getAuditOwnership(
                buildHexEvent({
                    projectUuid: undefined,
                    storedOwnerOrganizationUuid: upper(hexActorOrg),
                }),
                undefined,
            ).organizationRelation,
        ).toBe('same');
    });

    it('says unknown when the project owner and the stated stored owner conflict', () => {
        expect(
            getAuditOwnership(
                buildHexEvent({ storedOwnerOrganizationUuid: hexActorOrg }),
                hexOtherOrg,
            ).organizationRelation,
        ).toBe('unknown');
        expect(
            getAuditOwnership(
                buildHexEvent({ storedOwnerOrganizationUuid: hexOtherOrg }),
                hexActorOrg,
            ).organizationRelation,
        ).toBe('unknown');
    });

    it('says unknown when two conflicting stored owners both differ from the actor', () => {
        expect(
            getAuditOwnership(
                buildHexEvent({ storedOwnerOrganizationUuid: hexThirdOrg }),
                hexOtherOrg,
            ).organizationRelation,
        ).toBe('unknown');
    });

    it('agrees when both stored owners name the same organization in different case', () => {
        expect(
            getAuditOwnership(
                buildHexEvent({
                    storedOwnerOrganizationUuid: upper(hexOtherOrg),
                }),
                hexOtherOrg,
            ).organizationRelation,
        ).toBe('different');
        expect(
            getAuditOwnership(
                buildHexEvent({
                    storedOwnerOrganizationUuid: upper(hexActorOrg),
                }),
                hexActorOrg,
            ).organizationRelation,
        ).toBe('same');
    });

    it('never verifies from the caller-supplied organization, in any case', () => {
        [
            hexActorOrg,
            hexOtherOrg,
            upper(hexActorOrg),
            upper(hexOtherOrg),
        ].forEach((organizationUuid) =>
            expect(
                getAuditOwnership(
                    buildHexEvent({
                        organizationUuid,
                        projectUuid: undefined,
                    }),
                    undefined,
                ).organizationRelation,
            ).toBe('unknown'),
        );
    });

    it('compares organizations without regard to case in crossOrganization too', () => {
        expect(
            getAuditOwnership(
                buildHexEvent({}, upper(hexActorOrg)),
                hexActorOrg,
            ),
        ).toEqual({
            projectOrganizationUuid: hexActorOrg,
            crossOrganization: false,
            resourceOrganizationMismatch: false,
            organizationRelation: 'same',
        });
    });
});

describe('crossOrganization when the project owner is unknown', () => {
    afterEach(() => {
        registerAuditProjectOrganizationLookup(undefined);
    });

    it('stays out when nothing confirms the owner', async () => {
        registerAuditProjectOrganizationLookup(
            vi.fn().mockResolvedValue(undefined),
        );
        const ownership = await resolveAuditOwnership(buildEvent());
        expect(ownership).not.toHaveProperty('crossOrganization');
        expect(ownership.organizationRelation).toBe('unknown');
    });

    it('is false when a stored owner confirms the same organization', async () => {
        registerAuditProjectOrganizationLookup(
            vi.fn().mockResolvedValue(undefined),
        );
        await expect(
            resolveAuditOwnership(
                buildEvent({ storedOwnerOrganizationUuid: actorOrg }),
            ),
        ).resolves.toEqual({
            projectOrganizationUuid: 'unknown',
            crossOrganization: false,
            organizationRelation: 'same',
        });
    });

    it('is true when a stored owner differs', async () => {
        registerAuditProjectOrganizationLookup(
            vi.fn().mockResolvedValue(undefined),
        );
        await expect(
            resolveAuditOwnership(
                buildEvent({ storedOwnerOrganizationUuid: otherOrg }),
            ),
        ).resolves.toMatchObject({
            crossOrganization: true,
            organizationRelation: 'different',
        });
    });
});

describe('organizationRelation for an anonymous link requester', () => {
    it('says unknown, because the visitor organization is unknown', () => {
        const event = buildEvent({}, actorOrg);
        expect(
            getAuditOwnership(
                {
                    ...event,
                    actor: {
                        type: 'anonymous',
                        uuid: 'anonymous-link',
                        organizationUuid: 'unknown',
                    },
                },
                actorOrg,
            ),
        ).toEqual({
            projectOrganizationUuid: actorOrg,
            resourceOrganizationMismatch: false,
            organizationRelation: 'unknown',
        });
    });

    it('still verifies an embed viewer, whose organization comes from the embed', () => {
        const event = buildEvent({}, actorOrg);
        expect(
            getAuditOwnership(
                {
                    ...event,
                    actor: {
                        type: 'anonymous',
                        uuid: 'external::example-viewer-1',
                        organizationUuid: actorOrg,
                    },
                },
                actorOrg,
            ).organizationRelation,
        ).toBe('same');
    });
});
