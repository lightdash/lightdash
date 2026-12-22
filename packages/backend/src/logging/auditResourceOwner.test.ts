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
        });
    });

    it('reports no mismatch when the project belongs to the actor organization', () => {
        expect(getAuditOwnership(buildEvent(), actorOrg)).toEqual({
            projectOrganizationUuid: actorOrg,
            crossOrganization: false,
            resourceOrganizationMismatch: false,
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
        ).toEqual({ crossOrganization: true });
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
        ).toEqual({});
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
        ).toEqual({ crossOrganization: false });
        expect(lookup).not.toHaveBeenCalled();
    });

    it('records an unknown owner when the project does not exist', async () => {
        registerAuditProjectOrganizationLookup(
            vi.fn().mockResolvedValue(undefined),
        );

        await expect(resolveAuditOwnership(buildEvent())).resolves.toEqual({
            projectOrganizationUuid: 'unknown',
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
        });
        await expect(
            resolveAuditOwnership(buildEvent()),
        ).resolves.toMatchObject({ projectOrganizationUuid: otherOrg });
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
        });
    });
});
