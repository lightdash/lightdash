import {
    getErrorMessage,
    getSlackErrorMessages,
    isUnrecoverableSlackError,
    LightdashError,
    PayloadTooLargeError,
    ScimError,
    SlackError,
    UnexpectedServerError,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { ErrorCode } from '@slack/web-api';
import { ValidateError } from '@tsoa/runtime';
import { NextFunction, Request, Response } from 'express';
import Logger from './logging/logger';

const ISSUES_MARKER = ' Issues: ';

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Issues nested in a union or intersection failure, without what was
 * submitted: each issue keeps its message alone.
 */
const withoutSubmittedValues = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(withoutSubmittedValues);
    if (!isRecord(node)) return node;
    if (typeof node.message === 'string') {
        // eslint-disable-next-line @typescript-eslint/no-use-before-define
        return { message: toSafeValidationMessage(node.message) };
    }
    return Object.fromEntries(
        Object.entries(node).map(([key, value]) => [
            key,
            withoutSubmittedValues(value),
        ]),
    );
};

/**
 * A validation message without the submitted values TSOA writes into it:
 * a union or intersection failure ends in its nested issues as JSON, each
 * holding the value it refused.
 */
function toSafeValidationMessage(message: string): string {
    const at = message.indexOf(ISSUES_MARKER);
    if (at === -1) return message;
    const reason = message.slice(0, at);
    try {
        const issues: unknown = JSON.parse(
            message.slice(at + ISSUES_MARKER.length),
        );
        return `${reason}${ISSUES_MARKER}${JSON.stringify(withoutSubmittedValues(issues))}`;
    } catch {
        return reason;
    }
}

/**
 * What failed validation, field by field, without the submitted values: a
 * request body can hold a credential, and TSOA echoes each refused value
 * (the whole body, when a property is missing) beside its message.
 */
export const toSafeValidationFields = (
    fields: ValidateError['fields'] | undefined,
): Record<string, { message: string }> =>
    Object.fromEntries(
        Object.entries(fields ?? {}).map(([name, field]) => [
            name,
            { message: toSafeValidationMessage(field.message) },
        ]),
    );

const messageFromValidateError = (
    error: ValidateError,
    fields: Record<string, { message: string }>,
) => {
    // error message might come empty even though it's not supposed to 😠
    if (error.message && error.message.length > 0) return error.message;
    const entries = Object.entries(fields);
    if (entries.length === 0) return `Validation failed`;
    return entries.map(([name, e]) => `${name}: ${e.message}`).join(', ');
};

export const errorHandler = (error: Error): LightdashError => {
    if (error instanceof ValidateError) {
        const fields = toSafeValidationFields(error.fields);
        return new LightdashError({
            statusCode: 422,
            name: error.name,
            message: messageFromValidateError(error, fields),
            data: fields,
        });
    }
    // Handle PayloadTooLargeError from body-parser/express
    if (
        error.name === 'PayloadTooLargeError' ||
        (error.message && error.message.includes('request entity too large'))
    ) {
        return new PayloadTooLargeError();
    }
    if (error instanceof URIError || error.name === 'URIError') {
        return new LightdashError({
            statusCode: 400,
            name: 'URIError',
            message: 'Invalid URI encoding',
            data: {},
        });
    }
    if (error instanceof LightdashError) {
        return error;
    }
    // Return a generic error to avoid exposing internal details
    return new UnexpectedServerError();
};

export const scimErrorHandler = (
    error: Error,
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    if (error instanceof ScimError) {
        const statusInt = parseInt(error.status, 10);
        // Return a response that aligns with the SCIM spec
        res.status(statusInt).json(error.toJSON());
    } else {
        next(error); // Pass the error to the next middleware if it's not a ScimError
    }
};
export const slackErrorHandler = (e: unknown, context: string) => {
    const slackMessages = getSlackErrorMessages(e);
    Logger.error(
        `${context}: ${getErrorMessage(e)}${
            slackMessages.length > 0 ? ` (${slackMessages.join('; ')})` : ''
        }`,
    );

    // Don't report unrecoverable errors to Sentry (expected for broken installations)
    if (isUnrecoverableSlackError(e)) {
        return;
    }

    if (
        typeof e === 'object' &&
        e &&
        'code' in e &&
        e.code === ErrorCode.PlatformError
    ) {
        Sentry.captureException(new SlackError(getErrorMessage(e)));
    } else {
        // Something unexpected happened
        Sentry.captureException(e);
    }
};
