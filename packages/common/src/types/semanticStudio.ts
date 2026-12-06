import {
    type ModelFragmentChange,
    type ModelFragmentRefusal,
} from '../lightdash/applyModelFragment';
import assertUnreachable from '../utils/assertUnreachable';
import { type ApiSuccess } from './api/success';
import { type UUID } from './api/uuid';
import { type CiChecks } from './ci';
import { type Explore } from './explore';

export type SemanticLayerApplyMode =
    | 'live'
    | 'pull_request'
    | 'dbt_pull_request';

export type SemanticLayerBlocker =
    | 'no_access'
    | 'unsupported_connection'
    | 'no_repository_access'
    | 'github_app_missing'
    | 'models_from_outside'
    | 'models_in_sources'
    | 'preview_project';

export type SemanticLayerStatus = {
    /** Whether this person can change this project's models from Semantic Studio. */
    enabled: boolean;
    blocker: SemanticLayerBlocker | null;
    /** How a change lands: `live` applies a draft here, `pull_request` sends a draft to the project's repository, and `dbt_pull_request` has the agent edit the dbt project in a pull request, with no draft. */
    appliesAs: SemanticLayerApplyMode;
};

export type ApiSemanticLayerStatusResponse = ApiSuccess<SemanticLayerStatus>;

/** What made a change set: a published draft, an undo, or a live source model changed outside a draft (an edit, a `lightdash upload`, a reset to the integration's model, or the move from the Fields page). */
export type SemanticLayerChangeSource =
    | 'draft'
    | 'undo'
    | 'edit'
    | 'as_code'
    | 'reset'
    | 'backfill';

/** One change to a model's YAML. */
export type SemanticLayerModelChange = {
    changeSetUuid: string;
    source: SemanticLayerChangeSource;
    /** The question that asked for this; null when none did. */
    question: string | null;
    /** Whether this change was undone. */
    reverted: boolean;
    createdAt: Date;
    /** Null when the change created the model. */
    contentBefore: string | null;
    /** Null when the change deleted the model. */
    contentAfter: string | null;
    /** The other models the same change set wrote; undoing it reverts them too. */
    otherModels: string[];
    /** Who made the change; null when that person is gone. */
    by: string | null;
    /** The uuid of who made the change; null when that person is gone. */
    byUserUuid: string | null;
    /** The parts this change wrote over that someone else had changed just before; null when it wrote over nobody. */
    replaced: { by: string | null; paths: string[] } | null;
};

export type SemanticLayerModelCode = {
    name: string;
    content: string;
    version: number;
    /** Newest first. */
    history: SemanticLayerModelChange[];
};

export type ApiSemanticLayerModelResponse =
    ApiSuccess<SemanticLayerModelCode | null>;

/** The models whose YAML the project keeps, as opposed to ones deployed from elsewhere. */
export type SemanticLayerStoredModels = { models: string[] };

export type ApiSemanticLayerStoredModelsResponse =
    ApiSuccess<SemanticLayerStoredModels>;

/** A project's model files in its repository, at a change's pull request or the branch it deploys from. */
export type SemanticStudioSources = {
    branch: string;
    prUrl: string | null;
    /** Paths relative to the dbt project, YAML and SQL only. */
    files: string[];
};

export type ApiSemanticStudioSourcesResponse =
    ApiSuccess<SemanticStudioSources>;

export type SemanticStudioSourceFile = {
    revision: string | null;
    path: string;
    content: string | null;
};

export type ApiSemanticStudioSourceFileResponse =
    ApiSuccess<SemanticStudioSourceFile>;

export type SaveSemanticStudioSourceRequest = {
    /** The revision the edit was based on, null for a new file; older clients omit it and skip the check. */
    revision?: string | null;
    path: string;
    content: string;
    /** The change's open pull request to add the commit to, or null to open one. */
    prUrl: string | null;
    /** The Studio conversation the change belongs to, so Try it sees the edit. */
    threadUuid: string | null;
};

