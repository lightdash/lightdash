import { Ability } from '@casl/ability';
import { type PossibleAbilities, type SessionUser } from '@lightdash/common';
import { Writable } from 'stream';
import * as winston from 'winston';
import { defaultSessionUser } from '../auth/account/account.mock';
import { GroupsService } from '../services/GroupService';
import type { AuditLogEvent } from './auditLog';
import { registerAuditProjectOrganizationLookup } from './auditResourceOwner';
import { logStoredFileServed } from './dataAccessAudit';
import Logger from './logger';
import { formatters, logAuditEvent, winstonLogger } from './winston';

const ACTOR_ORG = 'abcdef01-aaaa-4bbb-8ccc-dddddddddddd';
const OTHER_ORG = 'fedcba98-eeee-4fff-8aaa-bbbbbbbbbbbb';
const OTHER_PROJECT = 'c0ffee00-cccc-4ddd-8eee-ffffffffffff';
const GROUP = '90000000-0000-4000-8000-000000000001';

type Entry = Record<string, unknown> & {
    level?: string;
    status?: string;
    actor?: { organizationUuid?: string };
    resource?: Record<string, unknown>;
};

const viewer: SessionUser = {
    ...defaultSessionUser,
    organizationUuid: ACTOR_ORG,
    ability: new Ability<PossibleAbilities>([
        { subject: 'Group', action: ['view'] },
    ]),
};

const groups = (organizationUuid: string) =>
    Object.assign(Object.create(GroupsService.prototype), {
        logger: Logger,
        groupsModel: {
            getGroup: vi.fn(async () => ({
                uuid: GROUP,
                name: 'Example group',
                organizationUuid,
            })),
        },
    }) as GroupsService;

const event = (resource: AuditLogEvent['resource']): AuditLogEvent => ({
    id: 'e0000000-0000-4000-8000-000000000001',
    timestamp: '2026-12-24T10:00:00.000Z',
    actor: {
        type: 'session',
        uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        organizationUuid: ACTOR_ORG,
        organizationRole: 'editor',
    },
    action: 'view',
    resource,
    context: {},
    status: 'allowed',
});

