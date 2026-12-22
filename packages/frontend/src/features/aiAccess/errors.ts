import {
    ATTACHMENT_NOT_OWNED_CODE,
    isAiAccessRefusal,
    type ApiError,
} from '@lightdash/common';

export const getAiAccessRefusal = (
    error: ApiError['error'] | null | undefined,
) => (isAiAccessRefusal(error?.data) ? error.data : null);

/** The person may read the thread, but not query a file someone else uploaded. */
export const isAttachmentNotOwnedError = (
    error: ApiError['error'] | null | undefined,
) => error?.data?.code === ATTACHMENT_NOT_OWNED_CODE;

export const isAiAgentAuthorizationError = (
    error: ApiError['error'] | null | undefined,
) => error?.statusCode === 403 && !getAiAccessRefusal(error);