/** `failed` carries why the edit was not saved; `checked` is false when only dbt can check it, such as SQL. */
export type SemanticStudioSourceSave =
    | {
          status: 'saved';
          prUrl: string;
          prAction: 'opened' | 'updated';
          commitSha: string;
          checked: boolean;
          /** The revision of the file as saved, for the next save to be based on. */
          revision: string;
      }
    | { status: 'failed'; error: string };

export type ApiSemanticStudioSourceSaveResponse =
    ApiSuccess<SemanticStudioSourceSave>;

/** A hand edit of one model's whole YAML, saved into the person's draft. */
export type SaveSemanticLayerDraftModelRequest = {
    /** The model's YAML the edit started from, so an edit made over a newer version is refused. */
    base: string;
    content: string;
};

/** `failed` carries why the edit was not saved, and the draft is left as it was. */
export type SemanticLayerDraftModelSave =
    | {
          status: 'saved';
          draftChangeUuid: string;
          /** The draft this started because the person was on Published; null otherwise. */
          startedChange: { workspaceUuid: string; name: string } | null;
          /** The model as the draft now holds it. */
          content: string;
      }
    | { status: 'failed'; error: string };

export type ApiSemanticLayerDraftModelSaveResponse =
    ApiSuccess<SemanticLayerDraftModelSave>;

/** How one model's part of a stored change fares when it is replayed on what is live, where a part that no longer fits is refused and the rest still applies. */
export type SemanticLayerDraftItemResult = {
    model: string;
    /** `ready` passed its checks, `unchanged` changes nothing, `failed` carries the error. */
    status: 'ready' | 'unchanged' | 'failed';
    changes: ModelFragmentChange[];
    refusals: ModelFragmentRefusal[];
    error: string | null;
    /** What a person should confirm about a model that passed, such as a relationship measured on part of a table. */
    notes: string[];
};

/** Why a draft check left a model out; `detail` is the check's or the warehouse's own words. */
export type SemanticStudioRejection =
    | { kind: 'query_builder'; detail: string }
    | { kind: 'warehouse_refused'; detail: string }
    | { kind: 'breaks_joining_model'; models: string[]; detail: string }
    | { kind: 'access_change'; fields: string[]; detail: null }
    | { kind: 'already_failing'; detail: string };

/** One plain sentence on why a model was left out. */
export const summarizeSemanticStudioRejection = (
    model: string,
    rejection: SemanticStudioRejection,
): string => {
    switch (rejection.kind) {
        case 'query_builder':
            return `${model} can't be used in a query as written.`;
        case 'warehouse_refused':
            return `The warehouse refused ${model} when it was checked.`;
        case 'breaks_joining_model':
            return `This change would break ${rejection.models.join(', ')}, so ${model} was not added.`;
        case 'access_change':
            return `This would change who can see ${rejection.fields.join(', ')} in ${model}, which can't be changed here.`;
        case 'already_failing':
            return `${model} was already failing the warehouse check before this change, and the parts it changes fail too.`;
        default:
            return assertUnreachable(rejection, 'Unknown rejection kind');
    }
};

/** The sentence and the detail behind it, as the agent and a publish failure read it. */
export const formatSemanticStudioRejection = (
    model: string,
    rejection: SemanticStudioRejection,
): string =>
    [summarizeSemanticStudioRejection(model, rejection), rejection.detail]
        .filter(Boolean)
        .join(' ');

/** Whether asking the agent can fix a rejection; it cannot change access rules or a model that already fails. */
export const canAgentFixRejection = (
    kind: SemanticStudioRejection['kind'],
): boolean => {
    switch (kind) {
        case 'query_builder':
        case 'warehouse_refused':
        case 'breaks_joining_model':
            return true;
        case 'access_change':
        case 'already_failing':
            return false;
        default:
            return assertUnreachable(kind, 'Unknown rejection kind');
    }
};

