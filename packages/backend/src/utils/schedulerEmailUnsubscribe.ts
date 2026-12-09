import { createHmac, timingSafeEqual } from 'node:crypto';
import { validate as isUuid } from 'uuid';

export const SCHEDULER_EMAIL_UNSUBSCRIBE_ROUTE = '/schedulers/unsubscribe';
export const SCHEDULER_EMAIL_UNSUBSCRIBE_PATH = `/api/v1${SCHEDULER_EMAIL_UNSUBSCRIBE_ROUTE}`;

export const signSchedulerEmailUnsubscribe = ({
    key,
    schedulerUuid,
    schedulerEmailTargetUuid,
    recipient,
}: {
    key: string;
    schedulerUuid: string;
    schedulerEmailTargetUuid: string;
    recipient: string;
}): string =>
    createHmac('sha256', key)
        .update(
            JSON.stringify([
                schedulerUuid,
                schedulerEmailTargetUuid,
                recipient,
            ]),
        )
        .digest('base64url');

export const parseSchedulerEmailUnsubscribeToken = (token: unknown) => {
    if (typeof token !== 'string' || token.length !== 80) return null;

    const [targetUuid, signature] = token.split('.');
    if (
        !targetUuid ||
        !isUuid(targetUuid) ||
        !signature ||
        !/^[\w-]{43}$/.test(signature)
    ) {
        return null;
    }
    return { targetUuid, signature };
};

export const matchesSchedulerEmailUnsubscribeSignature = (
    expected: string,
    received: string,
): boolean => timingSafeEqual(Buffer.from(expected), Buffer.from(received));
