import {
    createAuditLogEvent,
    type AuditActor,
    type AuditResource,
    type AuditStatusType,
} from './auditLog';
import Logger from './logger';
import { logAuditEvent } from './winston';

export type AuthAuditContext = {
    ip?: string;
    userAgent?: string;
    requestId?: string;
};

export const emitAuthAuditEvent = ({
    actor,
    action,
    resourceType,
    status,
    reason,
    organizationUuid,
    metadata,
    context,
}: {
    actor: AuditActor;
    action:
        | 'login'
        | 'logout'
        | 'impersonation_start'
        | 'impersonation_stop'
        | 'leave_organization'
        | 'password_reset'
        | 'password_change'
        | 'sign_out_everywhere'
        | 'signup_denied'
        | 'signup_started'
        | 'signup_verification'
        | 'login_code_request'
        | 'password_reset_request'
        | 'user_created'
        | 'invite_accepted'
        | 'email_change'
        | 'account_locked'
        | 'organization_created'
        | 'organization_deleted';
    resourceType:
        | 'Session'
        | 'PersonalAccessToken'
        | 'ServiceAccount'
        | 'EmbedJwt'
        | 'User'
        | 'OrganizationMembership'
        | 'Organization';
    status: AuditStatusType;
    reason?: string;
    organizationUuid?: string;
    metadata?: Record<string, unknown>;
    context?: AuthAuditContext;
}): void => {
    try {
        const resource: AuditResource = {
            type: resourceType,
            organizationUuid: organizationUuid ?? 'unknown',
            metadata,
        };
        const event = createAuditLogEvent(
            actor,
            action,
            resource,
            {
                ip: context?.ip,
                userAgent: context?.userAgent,
                requestId: context?.requestId,
            },
            status,
            reason,
        );
        logAuditEvent(event);
    } catch (err) {
        Logger.warn('Failed to log auth audit event', {
            error: err instanceof Error ? err.message : String(err),
            action,
            resourceType,
        });
    }
};