/** How one model's part of a proposal fared: it joins the draft whole or not at all, so only a failed part carries refusals. */
export type SemanticLayerProposalItemResult =
    | {
          model: string;
          status: 'ready';
          changes: ModelFragmentChange[];
          refusals: [];
          error: null;
          rejection: null;
          notes: string[];
      }
    | {
          model: string;
          status: 'unchanged';
          changes: [];
          refusals: [];
          error: null;
          rejection: null;
          notes: [];
      }
    | {
          model: string;
          status: 'failed';
          changes: [];
          refusals: ModelFragmentRefusal[];
          error: string;
          /** Null when the change could not be applied to the model, before any check ran. */
          rejection: SemanticStudioRejection | null;
          notes: [];
      };

/** What one drafted change does to one model, as the agent asked for it. */
export type SemanticLayerDraftModelInput = {
    name: string;
    /** What to add or change on the model; null when it only removes. */
    yaml: string | null;
    /** Paths to remove, such as dimensions.amount.metrics.revenue. */
    remove: string[];
    removeModel: boolean;
    /** Paths left as they are live, whatever live holds when the draft is read. Absent on changes made before this existed. */
    restore?: string[];
};

/** One change in a person's draft, replayed on what is live whenever it is read. */
export type SemanticLayerDraftChange = {
    draftChangeUuid: string;
    /** The question that asked for this; null when none did. */
    question: string | null;
    createdAt: Date;
    models: {
        model: string;
        changes: ModelFragmentChange[];
        refusals: ModelFragmentRefusal[];
        /** Why this no longer applies to what is live; null when it does. */
        error: string | null;
    }[];
    /** Ids of the project context entries this change adds or replaces. */
    projectContextEntries: string[];
};

/** A part of a model that changed live and that the draft changes too, with each side's version of it as YAML. */
export type SemanticLayerDraftConflict = {
    /** Such as `metrics.revenue.sql`; empty for the model as a whole. */
    path: string;
    /** What the draft was based on; null when the part was not there. */
    base: string | null;
    /** What is live now; null when the part was removed. */
    live: string | null;
    /** What the draft leaves; null when the draft removes it. Publishing puts this in place of what is live. */
    mine: string | null;
};

/**
 * How a drafted model stands against live. `current`: nothing was published to it
 * since. `merged`: something was, in parts the draft does not touch, and the
 * draft sits on top of it. `conflict`: something was, in parts the draft changes
 * too, so publishing replaces someone else's change.
 */
export type SemanticLayerDraftReconciliation = {
    state: 'current' | 'merged' | 'conflict';
    /** The live version this was worked out against; null when the model is not live. Sent back when keeping the draft over it. */
    liveVersion: number | null;
    /** Paths published since the draft was based that it does not touch. */
    merged: string[];
    conflicts: SemanticLayerDraftConflict[];
};

/** Someone else with a draft of a model, and the parts of it they are changing. */
export type SemanticLayerDrafter = {
    userUuid: string;
    name: string;
    paths: string[];
    /** When they last added to their draft. */
    lastActiveAt: Date;
    /** No activity for a week or more. */
    isStale: boolean;
    /** Whether the viewer may discard this model's part of their draft: a project admin, once it is stale. */
    canDiscard: boolean;
};

/** One model as someone else's draft leaves it, against what is live; read-only. */
export type SemanticLayerOthersDraftModel = {
    model: string;
    /** Null when their draft creates the model. */
    contentBefore: string | null;
    /** Null when their draft removes the model. */
    contentAfter: string | null;
};

export type ApiSemanticLayerOthersDraftModelResponse =
    ApiSuccess<SemanticLayerOthersDraftModel>;

