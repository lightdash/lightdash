import { logOperationalAuditEvent } from './winston';

export enum ScreenshotContext {
    SCHEDULED_DELIVERY = 'scheduled_delivery',
    SLACK = 'slack',
    EXPORT_DASHBOARD = 'export_dashboard',
    EXPORT_CHART = 'export_chart',
    EXPORT_AI_ARTIFACT = 'export_ai_artifact',
    EXPORT_DOCUMENT = 'export_document',
}

export type CapturePurpose = {
    captureId?: string;
    jobId?: string | null;
} & (
    | {
          purpose: Exclude<
              ScreenshotContext,
              ScreenshotContext.SCHEDULED_DELIVERY
          >;
      }
    | {
          purpose: ScreenshotContext.SCHEDULED_DELIVERY;
          schedulerUuid: string | null;
          jobId: string | null;
      }
);

export const buildCapturePurpose = (
    purpose: ScreenshotContext,
    captureId: string,
    contextId?: unknown,
    schedulerUuid?: string | null,
): CapturePurpose => {
    const jobId =
        typeof contextId === 'string' || typeof contextId === 'bigint'
            ? String(contextId)
            : null;
    return purpose === ScreenshotContext.SCHEDULED_DELIVERY
        ? { purpose, captureId, jobId, schedulerUuid: schedulerUuid ?? null }
        : { purpose, captureId, ...(jobId === null ? {} : { jobId }) };
};

export const logCaptureGrantRedeemed = (
    userUuid: string,
    organizationUuid: string | null,
    capture: CapturePurpose | null,
) => {
    logOperationalAuditEvent('headless_browser.login_grant_redeemed', {
        userUuid,
        organizationUuid,
        purpose: capture?.purpose ?? 'unknown',
        ...(capture?.captureId !== undefined && {
            captureId: capture.captureId,
        }),
        ...(capture?.jobId !== undefined && { jobId: capture.jobId }),
        ...(capture?.purpose === ScreenshotContext.SCHEDULED_DELIVERY && {
            schedulerUuid: capture.schedulerUuid,
        }),
    });
};
