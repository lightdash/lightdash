import assertUnreachable from '../utils/assertUnreachable';
import {
    type DirectAccessPrincipalRef,
    type DirectAccessResourceType,
} from './directAccess';
import { type KnexPaginatedData } from './knex-paginate';
import { type SavedMergeDefinition, type SavedMergeQuery } from './mergeQuery';
import { type SavedChart } from './savedCharts';

// Review-specific so SQL charts can be reviewed without widening the
// global content type
export enum ContentReviewContentType {
    CHART = 'chart',
    DASHBOARD = 'dashboard',
    SQL_CHART = 'sql_chart',
    DOCUMENT = 'document',
}

export enum ContentReviewRequestStatus {
    PENDING = 'pending',
    APPROVED = 'approved',
    REJECTED = 'rejected',
    CANCELLED = 'cancelled',
}

// Promote moves content from a personal space into a shared one on approval,
// verifying it optionally. Shared-space content is always verified on
// approval: in place, or moved into the target space the requester picked.
export enum ContentReviewRequestType {
    PROMOTE = 'promote',
    VERIFY_IN_PLACE = 'verify_in_place',
    VERIFY_AND_MOVE = 'verify_and_move',
}

// Approving these requests is the verification, so they cannot be approved
// without verifying
export const isVerificationReviewRequest = (
    requestType: ContentReviewRequestType,
): boolean => {
    switch (requestType) {
        case ContentReviewRequestType.PROMOTE:
            return false;
        case ContentReviewRequestType.VERIFY_IN_PLACE:
        case ContentReviewRequestType.VERIFY_AND_MOVE:
            return true;
        default:
            return assertUnreachable(
                requestType,
                'Unknown review request type',
            );
    }
};

export type ContentReviewUser = {
    userUuid: string;
    firstName: string;
    lastName: string;
};

// Server-computed matches snapshotted when the request is submitted
export type ContentReviewSimilarContentItem = {
    contentType: ContentReviewContentType;
    contentUuid: string;
    name: string;
    slug: string;
    spaceUuid: string;
    spaceName: string;
    isVerified: boolean;
    score: number;
    // Optional for review snapshots created before match explanations.
    matchReason?:
        | 'same_name'
        | 'similar_name'
        | 'potential_duplicate'
        | 'related';
    explanation?: string;
};

// Only query context, never warehouse results or credentials.
export type ChartSimilarityContext = Pick<
    SavedChart,
    'metricQuery' | 'parameters' | 'merge'
>;

export type ChartSimilarityRequest = {
    metricQuery: SavedChart['metricQuery'];
    parameters?: SavedChart['parameters'];
    merge?: SavedMergeDefinition | SavedMergeQuery | null;
};

export type FindSimilarContentBody = {
    contentType: ContentReviewContentType;
    name: string;
    excludeContentUuid: string | null;
    chart?: ChartSimilarityRequest;
};

export type ContentReviewMovedItem = {
    contentType: ContentReviewContentType;
    contentUuid: string;
    name: string;
};

// A direct-access grant written on submit so reviewers can open the content
export type ContentReviewGrantedPrincipal = {
    resourceType: DirectAccessResourceType;
    resourceUuid: string;
    principal: DirectAccessPrincipalRef;
};

export type ContentReviewRequest = {
    uuid: string;
    projectUuid: string;
    contentType: ContentReviewContentType;
    contentUuid: string;
    requestType: ContentReviewRequestType;
    sourceSpaceUuid: string;
    // Null for verify-in-place requests, and for requests whose target space
    // was deleted after submission
    targetSpaceUuid: string | null;
    requestedBy: ContentReviewUser;
    requestNote: string | null;
    similarContent: ContentReviewSimilarContentItem[];
    status: ContentReviewRequestStatus;
    reviewedBy: ContentReviewUser | null;
    reviewedAt: Date | null;
    reviewNote: string | null;
    verifiedOnApprove: boolean | null;
    movedContent: ContentReviewMovedItem[];
    grantedPrincipals: ContentReviewGrantedPrincipal[];
    createdAt: Date;
    updatedAt: Date;
};

