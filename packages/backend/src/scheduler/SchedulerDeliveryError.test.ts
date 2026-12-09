import {
    FieldReferenceError,
    ForbiddenError,
    GoogleSheetsTransientError,
    MissingConfigError,
    NotFoundError,
    ParameterError,
    UnexpectedGoogleSheetsError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import {
    getDeliveryErrorPolicy,
    SchedulerDeliveryError,
    WAREHOUSE_OVERLOAD_PAUSE_REASON,
} from './SchedulerDeliveryError';

describe('getDeliveryErrorPolicy', () => {
    const retry = { type: 'retry' };
    const pause = (reason: string) => ({ type: 'pauseImmediately', reason });
    const connection = pause(
        'The delivery could not connect to the warehouse. Check the project connection.',
    );
    const rejectedUpload = pause('Google Sheets rejected the upload.');
    const warning =
        'Not found: Table example:dataset.orders was not found in location EU';
    const message = `Bigquery warehouse error: notFound - ${warning}`;
    const missingTable = {
        type: 'pauseAfterConsecutiveFailures',
        warning,
        failedRunThreshold: 5,
        pauseReason:
            'The BigQuery source table was missing for 5 consecutive scheduled runs.',
    };

    test.each([
        [
            new FieldReferenceError(),
            pause(
                'The delivery references a field that is no longer available.',
            ),
            retry,
        ],
        [
            new ParameterError(),
            pause(
                'The delivery has an invalid setting. Review its configuration.',
            ),
            retry,
        ],
        [
            new WarehouseConnectionError('Connection failed'),
            connection,
            connection,
        ],
        [
            new NotFoundError('Resource missing'),
            retry,
            pause(
                'A resource required by this Google Sheets sync could not be found.',
            ),
        ],
        [
            new ForbiddenError(),
            retry,
            pause(
                'This Google Sheets sync does not have access to a required resource.',
            ),
        ],
        [
            new MissingConfigError('Configuration missing'),
            retry,
            pause(
                'Configuration required by this Google Sheets sync is missing.',
            ),
        ],
        [new UnexpectedGoogleSheetsError(message), retry, rejectedUpload],
        [new GoogleSheetsTransientError('network timeout'), retry, retry],
        [new WarehouseQueryError(message), retry, missingTable],
        [new Error(message), retry, missingTable],
        [new WarehouseQueryError(warning), retry, retry],
        [new Error(`${message} (additional detail)`), retry, retry],
        [
            new Error(
                '(total) memory limit exceeded: would use 7.07 GiB, maximum: 7.07 GiB. OvercommitTracker decision: Query was selected to stop by OvercommitTracker.',
            ),
            retry,
            {
                type: 'pauseAfterRetries',
                reason: WAREHOUSE_OVERLOAD_PAUSE_REASON,
            },
        ],
        [
            new Error('Memory limit (for query) exceeded: would use 10.00 GiB'),
            retry,
            retry,
        ],
    ])('classifies %s at each stage', (error, preparation, sheetsUpload) => {
        expect(getDeliveryErrorPolicy('preparation', error)).toEqual(
            preparation,
        );
        expect(getDeliveryErrorPolicy('sheetsUpload', error)).toEqual(
            sheetsUpload,
        );
    });

    test.each([
        ['metric', 'orders_total_revenue'],
        ['dimension', 'orders_created_at_month'],
    ])('recognizes the compiled and persisted missing %s', (kind, id) => {
        const error = new FieldReferenceError(
            `Tried to reference ${kind} with unknown field id: ${id}`,
        );
        const recovery =
            'Restore the field in the model or update the saved content or sync filters to use an available field.';
        const expected = {
            type: 'pauseAfterConsecutiveFailures',
            failedRunThreshold: 5,
            warning: `The ${kind} "${id}" is missing. ${recovery}`,
            pauseReason: `The ${kind} "${id}" was missing for 5 consecutive scheduled runs. ${recovery}`,
        };
        expect(getDeliveryErrorPolicy('sheetsUpload', error)).toEqual(expected);
        const persisted = new Error(error.message);
        expect(getDeliveryErrorPolicy('sheetsUpload', persisted)).toEqual(
            expected,
        );
        expect(getDeliveryErrorPolicy('preparation', persisted)).toEqual(retry);
        expect(getDeliveryErrorPolicy('preparation', error)).toEqual(
            pause(
                'The delivery references a field that is no longer available.',
            ),
        );
    });

    const fieldMessage =
        'Tried to reference metric with unknown field id: orders_count';
    test.each([
        [new UnexpectedGoogleSheetsError(fieldMessage), rejectedUpload],
        [new WarehouseConnectionError(fieldMessage), connection],
        [new WarehouseQueryError(fieldMessage), retry],
        [new ParameterError(fieldMessage), retry],
        [
            new FieldReferenceError(
                'Filter has a reference to an unknown dimension: orders_id',
            ),
            retry,
        ],
        [new Error('Tried to reference metric with unknown field id: '), retry],
        [new Error(fieldMessage.replace('metric', 'table')), retry],
        [new Error(`FieldReferenceError: ${fieldMessage}`), retry],
        [new Error(`${fieldMessage} (additional detail)`), retry],
    ])('preserves the Sheets policy for %s', (error, expected) => {
        expect(getDeliveryErrorPolicy('sheetsUpload', error)).toEqual(expected);
    });
});

describe('SchedulerDeliveryError', () => {
    test('preserves the original error as its cause', () => {
        const cause = new NotFoundError('sheet is gone');
        const err = new SchedulerDeliveryError({
            cause,
            createdByUserUuid: 'user-1',
            notification: {
                organizationUuid: 'org-1',
                recipientEmail: undefined,
                schedulerName: 'Weekly sync',
                deliveryUrl: 'https://app/scheduler',
            },
        });

        expect(err).toBeInstanceOf(SchedulerDeliveryError);
        expect(err.cause).toBe(cause);
    });
});
