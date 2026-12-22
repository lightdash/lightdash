import { SchedulerFormat, type SchedulerAndTargets } from '@lightdash/common';
import ExecutionContext from 'node-execution-context';
import { PassThrough } from 'node:stream';
import { transports } from 'winston';
import { getAuditHashKeyId } from '../logging/hashAuditDestination';
import { formatters, winstonLogger } from '../logging/winston';
import {
    describeDeliveryTarget,
    logDeliveryChange,
    logDeliveryFanout,
    logDeliveryTargetOutcome,
} from './deliveryAudit';

const email = {
    recipient: 'private-recipient@example.org',
    schedulerEmailTargetUuid: 'target-uuid',
    schedulerUuid: 'scheduler-uuid',
    createdAt: new Date(),
    updatedAt: new Date(),
};
const scheduler: SchedulerAndTargets = {
    schedulerUuid: 'scheduler-uuid',
    slug: 'private-slug',
    name: 'Private delivery name',
    message: 'Private delivery message',
    createdAt: new Date(),
    updatedAt: new Date(),
    createdBy: 'owner-uuid',
    createdByName: 'Private owner name',
    format: SchedulerFormat.CSV,
    cron: '0 9 * * *',
    projectSchedulerTimezone: 'Europe/London',
    savedChartUuid: 'chart-uuid',
    savedChartName: null,
    dashboardUuid: null,
    dashboardName: null,
    savedSqlUuid: null,
    savedSqlName: null,
    appUuid: null,
    appName: null,
    options: { limit: 100, formatted: true },
    enabled: true,
    includeLinks: true,
    plainTextEmail: false,
    useCachedResults: false,
    targets: [email],
};
const context = { organizationUuid: 'org-uuid', projectUuid: 'project-uuid' };

describe('delivery target descriptors', () => {
    it.each([
        {
            target: { recipient: ' Private-Recipient@Example.Org ' },
            equivalent: { recipient: 'private-recipient@example.org' },
            fields: { kind: 'email', emailDomain: 'example.org' },
            privateValue: 'private-recipient',
        },
        {
            target: { channel: ' C0Example ' },
            equivalent: { channel: 'c0example' },
            fields: { kind: 'slack' },
            privateValue: 'c0example',
        },
        {
            target: {
                webhook:
                    ' HTTPS://Teams.Example.Org:443/PrivatePath?key=token ',
            },
            equivalent: {
                webhook: 'https://teams.example.org/PrivatePath?key=token',
            },
            fields: { kind: 'msteams', webhookHost: 'teams.example.org' },
            privateValue: 'privatepath',
        },
        {
            target: {
                googleChatWebhook:
                    ' https://Chat.Example.Org/PrivatePath?key=token#fragment ',
            },
            equivalent: {
                googleChatWebhook:
                    'https://chat.example.org/PrivatePath?key=token',
            },
            fields: { kind: 'googlechat', webhookHost: 'chat.example.org' },
            privateValue: 'privatepath',
        },
        {
            target: { gdriveId: ' PrivateDriveId ' },
            equivalent: { gdriveId: 'PrivateDriveId' },
            fields: { kind: 'gsheets' },
            privateValue: 'privatedriveid',
        },
    ])(
        'normalises $fields.kind and emits only its descriptor',
        ({ target, equivalent, fields, privateValue }) => {
            const descriptor = describeDeliveryTarget(target, 'test-key');
            expect(descriptor).toEqual({
                ...fields,
                destinationHash: expect.stringMatching(/^[0-9a-f]{32}$/u),
            });
            expect(descriptor).toEqual(
                describeDeliveryTarget(equivalent, 'test-key'),
            );
            expect(descriptor.destinationHash).not.toBe(
                describeDeliveryTarget(target, 'another-key').destinationHash,
            );
            expect(JSON.stringify(descriptor).toLowerCase()).not.toContain(
                privateValue,
            );
        },
    );

    it('preserves case in the parts that identify a webhook or spreadsheet', () => {
        expect(
            describeDeliveryTarget({ webhook: 'https://example.org/Secret' }),
        ).not.toEqual(
            describeDeliveryTarget({ webhook: 'https://example.org/secret' }),
        );
        expect(describeDeliveryTarget({ gdriveId: 'MixedCase' })).not.toEqual(
            describeDeliveryTarget({ gdriveId: 'mixedcase' }),
        );
        expect(
            describeDeliveryTarget({ webhook: 'invalid/path?token=secret' }),
        ).toEqual({
            kind: 'msteams',
            webhookHost: null,
            destinationHash: expect.any(String),
        });
    });
});