/** A model as the draft leaves it, against what is live. */
export type SemanticLayerDraftModel = {
    model: string;
    /** Null when the draft creates the model. */
    contentBefore: string | null;
    /** Null when the draft removes the model. */
    contentAfter: string | null;
    /** The model as the draft compiles it; null when it is removed or does not compile. */
    explore: Explore | null;
    /** How this model's draft stands against what was published since it was based; null when the base was not recorded. */
    reconciliation: SemanticLayerDraftReconciliation | null;
    /** Other people with unpublished changes to this model, and the parts each is changing; never the content. */
    alsoChanging: SemanticLayerDrafter[];
    /** The latest change published to this model since this draft first touched it, from another person or another of yours; null when none. */
    publishedSince: { by: string | null; at: Date; isYours: boolean } | null;
};

/** What became of a change that left the draft. */
export type SemanticLayerSettledDraftChange = {
    draftChangeUuid: string;
    status: 'applied' | 'discarded' | 'undone';
    /** The pull request an applied change was sent as; null when it went live on the server. */
    pullRequestUrl: string | null;
    /** The models the change touched. */
    models: string[];
    /** A project admin who discarded it as stale; null when its owner settled it. */
    discardedBy: { name: string; at: Date } | null;
};

/** What this person's changes waiting in an open pull request do to one model, against what is live. */
export type SemanticLayerInReviewModel = {
    model: string;
    pullRequestUrl: string;
    changes: ModelFragmentChange[];
    /** Null when the pull request creates the model. */
    contentBefore: string | null;
    /** Null when the pull request removes the model. */
    contentAfter: string | null;
};

/** The project context file in a draft, under a name no model can take since model names have no dots. */
export const SEMANTIC_STUDIO_PROJECT_CONTEXT_FILE = 'lightdash.project_context';

/** What the draft does to the project's context, as its file; publishing makes it what agents read. */
export type SemanticLayerDraftProjectContext = {
    /** Null when the project has no context yet. */
    contentBefore: string | null;
    contentAfter: string;
};

export type SemanticLayerDraft = {
    /** Oldest first: each builds on the ones before it. */
    changes: SemanticLayerDraftChange[];
    models: SemanticLayerDraftModel[];
    /** Null when the draft leaves the project context as it is. */
    projectContext: SemanticLayerDraftProjectContext | null;
    /** Models the draft leaves unable to compile. */
    errors: { model: string; message: string }[];
    settled: SemanticLayerSettledDraftChange[];
    inReview: SemanticLayerInReviewModel[];
    /** Every model other people have unpublished changes to, whether or not this draft touches it. */
    othersDrafting: { model: string; drafters: SemanticLayerDrafter[] }[];
};

export type ApiSemanticLayerDraftResponse = ApiSuccess<SemanticLayerDraft>;

/** The names of the models a person has changes in development on, read without replaying or compiling anything. */
export type SemanticLayerDraftedModels = { models: string[] };

export type ApiSemanticLayerDraftedModelsResponse =
    ApiSuccess<SemanticLayerDraftedModels>;

/** A value that changes whenever a person's draft would read differently; opaque. */
export type SemanticLayerDraftState = { fingerprint: string };

export type ApiSemanticLayerDraftStateResponse =
    ApiSuccess<SemanticLayerDraftState>;

export type SemanticLayerDraftApplyResult = {
    /** Null when nothing went live. */
    exploreCount: number | null;
    /** A draft applies whole, so any failure leaves it as it was. */
    failures: { model: string; error: string }[];
    /** The pull request the draft was sent as, for a project whose models live in a repository; null otherwise. */
    pullRequestUrl: string | null;
    /** Whether that pull request merged when publishing asked for it, and why not; null when no merge was asked. */
    merge: { merged: true } | { merged: false; reason: string } | null;
};

export type ApiSemanticLayerDraftApplyResponse =
    ApiSuccess<SemanticLayerDraftApplyResult>;

/** A saved chart or dashboard the draft would break; at most one uuid is set, to link to it. */
export type SemanticLayerDraftBreak = {
    name: string;
    error: string;
    chartUuid: string | null;
    dashboardUuid: string | null;
};

