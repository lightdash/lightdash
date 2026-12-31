/* eslint-disable max-classes-per-file */
import {
    AI_ACCESS_REFUSED_CODE,
    getAiAccessRefusalAction,
    getAiAccessRefusalMessage,
    getAiAccessRefusalSettingsUrl,
    type AiAccessRefusal,
    type AiAccessRefusalReason,
} from './aiPrincipal';
import { type AnyType } from './any';
import { type DbtLog } from './job';
import { MOBILE_ORG_DISABLED_CODE } from './mobileSignIn';
import type { SharedSignInExpiry } from './sharedSignIn';
import type { WarehousePhaseTimings, WarehouseQueryPhase } from './warehouse';

type LightdashErrorData = {
    /**
     * Optional URL linking to relevant documentation.
     * Can be used to provide users with additional context/guidance about the error.
     */
    documentationUrl?: string;
    [key: string]: AnyType;
};

type LightdashErrorParams = {
    message: string;
    name: string;
    statusCode: number;
    data: LightdashErrorData;
};

/** Routine domain outcomes that should not produce error-level API reporting. */
export type ExpectedError = {
    readonly isExpected: true;
};

export const isExpectedError = (
    error: unknown,
): error is Error & ExpectedError =>
    error instanceof Error &&
    'isExpected' in error &&
    error.isExpected === true;

export class LightdashError extends Error {
    statusCode: number;

    data: LightdashErrorData;

    constructor({ message, name, statusCode, data }: LightdashErrorParams) {
        super(message);
        this.name = name;
        this.statusCode = statusCode;
        this.data = data;
    }
}

export class ForbiddenError extends LightdashError {
    constructor(
        message = "You don't have access to this resource or action",
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'ForbiddenError',
            statusCode: 403,
            data,
        });
    }
}

export const FEATURE_NOT_ENABLED_CODE = 'feature_not_enabled';

/** On a 403: the data app version in use is no longer the latest ready one. */
export const DATA_APP_NEWER_VERSION_CODE = 'data_app_newer_version';

/** On a 403: the query reads a file that only its uploader can query. */
export const ATTACHMENT_NOT_OWNED_CODE = 'attachment_not_owned';

export class AttachmentNotOwnedError extends ForbiddenError {
    constructor() {
        super(
            'This result uses a file uploaded by another user, so only they can view it',
            { code: ATTACHMENT_NOT_OWNED_CODE },
        );
    }
}

export class FeatureNotEnabledError extends ForbiddenError {
    constructor(featureFlagId: string) {
        super('This feature is not enabled for your organisation.', {
            code: FEATURE_NOT_ENABLED_CODE,
            featureFlagId,
        });
        this.name = 'FeatureNotEnabledError';
    }
}

export class AiAccessRefusedError extends ForbiddenError {
    readonly refusal: AiAccessRefusal;

    readonly inheritedFromProjectUuid: string | null;

