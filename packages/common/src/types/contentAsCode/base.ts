import { ParameterError } from '../errors';
import type { PromotionAction } from '../promotion';
import type {
    ContentDraftFieldResolution,
    ContentDraftStaleness,
    ContentDraftStalenessDetails,
} from './draftRebase';
import { joinContentAsCodePath } from './fileDiscovery';

export const DEFAULT_CONTENT_AS_CODE_PATH = 'lightdash';

// A file path recorded by an upload, relative to the project dir. It may
// climb into sibling folders: local dbt packages live beside the project and
// are symlinked into dbt_packages.
export const normalizeContentAsCodeSourcePath = (raw: string): string => {
    const value = raw.trim().replace(/\\/g, '/');
    if (value.startsWith('/')) {
        throw new ParameterError(
            'Content paths must be relative to the project directory',
        );
    }
    return value
        .split('/')
        .filter((segment) => segment !== '' && segment !== '.')
        .join('/');
};

// Repo directory for charts/ and dashboards/, relative to the project dir; '' is the project dir itself
export const normalizeContentAsCodePath = (raw: string): string => {
    const normalized = normalizeContentAsCodeSourcePath(raw);
    if (normalized.split('/').includes('..')) {
        throw new ParameterError(
            'content_as_code.path cannot point outside the project directory',
        );
    }
    return normalized;
};

// Where a source path lands in the repo: '..' may reach sibling folders of
// the project dir but never leave the repo
export const resolveContentAsCodeRepoPath = (
    projectDir: string,
    sourcePath: string,
): string => {
    const segments: string[] = [];
    for (const segment of joinContentAsCodePath(projectDir, sourcePath).split(
        '/',
    )) {
        if (segment === '..') {
            if (segments.length === 0) {
                throw new ParameterError(
                    'Content file path points outside the repository',
                );
            }
            segments.pop();
        } else if (segment !== '' && segment !== '.') {
            segments.push(segment);
        }
    }
    return segments.join('/');
};

export const getContentAsCodeFilePath = (
    contentPath: string,
    contentType: 'chart' | 'dashboard',
    slug: string,
): string => {
    const folder = contentType === 'chart' ? 'charts' : 'dashboards';
    return joinContentAsCodePath(contentPath, folder, `${slug}.yml`);
};

export const CONTENT_AS_CODE_VERSION = 1 as const;

export const CONTENT_AS_CODE_VERSIONS = {
    homepage: 1,
    chart: 1,
    dashboard: 1,
    sql_chart: 1,
    space: 1,
    virtual_view: 1,
    scheduled_delivery: 1,
    alert: 1,
    google_sheets_sync: 1,
    ai_agent: 1,
    custom_role: 1,
    user: 1,
    group: 1,
    user_attribute: 1,
    external_connection: 1,
    live_source: 1,
} as const;

export type ContentAsCodeScope = 'project' | 'organization';

export type ContentAsCodeResourceKind =
    | 'homepage'
    | 'chart'
    | 'dashboard'
    | 'sql_chart'
    | 'space'
    | 'virtual_view'
    | 'scheduled_delivery'
    | 'alert'
    | 'google_sheets_sync'
    | 'ai_agent'
    | 'custom_role'
    | 'user'
    | 'group'
    | 'user_attribute'
    | 'theme'
    | 'external_connection'
    | 'live_source'
    | 'document';

export type ContentAsCodeIdentity = {
    resource: ContentAsCodeResourceKind;
    value: string;
};

export type ContentAsCodeDiagnostic = {
    identity: ContentAsCodeIdentity | null;
    reason: string;
};

export type ContentAsCodeListResults<
    Key extends string,
    Document,
    Extra extends object = Record<never, never>,
> = { [Property in Key]: Document[] } & Extra;

export type ApiContentAsCodeListResponse<Results extends object> = {
    status: 'ok';
    results: Results;
};

export type ContentAsCodeUpsertAction =
    | PromotionAction.CREATE
    | PromotionAction.UPDATE
    | PromotionAction.NO_CHANGES;

export type ApiContentAsCodeUpsertResponse<
    Extra extends object = Record<never, never>,
