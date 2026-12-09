import { SCHEDULER_EMAIL_UNSUBSCRIBE_PATH } from '../utils/schedulerEmailUnsubscribe';

export const isSensitiveThreadFileUpload = (url: string) => {
    try {
        const pathname = new URL(url, 'http://localhost').pathname.replace(
            /\/$/,
            '',
        );
        return /(^|\/)api\/v1\/aiAgents\/thread-files(\/|$)/i.test(pathname);
    } catch {
        return false;
    }
};

// Keep request metadata without capturing uploaded files or bearer tokens.
export const sensitiveUploadHttpOptions = {
    ignoreIncomingRequestBody: (url: string) =>
        isSensitiveThreadFileUpload(url) ||
        url
            .split('?')[0]
            ?.replace(/\/$/, '')
            .toLowerCase()
            .endsWith(SCHEDULER_EMAIL_UNSUBSCRIBE_PATH) === true,
};