    constructor(
        reason: AiAccessRefusalReason,
        options: {
            message?: string;
            settingsUrl?: string | null;
            connectUrl?: string | null;
            inheritedFromProjectUuid?: string | null;
            requiredCapabilities?: AiAccessRefusal['requiredCapabilities'];
            blockers?: AiAccessRefusal['blockers'];
            blockersComplete?: boolean;
            explanationUrl?: string;
            capability?: AiAccessRefusal['capability'];
            policyLayer?: AiAccessRefusal['policyLayer'];
            operation?: string;
            policyVersion?: number;
            projectUuid?: string | null;
        } = {},
    ) {
        const refusal: AiAccessRefusal = {
            code: AI_ACCESS_REFUSED_CODE,
            reason,
            message:
                options.message ??
                getAiAccessRefusalMessage(reason, { projectName: null }),
            action: getAiAccessRefusalAction(reason),
            settingsUrl:
                options.settingsUrl === undefined
                    ? getAiAccessRefusalSettingsUrl(
                          reason,
                          options.projectUuid ?? null,
                      )
                    : options.settingsUrl,
            connectUrl: options.connectUrl ?? null,
            ...(options.requiredCapabilities === undefined
                ? {}
                : { requiredCapabilities: options.requiredCapabilities }),
            ...(options.blockers === undefined
                ? {}
                : { blockers: options.blockers }),
            ...(options.blockersComplete === undefined
                ? {}
                : { blockersComplete: options.blockersComplete }),
            ...(options.explanationUrl === undefined
                ? {}
                : { explanationUrl: options.explanationUrl }),
            ...(options.capability === undefined
                ? {}
                : { capability: options.capability }),
            ...(options.policyLayer === undefined
                ? {}
                : { policyLayer: options.policyLayer }),
            ...(options.operation === undefined
                ? {}
                : { operation: options.operation }),
            ...(options.policyVersion === undefined
                ? {}
                : { policyVersion: options.policyVersion }),
            ...(options.projectUuid === undefined
                ? {}
                : { projectUuid: options.projectUuid }),
        };
        super(refusal.message, refusal);
        this.refusal = refusal;
        this.inheritedFromProjectUuid =
            options.inheritedFromProjectUuid ?? null;
    }
}

export class GoogleNotConnectedError extends LightdashError {
    constructor(message = 'Google account not connected') {
        super({
            message,
            name: 'GoogleNotConnectedError',
            statusCode: 412,
            data: {},
        });
    }
}

export class DeactivatedAccountError extends LightdashError {
    constructor(
        message = 'Your account has been deactivated. Please contact your organization administrator.',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'DeactivatedAccountError',
            statusCode: 403,
            data,
        });
    }
}

export class MobileOrgDisabledError
    extends LightdashError
    implements ExpectedError
{
    constructor(organizationUuid: string) {
        super({
            message: "Mobile access isn't enabled for your organisation",
            name: 'MobileOrgDisabledError',
            statusCode: 401,
            data: { code: MOBILE_ORG_DISABLED_CODE, organizationUuid },
        });
    }

    get isExpected(): true {
        return true;
    }
}

export class TrialExpiredError extends LightdashError {
    constructor(
        message = "Your organization's trial has expired. Please contact your organization administrator.",
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'TrialExpiredError',
            statusCode: 403,
            data,
        });
    }
}

export class AuthorizationError extends LightdashError {
    constructor(
        message = "You don't have authorization to perform this action",
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'AuthorizationError',
            statusCode: 401,
            data,
        });
    }
}

export class ExpiredError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'ExpiredError',
            statusCode: 406,
            data: {},
        });
    }
}

export class ParameterError extends LightdashError {
    constructor(
        message: string = 'Incorrect parameters',
        data: Record<string, AnyType> = {},
    ) {
        super({
            message,
            name: 'ParameterError',
            statusCode: 400,
            data,
        });
    }
}

export class PayloadTooLargeError extends LightdashError {
    constructor(
        message: string = 'Request payload exceeds the maximum allowed size',
        data: Record<string, AnyType> = {},
    ) {
        super({
            message,
            name: 'PayloadTooLargeError',
            statusCode: 413,
            data,
        });
    }
}

export class NonCompiledModelError extends LightdashError {
    constructor(message: string, data: { [key: string]: AnyType } = {}) {
        super({
            message,
            name: 'NonCompiledModelError',
            statusCode: 400,
            data,
        });
    }
}

export class MissingCatalogEntryError extends LightdashError {
    constructor(message: string, data: { [key: string]: AnyType }) {
        super({
            message,
            name: 'MissingCatalogEntryError',
            statusCode: 400,
            data,
        });
    }
}

export class MissingWarehouseCredentialsError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'MissingWarehouseCredentialsError',
            statusCode: 400,
            data: {},
        });
    }
}