describe('delivery audit log payloads', () => {
    const events = () => {
        vi.spyOn(winstonLogger, 'isLevelEnabled').mockReturnValue(true);
        return vi.spyOn(winstonLogger, 'log').mockReturnValue(winstonLogger);
    };

    afterEach(() => vi.restoreAllMocks());

    it('records fan-out with the saved owner and the target set used for the run', () => {
        const log = events();
        logDeliveryFanout({
            scheduler: { ...scheduler, createdBy: 'execution-user' },
            context,
            parentJobId: 'parent-job',
            childJobs: [{ type: 'email', jobId: 'child-job', targetCount: 1 }],
            sendNow: true,
            createdBy: scheduler.createdBy,
        });
        expect(log).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                event: 'scheduler.fanout_created',
                auditHashKeyId: getAuditHashKeyId(),
                level: 'audit',
                ...context,
                schedulerUuid: scheduler.schedulerUuid,
                createdBy: scheduler.createdBy,
                format: 'csv',
                sendNow: true,
                cron: scheduler.cron,
                timezone: 'Europe/London',
                parentJobId: 'parent-job',
                childJobs: [
                    { type: 'email', jobId: 'child-job', targetCount: 1 },
                ],
                targets: [describeDeliveryTarget(email)],
            }),
        );
    });

    it('records additions by hash alongside the before and after settings', () => {
        const log = events();
        const added = { ...email, recipient: 'another-recipient@example.org' };
        logDeliveryChange({
            action: 'updated',
            actorUserUuid: 'actor-uuid',
            ...context,
            before: scheduler,
            after: {
                ...scheduler,
                enabled: false,
                targets: [email, added, email],
            },
        });
        const before = {
            targets: [describeDeliveryTarget(email)],
            cron: scheduler.cron,
            format: 'csv',
            timezone: 'Europe/London',
            rowLimit: 100,
            enabled: true,
            createdBy: scheduler.createdBy,
        };
        expect(log).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                event: 'scheduler.delivery_changed',
                auditHashKeyId: getAuditHashKeyId(),
                level: 'audit',
                action: 'updated',
                actorUserUuid: 'actor-uuid',
                ...context,
                schedulerUuid: scheduler.schedulerUuid,
                before,
                after: {
                    ...before,
                    enabled: false,
                    targets: expect.arrayContaining([
                        describeDeliveryTarget(email),
                        describeDeliveryTarget(added),
                    ]),
                },
            }),
        );
        const payload = log.mock.calls[0]?.[0];
        expect(payload).toMatchObject({ after: { targets: { length: 2 } } });
        expect(JSON.stringify(payload)).not.toMatch(
            /private-(slug|recipient)|Private delivery|another-recipient/u,
        );
    });

    it.each(['sent', 'failed', 'skipped'] as const)(
        'records a %s target once',
        (status) => {
            const log = events();
            logDeliveryTargetOutcome({
                schedulerUuid: scheduler.schedulerUuid,
                jobId: 'job-id',
                target: email,
                status,
                ...(status === 'sent' && { rowCount: 0, sizeBytes: 24 }),
            });
            expect(log).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({
                    event: 'scheduler.delivery_target_outcome',
                    auditHashKeyId: getAuditHashKeyId(),
                    level: 'audit',
                    schedulerUuid: scheduler.schedulerUuid,
                    jobId: 'job-id',
                    target: describeDeliveryTarget(email),
                    status,
                    ...(status === 'sent' && { rowCount: 0, sizeBytes: 24 }),
                }),
            );
        },
    );

    it('omits an update when the audited settings are unchanged', () => {
        const log = events();
        logDeliveryChange({
            action: 'updated',
            actorUserUuid: 'actor-uuid',
            ...context,
            before: scheduler,
            after: { ...scheduler, updatedAt: new Date(0) },
        });
        expect(log).not.toHaveBeenCalled();
    });

    it('joins a Slack send job to its parent and storage object keys', () => {
        const log = events();
        logDeliveryTargetOutcome({
            schedulerUuid: scheduler.schedulerUuid,
            jobId: 'send-job',
            parentJobId: 'delivery-job',
            target: { channel: 'C0PRIVATECHANNEL' },
            objectKeys: ['images/delivery.png'],
            status: 'sent',
        });
        expect(log).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                event: 'scheduler.delivery_target_outcome',
                auditHashKeyId: getAuditHashKeyId(),
                jobId: 'send-job',
                parentJobId: 'delivery-job',
                objectKeys: ['images/delivery.png'],
                target: describeDeliveryTarget({ channel: 'C0PRIVATECHANNEL' }),
            }),
        );
        expect(JSON.stringify(log.mock.calls)).not.toContain(
            'C0PRIVATECHANNEL',
        );
    });

    it('omits the inherited scheduler name from the actual JSON log', () => {
        const stream = new PassThrough();
        const transport = new transports.Stream({
            stream,
            format: formatters.json,
            level: 'audit',
        });
        winstonLogger.add(transport);
        try {
            ExecutionContext.run(
                () =>
                    logDeliveryTargetOutcome({
                        schedulerUuid: scheduler.schedulerUuid,
                        jobId: 'job-uuid',
                        target: email,
                        status: 'sent',
                    }),
                {
                    scheduler: {
                        scheduler_name: 'Private delivery name',
                        scheduler_uuid: scheduler.schedulerUuid,
                    },
                },
            );
            const line = String(stream.read());
            expect(line).toContain(
                '"event":"scheduler.delivery_target_outcome"',
            );
            expect(line).toContain('"scheduler_uuid":"scheduler-uuid"');
            expect(line).not.toMatch(
                /scheduler_name|Private delivery name|private-recipient/u,
            );
        } finally {
            winstonLogger.remove(transport);
            stream.destroy();
        }
    });
});