export type ContentReviewSettings = {
    projectUuid: string;
    reviewerGroupUuid: string | null;
    verifyOnApproveDefault: boolean;
    slackChannelId: string | null;
};

export type UpdateContentReviewSettings = Partial<
    Omit<ContentReviewSettings, 'projectUuid'>
>;

export enum ContentReviewRequestView {
    TO_REVIEW = 'to-review',
    MINE = 'mine',
}

export type CreateContentReviewRequestBody = {
    contentType: ContentReviewContentType;
    contentUuid: string;
    // Required for content in a personal space. For shared-space content it
    // is optional: omitted to verify it in place, or the space approval
    // moves it into as it verifies it.
    targetSpaceUuid?: string;
    note: string | null;
    similarContent: ContentReviewSimilarContentItem[];
};

export type ApproveContentReviewRequestBody = {
    verify: boolean;
    note: string | null;
};

export type RejectContentReviewRequestBody = {
    note: string;
};

// Null when the content was deleted after the request was made
export type ContentReviewContentSummary = {
    name: string;
    slug: string;
};

export type ContentReviewRequestListItem = ContentReviewRequest & {
    content: ContentReviewContentSummary | null;
    sourceSpaceName: string | null;
    targetSpaceName: string | null;
};

// The space whose editors review the request: the target when approval moves
// the content, the content's own space when it is verified in place
export const getContentReviewSpaceUuid = (
    request: Pick<
        ContentReviewRequest,
        'requestType' | 'sourceSpaceUuid' | 'targetSpaceUuid'
    >,
): string | null => {
    switch (request.requestType) {
        case ContentReviewRequestType.PROMOTE:
        case ContentReviewRequestType.VERIFY_AND_MOVE:
            return request.targetSpaceUuid;
        case ContentReviewRequestType.VERIFY_IN_PLACE:
            return request.sourceSpaceUuid;
        default:
            return assertUnreachable(
                request.requestType,
                'Unknown review request type',
            );
    }
};

export const getContentReviewSpaceName = (
    item: Pick<
        ContentReviewRequestListItem,
        'requestType' | 'sourceSpaceName' | 'targetSpaceName'
    >,
): string | null => {
    switch (item.requestType) {
        case ContentReviewRequestType.PROMOTE:
        case ContentReviewRequestType.VERIFY_AND_MOVE:
            return item.targetSpaceName;
        case ContentReviewRequestType.VERIFY_IN_PLACE:
            return item.sourceSpaceName;
        default:
            return assertUnreachable(
                item.requestType,
                'Unknown review request type',
            );
    }
};

export type ContentReviewRequestDetail = ContentReviewRequestListItem & {
    // What approval would move today, recomputed on every read
    moveSet: ContentReviewMovedItem[];
    canReview: boolean;
    canVerify: boolean;
    verifyByDefault: boolean;
};

export type ApiContentReviewRequestResponse = {
    status: 'ok';
    results: ContentReviewRequestDetail;
};

export type ApiContentReviewRequestOrNullResponse = {
    status: 'ok';
    results: ContentReviewRequest | null;
};

export type ApiContentReviewRequestListResponse = {
    status: 'ok';
    results: KnexPaginatedData<ContentReviewRequestListItem[]>;
};

export type ApiContentReviewSettingsResponse = {
    status: 'ok';
    results: ContentReviewSettings;
};

export enum ContentReviewNotificationEvent {
    SUBMITTED = 'submitted',
    APPROVED = 'approved',
    REJECTED = 'rejected',
}

export const getContentReviewRequestsPath = (projectUuid: string): string =>
    `/projects/${projectUuid}/review-requests`;

export const getContentReviewRequestPath = (
    projectUuid: string,
    requestUuid: string,
): string => `${getContentReviewRequestsPath(projectUuid)}/${requestUuid}`;

export type ApiContentReviewSimilarContentResponse = {
    status: 'ok';
    results: ContentReviewSimilarContentItem[];
};