export class UnexpectedServerError extends LightdashError {
    constructor(
        message = 'Something went wrong.',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'UnexpectedServerError',
            statusCode: 500,
            data,
        });
    }
}
export class UnexpectedIndexError extends LightdashError {
    constructor(
        message = 'Invalid index in array.',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'UnexpectedIndexError',
            statusCode: 500,
            data,
        });
    }
}
export class UnexpectedGitError extends LightdashError {
    constructor(
        message = 'Unexpected error in Git adapter',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'UnexpectedGitError',
            statusCode: 400,
            data,
        });
    }
}

/**
 * Thrown when a Git write operation (create branch, commit, open/update PR) is
 * rejected because the credentials backing the connection lack write access —
 * e.g. GitHub returns 403 "Resource not accessible by integration". This is a
 * terminal setup problem (a personal access token without write scope, or a
 * GitHub App installation missing Contents/Pull-requests write), not a transient
 * failure, so callers should surface a one-time fix rather than retry.
 */
export class InsufficientGitPermissionsError extends LightdashError {
    constructor(
        message = 'The Git connection does not have write access to this repository',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'InsufficientGitPermissionsError',
            statusCode: 403,
            data,
        });
    }
}

export class UnexpectedDatabaseError extends LightdashError {
    constructor(
        message = 'Unexpected error in the application database.',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'UnexpectedDatabaseError',
            statusCode: 500,
            data,
        });
    }
}

export class ParseError extends LightdashError {
    constructor(
        message = 'Error parsing dbt project and lightdash metadata',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'ParseError',
            statusCode: 400,
            data,
        });
    }
}

export class CompileError extends LightdashError {
    constructor(
        message = 'Error compiling sql from project configuration',
        data: Record<string, AnyType> = {},
    ) {
        super({
            message,
            name: 'CompileError',
            statusCode: 400,
            data,
        });
    }
}

export class FieldReferenceError extends LightdashError {
    constructor(
        message = 'Failed to reference field in dbt project',
        data: Record<string, AnyType> = {},
    ) {
        super({
            message,
            name: 'FieldReferenceError',
            statusCode: 400,
            data,
        });
    }
}

export class DbtError extends LightdashError {
    logs: DbtLog[] | undefined;

    constructor(message = 'Dbt raised an error', logs: DbtLog[] = []) {
        super({
            message,
            name: 'DbtError',
            statusCode: 400,
            data: {},
        });
        this.logs = logs;
    }
}

export class DbtModelTextError extends ParseError {}

export class DbtManifestTextError extends DbtError {}

export class NotFoundError extends LightdashError {
    constructor(message: string, data: Record<string, AnyType> = {}) {
        super({
            message,
            name: 'NotFoundError',
            statusCode: 404,
            data,
        });
    }
}

export class ExploreSplitError extends NotFoundError {
    constructor(exploreName: string, candidateExploreNames: string[]) {
        const quotedCandidates = candidateExploreNames.map(
            (candidate) => `"${candidate}"`,
        );
        const candidateList = `${quotedCandidates
            .slice(0, -1)
            .join(', ')} and ${quotedCandidates.at(-1)}`;
        super(
            `Explore "${exploreName}" was split into ${candidateList}. Pick one.`,
            { exploreName, candidateExploreNames },
        );
    }
}

/** A saved chart's explore is a live source explore an admin switched off. */
export class LiveExploreSwitchedOffError extends NotFoundError {
    constructor({
        exploreName,
        sourceName,
        exploreLabel,
    }: {
        exploreName: string;
        sourceName: string;
        exploreLabel: string;
    }) {
        super(
            `${sourceName} · ${exploreLabel} is switched off in the Semantic Layer.`,
            { exploreName },
        );
    }
}

export class ExpectedNotFoundError
    extends NotFoundError
    implements ExpectedError
{
    get isExpected(): true {
        return true;
    }
}

export class NotSupportedError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'NotSupportedError',
            statusCode: 400,
            data: {},
        });
    }
}

export class InvalidUser extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'InvalidUser',
            statusCode: 404,
            data: {},
        });
    }
}

export class WarehouseConnectionError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'WarehouseConnectionError',
            statusCode: 400,
            data: {},
        });
    }
}