describe('audit lines state the stored owner', () => {
    let logSpy: ReturnType<typeof vi.spyOn>;
    const audit = (): Entry[] =>
        logSpy.mock.calls
            .map(([entry]: unknown[]) => entry as Entry)
            .filter((entry: Entry) => entry?.level === 'audit');

    beforeEach(() => {
        logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        vi.spyOn(winstonLogger, 'isLevelEnabled').mockReturnValue(true);
    });

    afterEach(() => {
        registerAuditProjectOrganizationLookup(undefined);
        vi.restoreAllMocks();
    });

    it('takes the owner of a group from the row the service loaded', async () => {
        await groups(OTHER_ORG).get(viewer, GROUP);

        expect(audit()).toEqual([
            expect.objectContaining({
                status: 'allowed',
                organizationRelation: 'different',
                crossOrganization: true,
                resource: expect.objectContaining({
                    type: 'Group',
                    organizationUuid: OTHER_ORG,
                    storedOwnerOrganizationUuid: OTHER_ORG,
                }),
            }),
        ]);
    });

    it('says same and not crossing for a group of the caller organization', async () => {
        await groups(ACTOR_ORG).get(viewer, GROUP);

        expect(audit()[0]).toMatchObject({
            organizationRelation: 'same',
            crossOrganization: false,
            resource: { storedOwnerOrganizationUuid: ACTOR_ORG },
        });
    });

    it('marks a row whose project belongs to another organization as crossing', async () => {
        registerAuditProjectOrganizationLookup(async () => OTHER_ORG);
        logAuditEvent(
            event({
                type: 'SavedChart',
                organizationUuid: ACTOR_ORG,
                projectUuid: OTHER_PROJECT,
            }),
        );
        await vi.waitFor(() => expect(audit()).toHaveLength(1));

        expect(audit()[0]).toMatchObject({
            organizationRelation: 'different',
            crossOrganization: true,
            resource: { projectOrganizationUuid: OTHER_ORG },
        });
    });

    it('always writes organizationRelation, and never false crossing without a confirmed owner', async () => {
        registerAuditProjectOrganizationLookup(async () => undefined);
        logAuditEvent(
            event({ type: 'Dashboard', organizationUuid: 'unknown' }),
        );
        logAuditEvent(
            event({ type: 'InviteLink', organizationUuid: ACTOR_ORG }),
        );
        logAuditEvent(
            event({
                type: 'Dashboard',
                organizationUuid: ACTOR_ORG,
                projectUuid: OTHER_PROJECT,
            }),
        );
        await vi.waitFor(() => expect(audit()).toHaveLength(3));

        expect(
            audit().map((line) => ({
                relation: line.organizationRelation,
                crossOrganization: line.crossOrganization,
            })),
        ).toEqual([
            { relation: 'unknown', crossOrganization: undefined },
            { relation: 'unknown', crossOrganization: false },
            { relation: 'unknown', crossOrganization: undefined },
        ]);
        expect(audit()[2]).not.toHaveProperty('crossOrganization');
    });

    it('records the visitor of an anonymous file link with an unknown organization', () => {
        logStoredFileServed({
            requester: null,
            requestContext: undefined,
            organizationUuid: OTHER_ORG,
            projectUuid: null,
            fileType: 'csv',
            sizeBytes: null,
            link: { kind: 'download_file', id: 'example-link' },
        });

        expect(audit()[0]).toMatchObject({
            actor: { type: 'anonymous', organizationUuid: 'unknown' },
            organizationRelation: 'unknown',
        });
        expect(audit()[0]).not.toHaveProperty('crossOrganization');
    });

    it('contains a failed delayed write without rejecting or logging the error text', async () => {
        const unhandled: unknown[] = [];
        const onUnhandled = (reason: unknown) => unhandled.push(reason);
        process.on('unhandledRejection', onUnhandled);
        registerAuditProjectOrganizationLookup(async () => OTHER_ORG);
        logSpy.mockImplementation(((entry: unknown) => {
            if (
                typeof entry === 'object' &&
                (entry as Entry).level === 'audit'
            ) {
                throw new Error(`write failed for ${OTHER_ORG}`);
            }
            return winstonLogger;
        }) as unknown as typeof winstonLogger.log);

        logAuditEvent(
            event({
                type: 'Dashboard',
                organizationUuid: ACTOR_ORG,
                projectUuid: OTHER_PROJECT,
            }),
        );
        await new Promise((resolve) => {
            setTimeout(resolve, 30);
        });
        process.off('unhandledRejection', onUnhandled);

        expect(unhandled).toEqual([]);
        expect(logSpy).toHaveBeenCalledWith(
            'warn',
            'Failed to write audit event',
            {
                action: 'view',
                resourceType: 'Dashboard',
                errorCategory: 'error',
            },
        );
    });
});

describe('the written line', () => {
    it('uses the exact field names and a lower-case stored owner', async () => {
        const lines: string[] = [];
        const transport = new winston.transports.Stream({
            stream: new Writable({
                write(chunk, _encoding, callback) {
                    lines.push(String(chunk));
                    callback();
                },
            }),
            format: formatters.json,
            level: 'audit',
        });
        const silenced = winstonLogger.transports.filter((t) => !t.silent);
        silenced.forEach((t) => Object.assign(t, { silent: true }));
        winstonLogger.add(transport);
        try {
            await groups(OTHER_ORG.toUpperCase()).get(viewer, GROUP);
        } finally {
            winstonLogger.remove(transport);
            silenced.forEach((t) => Object.assign(t, { silent: false }));
        }

        const written = JSON.parse(lines[0]);
        expect(written).toMatchObject({
            actor: { organizationUuid: ACTOR_ORG },
            resource: {
                type: 'Group',
                organizationUuid: OTHER_ORG.toUpperCase(),
                storedOwnerOrganizationUuid: OTHER_ORG,
            },
            organizationRelation: 'different',
            crossOrganization: true,
        });
        expect(written.resource).not.toHaveProperty('projectOrganizationUuid');
    });
});
