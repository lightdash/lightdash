import {
    getSchedulerUuid,
    getSourceSchedulerUuid,
    isSchedulerCsvOptions,
    isSchedulerGsheetsOptions,
    SchedulerFormat,
    type CreateSchedulerTarget,
    type SchedulerAndTargets,
    type SendNowScheduler,
} from '@lightdash/common';
import { isDeepStrictEqual } from 'node:util';
import { lightdashConfig } from '../config/lightdashConfig';
import {
    getAuditHashKeyId,
    hashAuditDestination,
} from '../logging/hashAuditDestination';
import { logOperationalAuditEvent } from '../logging/winston';

type DeliveryTarget = CreateSchedulerTarget | { gdriveId: string };
type Delivery = SchedulerAndTargets | SendNowScheduler;
type DeliveryContext = { organizationUuid: string; projectUuid: string };
export type DeliveryChangeActor = {
    actorUserUuid: string | null;
    organizationUuid: string;
};
export type DeliveryChangeContext = DeliveryChangeActor &
    Pick<DeliveryContext, 'projectUuid'>;
type TargetDescriptor =
    | { kind: 'email'; destinationHash: string; emailDomain: string | null }
    | {
          kind: 'msteams' | 'googlechat';
          destinationHash: string;
          webhookHost: string | null;
      }
    | { kind: 'slack' | 'gsheets'; destinationHash: string };

export const describeDeliveryTarget = (
    target: DeliveryTarget,
    secret = lightdashConfig.lightdashSecrets.active,
): TargetDescriptor => {
    if ('recipient' in target) {
        const email = target.recipient.trim().toLowerCase();
        const [, emailDomain] = /^[^\s@]+@([a-z0-9.-]+)$/u.exec(email) ?? [];
        return {
            kind: 'email',
            destinationHash: hashAuditDestination('email', email, secret),
            emailDomain: emailDomain ?? null,
        };
    }
    if ('channel' in target) {
        return {
            kind: 'slack',
            destinationHash: hashAuditDestination(
                'slack',
                target.channel.trim().toLowerCase(),
                secret,
            ),
        };
    }
    if ('gdriveId' in target) {
        return {
            kind: 'gsheets',
            destinationHash: hashAuditDestination(
                'gsheets',
                target.gdriveId.trim(),
                secret,
            ),
        };
    }
    const kind = 'webhook' in target ? 'msteams' : 'googlechat';
    const destination = (
        'webhook' in target ? target.webhook : target.googleChatWebhook
    ).trim();
    const url = URL.canParse(destination) ? new URL(destination) : null;
    if (url) url.hash = '';
    return {
        kind,
        destinationHash: hashAuditDestination(
            kind,
            url?.href ?? destination,
            secret,
        ),
        webhookHost: url?.hostname || null,
    };
};

export const deliveryTargets = (scheduler: Delivery): DeliveryTarget[] => {
    if (scheduler.format === SchedulerFormat.GSHEETS) {
        return isSchedulerGsheetsOptions(scheduler.options)
            ? [scheduler.options]
            : [];
    }
    return scheduler.targets;
};

export const deliveryAuditUuid = (scheduler: Delivery): string | null =>
    getSchedulerUuid(scheduler) ?? getSourceSchedulerUuid(scheduler) ?? null;

const describeTargets = (scheduler: Delivery) =>
    deliveryTargets(scheduler).map((target) => describeDeliveryTarget(target));

const snapshot = (scheduler: SchedulerAndTargets | null) => {
    if (!scheduler) return null;
    const targets = new Map(
        describeTargets(scheduler).map((target) => [
            target.destinationHash,
            target,
        ]),
    );
    return {
        targets: [...targets.values()].sort((a, b) =>
            a.destinationHash.localeCompare(b.destinationHash),
        ),
        cron: scheduler.cron,
        timezone:
            scheduler.timezone || scheduler.projectSchedulerTimezone || 'UTC',
        format: scheduler.format,
        rowLimit: isSchedulerCsvOptions(scheduler.options)
            ? scheduler.options.limit
            : null,
        enabled: scheduler.enabled,
        createdBy: scheduler.createdBy,
    };
};

export const logDeliveryChange = ({
    action,
    actorUserUuid,
    organizationUuid,
    projectUuid,
    before,
    after,
}: DeliveryChangeContext & {
    action:
        | 'created'
        | 'updated'
        | 'enabled'
        | 'disabled'
        | 'deleted'
        | 'reassigned';
} & (
        | { before: SchedulerAndTargets; after: SchedulerAndTargets | null }
        | { before: null; after: SchedulerAndTargets }
    )) => {
    const beforeSnapshot = snapshot(before);
    const afterSnapshot = snapshot(after);
    if (
        action === 'updated' &&
        isDeepStrictEqual(beforeSnapshot, afterSnapshot)
    )
        return;
    logOperationalAuditEvent('scheduler.delivery_changed', {
        auditHashKeyId: getAuditHashKeyId(),
        action,
        actorUserUuid,
        organizationUuid,
        projectUuid,
        schedulerUuid: before?.schedulerUuid ?? after?.schedulerUuid,
        before: beforeSnapshot,
        after: afterSnapshot,
    });
};

export const logDeliveryFanout = ({
    scheduler,
    context,
    parentJobId,
    childJobs,
    sendNow,
    createdBy = scheduler.createdBy,
}: {
    scheduler: Delivery;
    context: DeliveryContext;
    parentJobId: string | null;
    childJobs: {
        type: TargetDescriptor['kind'];
        jobId: string;
        targetCount: number;
    }[];
    sendNow: boolean;
    createdBy?: string;
}) => {
    logOperationalAuditEvent('scheduler.fanout_created', {
        auditHashKeyId: getAuditHashKeyId(),
        organizationUuid: context.organizationUuid,
        projectUuid: context.projectUuid,
        schedulerUuid: deliveryAuditUuid(scheduler),
        createdBy,
        format: scheduler.format,
        sendNow,
        cron: scheduler.cron ?? null,
        timezone:
            scheduler.timezone || scheduler.projectSchedulerTimezone || 'UTC',
        parentJobId: parentJobId === null ? null : String(parentJobId),
        childJobs: childJobs.map(({ type, jobId, targetCount }) => ({
            type,
            jobId: String(jobId),
            targetCount,
        })),
        targets: describeTargets(scheduler),
    });
};

export const logDeliveryTargetOutcome = ({
    schedulerUuid,
    jobId,
    target,
    status,
    rowCount,
    sizeBytes,
    parentJobId,
    objectKeys,
}: {
    schedulerUuid: string | null;
    jobId: string;
    target: DeliveryTarget;
    status: 'sent' | 'failed' | 'skipped';
    rowCount?: number;
    sizeBytes?: number;
    parentJobId?: string;
    objectKeys?: string[];
}) => {
    logOperationalAuditEvent('scheduler.delivery_target_outcome', {
        auditHashKeyId: getAuditHashKeyId(),
        schedulerUuid,
        jobId: String(jobId),
        target: describeDeliveryTarget(target),
        status,
        ...(rowCount !== undefined && { rowCount }),
        ...(sizeBytes !== undefined && { sizeBytes }),
        ...(parentJobId !== undefined && { parentJobId: String(parentJobId) }),
        ...(objectKeys?.length && { objectKeys }),
    });
};