export class WarehouseQueryError extends LightdashError {
    constructor(message: string, data: { [key: string]: AnyType } = {}) {
        super({
            message,
            name: 'WarehouseQueryError',
            statusCode: 400,
            data,
        });
    }
}

export type WarehouseQueryTimeoutDetails = {
    step: WarehouseQueryPhase;
    stepElapsedMs: number;
    completedStepTimingsMs: WarehousePhaseTimings;
    rowsFetched: number;
    backendPid: number | null;
};

/**
 * The client gave up because the warehouse never reported back, as opposed
 * to the warehouse cancelling the query itself.
 */
export class WarehouseQueryTimeoutError extends WarehouseQueryError {
    constructor(message: string, details: WarehouseQueryTimeoutDetails) {
        super(message, details);
        this.name = 'WarehouseQueryTimeoutError';
    }
}

export const TABLE_LISTING_FAILED_CODE = 'table_listing_failed';

/** Why the warehouse would not list its tables; message is the warehouse's own words. */
export type TableListingFailure =
    | {
          kind: 'missing_privilege';
          privilege: string | null;
          catalog: string | null;
          schema: string | null;
          message: string;
      }
    | { kind: 'no_information_schema'; catalog: string | null; message: string }
    | { kind: 'catalog_not_found'; catalog: string | null; message: string }
    | { kind: 'other'; message: string };

/** Keeps the WarehouseQueryError name and message, so existing handling is unchanged. */
export class WarehouseTableListingError extends WarehouseQueryError {
    readonly failure: TableListingFailure;

    constructor(failure: TableListingFailure) {
        super(failure.message, { code: TABLE_LISTING_FAILED_CODE, failure });
        this.failure = failure;
    }
}

export const getTableListingFailure = (error: {
    message: string;
    data: { [key: string]: AnyType };
}): TableListingFailure =>
    error.data.code === TABLE_LISTING_FAILED_CODE
        ? error.data.failure
        : { kind: 'other', message: error.message };

export class QueryCostEstimateExceededError extends LightdashError {
    constructor(
        message: string,
        data: { estimatedBytes: number; limitBytes: number },
    ) {
        super({
            message,
            name: 'QueryCostEstimateExceededError',
            statusCode: 422,
            data,
        });
    }
}

export class SmptError extends LightdashError {
    constructor(message: string, data: { [key: string]: AnyType } = {}) {
        super({
            message,
            name: 'SmptError',
            statusCode: 500,
            data,
        });
    }
}

export class InviteEmailsNotSentError extends LightdashError {
    constructor(
        message = 'No invite email could be sent, so the organization was not created',
    ) {
        super({
            message,
            name: 'InviteEmailsNotSentError',
            statusCode: 502,
            data: {},
        });
    }
}

export class OrganizationClaimedError extends LightdashError {
    constructor() {
        super({
            message: 'This instance already has an organization in use',
            name: 'OrganizationClaimedError',
            statusCode: 403,
            data: {},
        });
    }
}

export class UnclaimedOrganizationExistsError extends LightdashError {
    constructor(organizationUuid: string, organizationCreatedAt: Date) {
        super({
            message:
                'This instance has an organization that nobody has entered',
            name: 'UnclaimedOrganizationExistsError',
            statusCode: 409,
            data: {
                organizationUuid,
                organizationCreatedAt: organizationCreatedAt.toISOString(),
            },
        });
    }
}

export class AlreadyProcessingError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'AlreadyProcessingError',
            statusCode: 409,
            data: {},
        });
    }
}
export class AlreadyExistsError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'AlreadyExistsError',
            statusCode: 409,
            data: {},
        });
    }
}

export class ConflictError extends LightdashError {
    constructor(message: string, data: { [key: string]: AnyType } = {}) {
        super({
            message,
            name: 'ConflictError',
            statusCode: 409,
            data,
        });
    }
}

