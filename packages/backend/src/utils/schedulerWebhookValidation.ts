import {
    AnyType,
    isCreateSchedulerGoogleChatTarget,
    isCreateSchedulerMsTeamsTarget,
    sleep,
    type SchedulerEmailTarget,
    type SchedulerGoogleChatTarget,
    type SchedulerMsTeamsTarget,
    type SchedulerSlackTarget,
} from '@lightdash/common';
import { parseRetryAfterSeconds } from './parseRetryAfterSeconds';
import { secureFetch } from './secureFetch/secureFetch';
import { validatePublicHttpUrl } from './ssrfProtection';

type SchedulerTarget =
    | Pick<SchedulerSlackTarget, 'channel'>
    | Pick<SchedulerEmailTarget, 'recipient'>
    | Pick<SchedulerMsTeamsTarget, 'webhook'>
    | Pick<SchedulerGoogleChatTarget, 'googleChatWebhook'>;

export const validateSchedulerWebhookTargets = async (
    targets: SchedulerTarget[],
): Promise<void> => {
    await Promise.all(
        targets.map(async (target) => {
            if (isCreateSchedulerMsTeamsTarget(target)) {
                await validatePublicHttpUrl(target.webhook, {
                    context: 'webhook',
                });
            }
            if (isCreateSchedulerGoogleChatTarget(target)) {
                await validatePublicHttpUrl(target.googleChatWebhook, {
                    context: 'webhook',
                });
            }
        }),
    );
};

const MAX_WEBHOOK_RETRY_DELAY_SECONDS = 30;
const DEFAULT_WEBHOOK_RETRY_DELAY_SECONDS = 2;

export const postSchedulerWebhook = async (
    webhookUrl: string,
    payload: AnyType,
    contentType = 'application/json',
) => {
    const body = JSON.stringify(payload);
    const post = () =>
        secureFetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': contentType },
            body,
            timeoutMs: 30_000,
            maxResponseBytes: 64 * 1024,
            allowedContentTypes: [],
        });

    const response = await post();
    if (response.status !== 429) return response;

    const delaySeconds =
        parseRetryAfterSeconds(response.headers['retry-after'], new Date()) ??
        DEFAULT_WEBHOOK_RETRY_DELAY_SECONDS;
    if (delaySeconds > MAX_WEBHOOK_RETRY_DELAY_SECONDS) return response;

    await sleep(delaySeconds * 1000);
    return post();
};
