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
    ])('classifies %s at each stage', (error, preparation, sheetsUpload) => {
        expect(getDeliveryErrorPolicy('preparation', error)).toEqual(
            preparation,
        );
        expect(getDeliveryErrorPolicy('sheetsUpload', error)).toEqual(
            sheetsUpload,
        );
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