export class SingleConnectionProjectError extends LightdashError {
    constructor(
        message = 'This project uses a single warehouse connection. Enable multiple connections first.',
    ) {
        super({
            message,
            name: 'SingleConnectionProjectError',
            statusCode: 409,
            data: {},
        });
    }
}

export class MissingConfigError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'MissingConfigError',
            statusCode: 422,
            data: {},
        });
    }
}

export class NotEnoughResults extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'NotEnoughResults',
            statusCode: 406,
            data: {},
        });
    }
}

export class PaginationError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'PaginationError',
            statusCode: 422,
            data: {},
        });
    }
}

export class SlackInstallationNotFoundError extends LightdashError {
    constructor(message: string = 'Could not find slack installation') {
        super({
            message,
            name: 'SlackInstallationNotFoundError',
            statusCode: 404,
            data: {},
        });
    }
}

export class SlackError extends LightdashError {
    constructor(
        message: string = 'Slack API error occurred',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'SlackError',
            statusCode: 400,
            data,
        });
    }
}

export class SlackFileUploadError extends LightdashError {
    constructor(
        message: string = 'Slack file upload failed',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'SlackFileUploadError',
            statusCode: 400,
            data,
        });
    }
}

export class MsTeamsError extends LightdashError {
    constructor(
        message: string = 'Microsoft Teams API error occurred',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'MsTeamsError',
            statusCode: 400,
            data,
        });
    }
}

export class GoogleChatError extends LightdashError {
    constructor(
        message: string = 'Google Chat API error occurred',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'GoogleChatError',
            statusCode: 400,
            data,
        });
    }
}

export class UnexpectedGoogleSheetsError extends LightdashError {
    constructor(
        message = 'Unexpected error in Google sheets client',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'UnexpectedGoogleSheetsError',
            statusCode: 400,
            data,
        });
    }
}

/* This specific error will be used in the frontend
to show a "Re-authenticate" button in the UI for Google Sheets scope issues
*/
export class GoogleSheetsScopeError extends LightdashError {
    constructor(
        message = 'Unable to validate Google Sheets file. Please re-authenticate with Google to grant the required permissions.',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'GoogleSheetsScopeError',
            statusCode: 403,
            data,
        });
    }
}

export class GoogleSheetsTransientError extends LightdashError {
    constructor(
        message = 'Unexpected error in Google Sheets API',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'GoogleSheetsTransientError',
            statusCode: 500,
            data,
        });
    }
}

/* A newer run of a Google Sheets sync took over the tab, so this run
stopped without changing it further. Not a failure: do not retry, turn
the sync off or email the owner.
*/
export class GoogleSheetsSupersededError extends LightdashError {
    constructor(
        message = 'A newer run took over this tab, so this run stopped.',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'GoogleSheetsSupersededError',
            statusCode: 409,
            data,
        });
    }
}

export class TooManyRequestsError extends LightdashError {
    constructor(
        message = 'Too many requests',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'TooManyRequestsError',
            statusCode: 429,
            data,
        });
    }
}

