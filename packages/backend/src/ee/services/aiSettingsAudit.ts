import { getErrorMessage } from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import {
    createAuditLogEvent,
    type AuditActor,
    type AuditContext,
    type AuditResource,
    type AuditStatusType,
} from '../../logging/auditLog';
import Logger from '../../logging/logger';
import { logAuditEvent } from '../../logging/winston';

export type AuditChanges = Record<string, { from: unknown; to: unknown }>;

const VALUE_MAX_CHARS = 2000;
const CHANGES_MAX_CHARS = 16_000;
const VALUE_MIN_CHARS = 200;
const REASON_MAX_CHARS = 300;

// Stored values can be arbitrarily large; an oversized log entry is dropped.
export const clipForAudit = (value: unknown, maxChars: number): unknown => {
    const text =
        typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
    return text.length > maxChars
        ? `${text.slice(0, maxChars)}… (${text.length} chars)`
        : value;
};

/**
 * Keys whose value differs between two snapshots, for the audit log. Pass
 * only shapes that are safe to log: this does not redact anything.
 */
export const diffForAudit = (
    before: object | null,
    after: object | null,
): AuditChanges => {
    const from: Record<string, unknown> = { ...before };
    const to: Record<string, unknown> = { ...after };
    const keys = [...new Set([...Object.keys(from), ...Object.keys(to)])];
    const build = (maxChars: number): AuditChanges =>
        Object.fromEntries(
            keys.flatMap((key) => {
                const previous = from[key] ?? null;
                const next = to[key] ?? null;
                return isEqual(previous, next)
                    ? []
                    : [
                          [
                              key,
                              {
                                  from: clipForAudit(previous, maxChars),
                                  to: clipForAudit(next, maxChars),
                              },
                          ],
                      ];
            }),
        );
    const changes = build(VALUE_MAX_CHARS);
    return JSON.stringify(changes).length > CHANGES_MAX_CHARS
        ? build(VALUE_MIN_CHARS)
        : changes;
};

export type AiSettingsAuditEvent = {
    actor: AuditActor;
    requestContext: AuditContext | undefined;
    action: string;
    resource: AuditResource;
};

/** Never throws: a failed log write must not undo a saved change. */
export const logAiSettingsAudit = (
    describe: () => AiSettingsAuditEvent,
    status: AuditStatusType = 'allowed',
    reason?: string,
): void => {
    try {
        const { actor, requestContext, action, resource } = describe();
        logAuditEvent(
            createAuditLogEvent(
                actor,
                action,
                resource,
                {
                    ip: requestContext?.ip,
                    userAgent: requestContext?.userAgent,
                    requestId: requestContext?.requestId,
                },
                status,
                reason,
            ),
        );
    } catch (error) {
        Logger.warn('Failed to log AI settings audit event', {
            error: getErrorMessage(error),
        });
    }
};

/** Runs a write and records a refused attempt before rethrowing. */
export const auditRefusedWrite = async <T>(
    describe: () => AiSettingsAuditEvent,
    write: () => Promise<T>,
): Promise<T> => {
    try {
        return await write();
    } catch (error) {
        logAiSettingsAudit(
            describe,
            'denied',
            String(clipForAudit(getErrorMessage(error), REASON_MAX_CHARS)),
        );
        throw error;
    }
};