/** Saved content the draft would break, found by a background check of the draft as it is now. */
export type SemanticLayerDraftImpact = {
    /** `unchecked` when no check has run since the draft or the live models last changed. */
    status: 'unchecked' | 'checking' | 'done' | 'failed';
    breaks: SemanticLayerDraftBreak[];
};

export type ApiSemanticLayerDraftImpactResponse =
    ApiSuccess<SemanticLayerDraftImpact>;

export type SemanticLayerUndoRequest = {
    changeSetUuids: UUID[];
};

export type ApiSemanticLayerUndoResponse = ApiSuccess<{
    exploreCount: number;
}>;

/** A field the draft defines differently or removes, with the saved content that reads it. */
export type SemanticLayerDraftFieldUsage = {
    model: string;
    fieldId: string;
    label: string;
    /** `changed` keeps the field with a different definition, so numbers move; `removed` takes it away. */
    kind: 'changed' | 'removed';
    charts: { uuid: string; name: string }[];
    dashboards: number;
    scheduledDeliveries: number;
};

/** A field a change redefines or removes, to look up in saved content. */
export type SemanticLayerTouchedField = {
    model: string;
    fieldId: string;
    label: string;
    kind: 'changed' | 'removed';
};

export type SemanticLayerFieldUsageBody = {
    fields: SemanticLayerTouchedField[];
};

/** Saved content that reads what the draft changes: what to look at before publishing, whether or not anything breaks. */
export type SemanticLayerDraftUsage = {
    fields: SemanticLayerDraftFieldUsage[];
    /** How many changed or removed fields were looked up; the rest of a very large draft is not. */
    checkedFields: number;
};

export type ApiSemanticLayerDraftUsageResponse =
    ApiSuccess<SemanticLayerDraftUsage>;

/** Which way a change moves in a draft's order. */
export type SemanticLayerDraftMoveDirection = 'earlier' | 'later';

export type ApiSemanticLayerDraftKeepRequest = {
    /** The live version the person was shown, from the model's reconciliation. */
    liveVersion: number | null;
};

export type ApiSemanticLayerDraftTakeLiveRequest = {
    /** The part to leave as it is live, such as `metrics.revenue.sql`. */
    path: string;
};

export type ApiSemanticLayerDraftMoveRequest = {
    direction: SemanticLayerDraftMoveDirection;
};

export type SemanticStudioWorkspacePullRequestState =
    | 'open'
    | 'merged'
    | 'closed';

/** One piece of Studio work from its first proposed change until it is live or discarded. */
export type SemanticStudioWorkspace = {
    workspaceUuid: string;
    projectUuid: string;
    name: string;
    threadUuid: string | null;
    agentUuid: string | null;
    owner: { userUuid: string; name: string };
    isMine: boolean;
    /** The one your chat writes to and your development view reads. */
    isActive: boolean;
    /** The latest pull request its conversation opened, with its state when last checked. */
    pullRequest: {
        url: string;
        state: SemanticStudioWorkspacePullRequestState | null;
    } | null;
    createdAt: Date;
    updatedAt: Date;
    finishedAt: Date | null;
    /** Whether any of its draft went live here, without a pull request. */
    publishedLive: boolean;
};

/** Sent by a client that wants a person's unpublished model changes applied to what it reads. */
export const DEVELOPMENT_VIEW_HEADER = 'Lightdash-Development-View';

/** Names the preview project to read instead, for a project whose unpublished changes live on a branch. */
export const DEVELOPMENT_PREVIEW_HEADER = 'Lightdash-Development-Preview';

export const UNTITLED_WORKSPACE_NAME = 'Untitled';

/** A workspace name trimmed to `maxLength`; a blank one is untitled. */
export const normalizeWorkspaceName = (name: string, maxLength: number) =>
    name.trim().slice(0, maxLength) || UNTITLED_WORKSPACE_NAME;

/** A pull request not yet merged or closed; one whose state is unknown counts as open. */
export const isPullRequestOpen = (
    pullRequest: SemanticStudioWorkspace['pullRequest'],
): pullRequest is NonNullable<SemanticStudioWorkspace['pullRequest']> =>
    pullRequest !== null &&
    pullRequest.state !== 'merged' &&
    pullRequest.state !== 'closed';