export class PasswordLoginBlockedError extends LightdashError {
    constructor(
        blockedUntil: Date,
        { canResetPassword }: { canResetPassword: boolean },
    ) {
        const minutes = Math.max(
            1,
            Math.ceil((blockedUntil.getTime() - Date.now()) / 60_000),
        );
        super({
            message: `Too many failed login attempts. ${
                canResetPassword
                    ? 'Reset your password to log in now, or try again'
                    : 'Try again'
            } in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
            name: 'PasswordLoginBlockedError',
            statusCode: 429,
            data: { blockedUntil: blockedUntil.toISOString() },
        });
    }
}

export class GoogleSheetsQuotaError extends LightdashError {
    constructor(
        message = 'Google Sheets API quota exceeded. The sync will be retried automatically.',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'GoogleSheetsQuotaError',
            statusCode: 429,
            data,
        });
    }
}
export class WarehouseDatabaseListingNotSupportedError extends LightdashError {
    constructor(warehouseType: string) {
        super({
            message: `Additional databases are not supported for ${warehouseType} yet`,
            name: 'WarehouseDatabaseListingNotSupportedError',
            statusCode: 400,
            data: { warehouseType },
        });
    }
}
export class NotImplementedError extends LightdashError {
    constructor(message = 'Not implemented') {
        super({
            message,
            name: 'NotImplemented',
            statusCode: 501,
            data: {},
        });
    }
}
export class DeprecatedRouteError extends LightdashError {
    constructor(
        message = 'Deprecated route called past its removal deadline',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'DeprecatedRouteError',
            statusCode: 410,
            data,
        });
    }
}

export const getErrorMessage = (e: unknown) => {
    if (e instanceof Error && e.message) return e.message;
    if (typeof e === 'string' && e.trim().length > 0) return e;
    return `Unknown ${typeof e} error`;
};

export class ScreenshotError extends LightdashError {
    constructor(
        message = 'Error capturing screenshot',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'ScreenshotError',
            statusCode: 500,
            data,
        });
    }
}

export class SshTunnelError extends LightdashError {
    constructor(message: string, data: { [key: string]: AnyType } = {}) {
        super({
            message,
            name: 'SshTunnelError',
            statusCode: 400,
            data,
        });
    }
}

export class ReadFileError extends LightdashError {
    constructor(message: string, data: { [key: string]: AnyType } = {}) {
        super({
            message,
            name: 'ReadFileError',
            statusCode: 404,
            data,
        });
    }
}

export class S3Error extends LightdashError {
    constructor(
        message = 'Error occurred while interacting with S3',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'S3Error',
            statusCode: 500,
            data,
        });
    }
}

export class ResultsExpiredError extends LightdashError {
    constructor(
        message = 'Your results have expired. Please refresh the page or re-run the query.',
    ) {
        super({
            message,
            name: 'ResultsExpiredError',
            statusCode: 404,
            data: {},
        });
    }
}

export class ExpiredQueryError extends LightdashError {
    constructor(
        message = 'Your query expired while waiting in the queue. Please try again.',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'ExpiredQueryError',
            statusCode: 408,
            data,
        });
    }
}

export class TimeoutError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'TimeoutError',
            statusCode: 400,
            data: {},
        });
    }
}

export class AiDuplicateSlackPromptError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'AiDuplicateSlackPromptError',
            statusCode: 400,
            data: {},
        });
    }
}

export class AiSlackMappingNotFoundError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'AiSlackMappingNotFoundError',
            statusCode: 400,
            data: {},
        });
    }
}

export class AiAgentNotFoundError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'AiAgentNotFoundError',
            statusCode: 400,
            data: {},
        });
    }
}

export class AiAgentValidatorError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'AiAgentValidatorError',
            statusCode: 400,
            data: {},
        });
    }
}

export type WarehouseTokenErrorData = {
    sharedSignIn?: SharedSignInExpiry;
    requiresUserReauthentication?: true;
};

/* This specific error will be used in the frontend
to show a "reauthenticate" button in the UI
*/
export class SnowflakeTokenError extends LightdashError {
    constructor(message: string, data: WarehouseTokenErrorData = {}) {
        super({
            message,
            name: 'SnowflakeTokenError',
            statusCode: 401,
            data,
        });
    }
}

/* This specific error will be used in the frontend
to show a "reauthenticate" button in the UI
*/
export class DatabricksTokenError extends LightdashError {
    constructor(message: string, data: WarehouseTokenErrorData = {}) {
        super({
            message,
            name: 'DatabricksTokenError',
            statusCode: 401,
            data,
        });
    }
}

/* This specific error will be used in the frontend
to show a "reauthenticate" button in the UI
*/
export class BigqueryTokenError extends LightdashError {
    constructor(message: string, data: WarehouseTokenErrorData = {}) {
        super({
            message,
            name: 'BigqueryTokenError',
            statusCode: 401,
            data,
        });
    }
}

export const BIGQUERY_TOKEN_ERROR_MESSAGE_MARKER =
    'Google rejected the BigQuery refresh token';

export const isBigqueryTokenErrorMessage = (message: string): boolean =>
    message.includes(BIGQUERY_TOKEN_ERROR_MESSAGE_MARKER);

export const PREVIEW_WAREHOUSE_SIGN_IN_EXPIRED_MESSAGE_MARKER =
    "This preview's warehouse sign-in expired";

export const getPreviewWarehouseSignInExpiredMessage = (
    upstreamProjectName: string,
): string =>
    `${PREVIEW_WAREHOUSE_SIGN_IN_EXPIRED_MESSAGE_MARKER}. Reconnect the warehouse on ${upstreamProjectName}.`;

export const isPreviewWarehouseSignInExpiredMessage = (
    message: string,
): boolean =>
    message.includes(PREVIEW_WAREHOUSE_SIGN_IN_EXPIRED_MESSAGE_MARKER);

export class PreviewWarehouseSignInExpiredError extends LightdashError {
    constructor(upstream: {
        upstreamProjectUuid: string;
        upstreamProjectName: string;
    }) {
        super({
            message: getPreviewWarehouseSignInExpiredMessage(
                upstream.upstreamProjectName,
            ),
            name: 'PreviewWarehouseSignInExpiredError',
            statusCode: 401,
            data: upstream,
        });
    }
}

/* This specific error will be used in the frontend
to show a "reauthenticate" button in the UI
*/
export class RedshiftIamTokenError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'RedshiftIamTokenError',
            statusCode: 401,
            data: {},
        });
    }
}

export class CustomSqlQueryForbiddenError extends LightdashError {
    constructor(
        message: string = 'User cannot run queries with custom SQL dimensions',
    ) {
        super({
            message,
            name: 'CustomSqlQueryForbiddenError',
            statusCode: 403,
            data: {
                documentationUrl: `https://docs.lightdash.com/references/custom-fields#custom-sql`,
            },
        });
    }
}