> = {
    status: 'ok';
    results: { action: ContentAsCodeUpsertAction } & Extra;
};

export type ContentAsCodeWritebackStatus =
    | 'pending'
    | 'open'
    | 'merged'
    | 'closed'
    | 'error';

export type ContentAsCodeWritebackSummary = {
    contentType: string;
    slug: string;
    branch: string;
    prNumber: number | null;
    prUrl: string | null;
    status: ContentAsCodeWritebackStatus;
    error: string | null;
    createdAt: Date;
    updatedAt: Date;
};

export type ApiContentAsCodeWritebacksResponse = {
    status: 'ok';
    results: ContentAsCodeWritebackSummary[];
};

export type ApiContentAsCodeProposeResponse = {
    status: 'ok';
    results: ContentAsCodeWritebackSummary;
};

export type ContentAsCodeProjectSettings = {
    syncEnabled: boolean;
    path: string;
    stampedAt: Date;
};

// What an upload or pull stamps; path absent means the client predates it
export type ContentAsCodeSettingsStamp = {
    sync: boolean;
    path?: string;
};

// What a full upload of a repo directory left on disk, so the instance can
// release Git-managed content whose file was removed from that directory
export type ContentAsCodeSnapshotPrune = {
    // The uploaded directory, relative to the project dir (may use '..')
    path: string;
    charts: string[];
    sqlCharts: string[];
    dashboards: string[];
};

export type ContentAsCodeSnapshotPruneResult = {
    charts: string[];
    sqlCharts: string[];
    dashboards: string[];
};

export type ApiContentAsCodeSnapshotPruneResponse = {
    status: 'ok';
    results: ContentAsCodeSnapshotPruneResult;
};

export type ContentAsCodeReleasableType = 'chart' | 'dashboard';

// Null filePath: nothing links it to a file, so no upload will take it back
export type ContentAsCodeRepositorySource = {
    filePath: string | null;
};

export type ContentAsCodePullFailure = {
    file: string;
    message: string;
};

// Outcome of pulling content-as-code from the project's repo in the app
export type ContentAsCodePullSummary = {
    charts: number;
    dashboards: number;
    failures: ContentAsCodePullFailure[];
};

export type ApiContentAsCodePullResponse = {
    status: 'ok';
    results: ContentAsCodePullSummary;
};

export type ApiContentAsCodeSettingsResponse = {
    status: 'ok';
    results: ContentAsCodeProjectSettings | null;
};

export type ContentAsCodeUploadAdvisory = {
    openDraftCount: number;
};

export type ApiContentAsCodeUploadAdvisoryResponse = {
    status: 'ok';
    results: ContentAsCodeUploadAdvisory;
};

export type ContentDraftSummary = {
    uuid: string;
    contentType: string;
    contentUuid: string;
    slug: string;
    authorUserUuid: string;
    authorName: string | null;
    status: 'open' | 'written_back' | 'dismissed';
    prUrl: string | null;
    writebackStatus: ContentAsCodeWritebackStatus | null;
    // The repo moved past the upload snapshot the draft started from
    stale: boolean;
    createdAt: Date;
    updatedAt: Date;
};

export type ContentDraftReview = {
    summary: ContentDraftSummary;
    filePath: string;
    publishedYaml: string;
    draftYaml: string;
    staleness: ContentDraftStaleness | null;
};

export type ContentDraftRebaseRequest = {
    resolutions: Record<string, ContentDraftFieldResolution>;
};

export type ApiContentDraftRebaseResponse = {
    status: 'ok';
    results: ContentDraftSummary;
};

export type ApiContentDraftStalenessResponse = {
    status: 'ok';
    results: ContentDraftStalenessDetails | null;
};

export type ApiContentDraftsResponse = {
    status: 'ok';
    results: ContentDraftSummary[];
};

export type ApiContentDraftReviewResponse = {
    status: 'ok';
    results: ContentDraftReview;
};

export type ApiContentDraftWriteBackResponse = {
    status: 'ok';
    results: ContentDraftSummary;
};

export type ApiContentDraftReopenResponse = {
    status: 'ok';
    results: ContentDraftSummary;
};