/** A pull request's state as its CI checks report it. */
export const pullRequestStateOf = ({
    state,
    merged,
}: Pick<
    CiChecks,
    'state' | 'merged'
>): SemanticStudioWorkspacePullRequestState => {
    if (merged) return 'merged';
    return state === 'open' ? 'open' : 'closed';
};

/** A workspace that has not landed or been dropped yet. */
export const isOpenWorkspace = ({
    finishedAt,
    pullRequest,
}: Pick<SemanticStudioWorkspace, 'finishedAt' | 'pullRequest'>): boolean =>
    !finishedAt && (pullRequest === null || isPullRequestOpen(pullRequest));

export type SemanticStudioWorkspaces = {
    /** Your unfinished workspaces, the active one first. */
    mine: SemanticStudioWorkspace[];
    /** Others' unfinished workspaces in this project, to be aware of. */
    others: SemanticStudioWorkspace[];
    /** Your workspaces finished in the last two weeks, newest first. */
    recent: SemanticStudioWorkspace[];
};

export type ApiSemanticStudioWorkspacesResponse =
    ApiSuccess<SemanticStudioWorkspaces>;

export type ApiSemanticStudioWorkspaceResponse =
    ApiSuccess<SemanticStudioWorkspace>;

export type SemanticStudioBranchCompileStatus =
    | 'compiling'
    | 'ready'
    | 'failed';

/** Where the compile of a dbt change's branch stands. */
export type SemanticStudioBranchCompile = {
    status: SemanticStudioBranchCompileStatus;
    /** Null until a compile has read the branch. */
    branch: string | null;
    /** Why the latest compile failed; null otherwise. */
    error: string | null;
    /** Whether a compile has succeeded; until one has, Explore shows what is published. */
    hasExplores: boolean;
    requestedAt: Date;
    compiledAt: Date | null;
    /** The compile this describes; a newer request replaces it. */
    compileRequestUuid: string;
    /** Whether an agent's save asked for it, so a failure can go back to the agent. */
    requestedByAgent: boolean;
};

/** A hidden prompt that sends an agent's failed compile back to it. */
export type SemanticStudioBranchCompileFollowUp = {
    agentUuid: string;
    threadUuid: string;
    prompt: string;
};

export type SemanticStudioBranchCompileFollowUpBody = {
    compileRequestUuid: string;
    /** The Studio chat asking; only the chat of the checked-out change gets the follow-up. */
    threadUuid: string;
};

export type ApiSemanticStudioBranchCompileFollowUpResponse =
    ApiSuccess<SemanticStudioBranchCompileFollowUp | null>;

/** The change a person has checked out in a project, which the whole app shows them. */
export type SemanticStudioCheckout = {
    workspaceUuid: string;
    name: string;
    appliesAs: SemanticLayerApplyMode;
    /** Null for a change kept on the server, and for a dbt change with no compile asked for yet. */
    branchCompile: SemanticStudioBranchCompile | null;
};

/** The pull request of the checked-out draft, so a stale page cannot publish another one. */
export type SemanticStudioPublishBody = {
    prUrl: string;
};

/** A field of a draft that reads a column the warehouse does not have until the draft merges and its model is built. */
export type SemanticStudioUnbuiltField = {
    model: string;
    fieldId: string;
    label: string;
};

export type ApiSemanticStudioUnbuiltFieldsResponse = ApiSuccess<
    SemanticStudioUnbuiltField[]
>;

/** Null when the person is on what is published. */
export type ApiSemanticStudioCheckoutResponse =
    ApiSuccess<SemanticStudioCheckout | null>;

export type SemanticStudioWorkspaceStartBody = {
    threadUuid: string | null;
    name: string;
};

export type SemanticStudioWorkspaceRenameBody = { name: string };
