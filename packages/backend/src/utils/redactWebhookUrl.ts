import {
    isGoogleChatTarget,
    isMsTeamsTarget,
    type SchedulerAndTargets,
} from '@lightdash/common';

// Blanked like other hidden fields; webhook validation rejects it if saved back.
export const REDACTED_WEBHOOK_URL = '';

export const redactSchedulerWebhookTargets = (
    targets: SchedulerAndTargets['targets'],
): SchedulerAndTargets['targets'] =>
    targets.map((target) => {
        if (isMsTeamsTarget(target)) {
            return { ...target, webhook: REDACTED_WEBHOOK_URL };
        }
        if (isGoogleChatTarget(target)) {
            return { ...target, googleChatWebhook: REDACTED_WEBHOOK_URL };
        }
        return target;
    });