export class OauthAuthenticationError extends LightdashError {
    constructor(
        message = 'OAuth authentication error',
        data: { [key: string]: AnyType } = {},
    ) {
        super({
            message,
            name: 'OauthAuthenticationError',
            statusCode: 401,
            data,
        });
    }
}

export class GenerateDailySchedulerJobError extends LightdashError {
    schedulerUuid: string;

    constructor(
        message: string,
        schedulerUuid: string,
        originalError?: unknown,
    ) {
        super({
            message,
            name: 'GenerateDailySchedulerJobError',
            statusCode: 500,
            data: {
                schedulerUuid,
                originalError:
                    originalError instanceof Error
                        ? originalError.message
                        : String(originalError),
            },
        });
        this.schedulerUuid = schedulerUuid;
        if (originalError instanceof Error) {
            this.stack = originalError.stack;
            this.cause = originalError;
        }
    }
}

export class LightdashProjectConfigError extends LightdashError {
    constructor(
        message = 'Invalid lightdash.config.yml',
        data: Record<string, AnyType> = {},
    ) {
        super({
            message,
            name: 'LightdashProjectConfigError',
            statusCode: 400,
            data,
        });
    }
}

export class CorruptedExploreError extends LightdashError {
    constructor(
        message = 'Explore has corrupted or missing data',
        data: Record<string, AnyType> = {},
    ) {
        super({
            message,
            name: 'CorruptedExploreError',
            statusCode: 500,
            data,
        });
    }
}

export class InvalidSpaceStateError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'InvalidSpaceStateError',
            statusCode: 500,
            data: {},
        });
    }
}

export class JobPollTimeoutError extends LightdashError {
    jobId: string;

    timeoutMs: number;

    constructor(jobId: string, timeoutMs: number) {
        super({
            message: `Scheduler job ${jobId} did not complete within ${timeoutMs}ms`,
            name: 'JobPollTimeoutError',
            statusCode: 504,
            data: { jobId, timeoutMs },
        });
        this.jobId = jobId;
        this.timeoutMs = timeoutMs;
    }
}
