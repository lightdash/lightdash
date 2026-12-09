import {
    FieldReferenceError,
    ForbiddenError,
    getErrorMessage,
    MissingConfigError,
    NotFoundError,
    ParameterError,
    UnexpectedGoogleSheetsError,
    WarehouseConnectionError,
} from '@lightdash/common';
import { isWarehouseOverloadError } from './WarehouseOverloadRetry';

export const WAREHOUSE_OVERLOAD_PAUSE_REASON =
    'The warehouse ran out of memory or query capacity on every attempt of this sync. Other syncs or deliveries probably run at the same time. Spread their schedules across different times, then turn this sync back on.';

type DeliveryErrorPolicy =
    | { type: 'retry' }
    | { type: 'pauseImmediately'; reason: string }
    | { type: 'pauseAfterRetries'; reason: string }
    | {
          type: 'pauseAfterConsecutiveFailures';
          failedRunThreshold: number;
          warning: string;
          pauseReason: string;
      };

const pauseImmediately = (reason: string): DeliveryErrorPolicy => ({
    type: 'pauseImmediately',
    reason,
});

export function getDeliveryErrorPolicy(
    stage: 'preparation' | 'sheetsUpload',
    error: unknown,
): DeliveryErrorPolicy {
    if (error instanceof WarehouseConnectionError)
        return pauseImmediately(
            'The delivery could not connect to the warehouse. Check the project connection.',
        );

    if (stage === 'preparation') {
        if (error instanceof FieldReferenceError)
            return pauseImmediately(
                'The delivery references a field that is no longer available.',
            );
        if (error instanceof ParameterError)
            return pauseImmediately(
                'The delivery has an invalid setting. Review its configuration.',
            );
        return { type: 'retry' };
    }

    if (isWarehouseOverloadError(error))
        return {
            type: 'pauseAfterRetries',
            reason: WAREHOUSE_OVERLOAD_PAUSE_REASON,
        };
    if (error instanceof NotFoundError)
        return pauseImmediately(
            'A resource required by this Google Sheets sync could not be found.',
        );
    if (error instanceof ForbiddenError)
        return pauseImmediately(
            'This Google Sheets sync does not have access to a required resource.',
        );
    if (error instanceof MissingConfigError)
        return pauseImmediately(
            'Configuration required by this Google Sheets sync is missing.',
        );
    if (error instanceof UnexpectedGoogleSheetsError)
        return pauseImmediately('Google Sheets rejected the upload.');

    // Query compilation throws FieldReferenceError; polling rethrows its stored message as Error.
    if (
        error instanceof FieldReferenceError ||
        (error instanceof Error && error.constructor === Error)
    ) {
        const missingField = error.message.match(
            /^Tried to reference (metric|dimension) with unknown field id: ([\w-]+)$/,
        );
        if (missingField) {
            const failedRunThreshold = 5;
            const [, kind, fieldId] = missingField;
            const field = `The ${kind} "${fieldId}"`;
            const recovery =
                'Restore the field in the model or update the saved content or sync filters to use an available field.';
            return {
                type: 'pauseAfterConsecutiveFailures',
                failedRunThreshold,
                warning: `${field} is missing. ${recovery}`,
                pauseReason: `${field} was missing for ${failedRunThreshold} consecutive scheduled runs. ${recovery}`,
            };
        }
    }

    const warning = getErrorMessage(error).match(
        /^Bigquery warehouse error: notFound - (Not found: Table [\w.-]+:\w+\.[\w$-]+ was not found in location [\w-]+)$/,
    )?.[1];
    if (!warning) return { type: 'retry' };

    const failedRunThreshold = 5;
    return {
        type: 'pauseAfterConsecutiveFailures',
        failedRunThreshold,
        warning,
        pauseReason: `The BigQuery source table was missing for ${failedRunThreshold} consecutive scheduled runs.`,
    };
}

export enum SheetsFailureAction {
    WARN_ONLY = 'warnOnly',
    PAUSE_SYNC = 'pauseSync',
    IGNORE = 'ignore',
}

export type SchedulerDeliveryNotificationContext = {
    organizationUuid: string | undefined;
    recipientEmail: string | undefined;
    schedulerName: string;
    deliveryUrl: string;
};

/**
 * Carries a delivery failure (and the context needed to notify) from the task to
 * the worker. `cause` is the original error and is what the worker re-throws —
 * the envelope never reaches graphile, so logs/Sentry keep the real error type.
 */
export class SchedulerDeliveryError extends Error {
    readonly policy: DeliveryErrorPolicy;

    readonly createdByUserUuid: string;

    readonly notification: SchedulerDeliveryNotificationContext;

    constructor(args: {
        cause: unknown;
        createdByUserUuid: string;
        notification: SchedulerDeliveryNotificationContext;
    }) {
        super(getErrorMessage(args.cause), { cause: args.cause });
        this.name = 'SchedulerDeliveryError';
        this.policy = getDeliveryErrorPolicy('sheetsUpload', args.cause);
        this.createdByUserUuid = args.createdByUserUuid;
        this.notification = args.notification;
    }
}
