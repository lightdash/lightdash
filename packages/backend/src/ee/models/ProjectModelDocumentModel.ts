import {
    NotFoundError,
    type ProjectContextEntry,
    type SemanticLayerDraftModelInput,
    type SemanticLayerModelChange,
    type SemanticLayerModelCode,
    type SemanticLayerSettledDraftChange,
} from '@lightdash/common';
import { groupBy } from 'es-toolkit/compat';
import { Knex } from 'knex';
import {
    ProjectModelChangeSetsTableName,
    ProjectModelRevisionsTableName,
} from '../../database/entities/projectModelChangeSets';
import { ProjectModelDocumentsTableName } from '../../database/entities/projectModelDocuments';
import {
    ProjectModelDraftChangesTableName,
    type SettledDraftChangeStatus,
} from '../../database/entities/projectModelDraftChanges';
import {
    ProjectModelDraftImpactsTableName,
    type DraftImpactBreaks,
    type DraftImpactCheckStatus,
} from '../../database/entities/projectModelDraftImpacts';
import { UserTableName } from '../../database/entities/users';
import { AiPromptTableName } from '../database/entities/ai';
import { SemanticStudioWorkspacesTableName } from '../database/entities/semanticStudioWorkspaces';
import { SemanticStudioWorkspaceModel } from './SemanticStudioWorkspaceModel';

const MODEL_HISTORY_LIMIT = 50;
const SETTLED_DRAFT_CHANGES_LIMIT = 100;

export type ProjectModelDocument = Omit<SemanticLayerModelCode, 'history'>;

/** Draft changes to settle; with `model`, only that model's part of them. */
export type DraftSelection = { changeUuids: string[]; model: string | null };

/** How a live source model changed outside a draft. */
export type LiveModelChangeKind = 'edit' | 'as_code' | 'reset' | 'backfill';

/** What a change set comes from, and what it settles. */
export type ChangeSetSource =
    | { kind: 'draft'; promptUuid: string | null; drafts: DraftSelection }
    | { kind: 'undo'; reverts: string[] }
    | { kind: LiveModelChangeKind };

export type StoredDraftChange = {
    draftChangeUuid: string;
    promptUuid: string | null;
    question: string | null;
    createdAt: Date;
    models: SemanticLayerDraftModelInput[];
    /** The version each model was at when the change was made; null when that was not recorded. */
    baseVersions: Record<string, number | null> | null;
    /** Project context entries the change adds or replaces by id; null when it touches none. */
    projectContextEntries: ProjectContextEntry[] | null;
};

export type ChangeSet = {
    changeSetUuid: string;
    revertedByChangeSetUuid: string | null;
    createdAt: Date;
    revisions: {
        name: string;
        contentBefore: string | null;
        contentAfter: string | null;
    }[];
};

type DraftPerson = { projectUuid: string; userUuid: string };

/** A person's draft is the one of their active Studio workspace; null when they have none. */
export type DraftOwner = DraftPerson & { workspaceUuid: string | null };

type NewDraftChange = DraftOwner & {
    promptUuid: string | null;
    models: SemanticLayerDraftModelInput[];
    baseVersions: Record<string, number | null> | null;
    projectContextEntries: ProjectContextEntry[] | null;
};

/** One workspace's draft alone, without changes from before drafts had workspaces. */
export type WorkspaceDraftOwner = DraftPerson & { workspaceUuid: string };

export type DraftImpactCheck = {
    draftHash: string;
    status: DraftImpactCheckStatus;
    breaks: DraftImpactBreaks | null;
    startedAt: Date;
};

/** Someone else's open draft on a project. */
export type OtherDrafter = {
    userUuid: string;
    name: string;
    models: string[];
    /** When they last added to their draft. */
    lastActiveAt: Date;
    /** Their draft, oldest change first. */
    changes: {
        draftChangeUuid: string;
        workspaceUuid: string | null;
        models: SemanticLayerDraftModelInput[];
    }[];
};

/** How a check ended: with what the draft breaks, or without an answer. */
export type DraftImpactOutcome =
    | { status: 'done'; breaks: DraftImpactBreaks }
    | { status: 'failed' };

/** Another write changed the project's models or draft after they were read. */
export class ModelDocumentsChangedError extends Error {
    constructor() {
        super('The semantic layer changed while this change was being made');
        this.name = 'ModelDocumentsChangedError';
    }
}

/** The native model YAML a project keeps on the server, its history, and each person's draft of changes to it. */
export class ProjectModelDocumentModel {
    private readonly database: Knex;

    constructor({ database }: { database: Knex }) {
        this.database = database;
    }

    private static openDraftChanges(
        database: Knex,
        { projectUuid, userUuid, workspaceUuid }: DraftOwner,
    ) {
        const workspaceColumn = `${ProjectModelDraftChangesTableName}.workspace_uuid`;
        return database(ProjectModelDraftChangesTableName)
            .where(workspaceColumn, workspaceUuid)
            .where(
                `${ProjectModelDraftChangesTableName}.project_uuid`,
                projectUuid,
            )
            .where(
                `${ProjectModelDraftChangesTableName}.created_by_user_uuid`,
                userUuid,
            )
            .where(`${ProjectModelDraftChangesTableName}.status`, 'draft');
    }

    /** The project's warehouse model documents; live source models are read by their source. */
    async findDocuments(projectUuid: string): Promise<ProjectModelDocument[]> {
        const rows = await this.database(ProjectModelDocumentsTableName)
            .select('name', 'content', 'document_version')
            .where('project_uuid', projectUuid)
            .whereNull('external_connection_uuid')
            .orderBy('name');
        return rows.map(({ name, content, document_version: version }) => ({
            name,
            content,
            version,
        }));
    }

    /** A live source's model documents, read in the caller's transaction when given. */
    async findDocumentsForLiveSource(
        externalConnectionUuid: string,
        trx: Knex = this.database,
    ): Promise<ProjectModelDocument[]> {
        const rows = await trx(ProjectModelDocumentsTableName)
            .select('name', 'content', 'document_version')
            .where('external_connection_uuid', externalConnectionUuid)
            .orderBy('name');
        return rows.map(({ name, content, document_version: version }) => ({
            name,
            content,
            version,
        }));
    }

    /** One live source model document by name, read in the caller's transaction when given; undefined when there is none. */
    async findLiveDocument(
        externalConnectionUuid: string,
        name: string,
        trx: Knex = this.database,
    ): Promise<ProjectModelDocument | undefined> {
        const row = await trx(ProjectModelDocumentsTableName)
            .select('name', 'content', 'document_version')
            .where('external_connection_uuid', externalConnectionUuid)
            .where('name', name)
            .first();
        return (
            row && {
                name: row.name,
                content: row.content,
                version: row.document_version,
            }
        );
    }

    async findChangeSets(
        projectUuid: string,
        changeSetUuids: string[],
    ): Promise<ChangeSet[]> {
        const changeSets = await this.database(ProjectModelChangeSetsTableName)
            .select(
                'project_model_change_set_uuid',
                'reverted_by_change_set_uuid',
                'created_at',
            )
            .where('project_uuid', projectUuid)
            .whereIn('project_model_change_set_uuid', changeSetUuids);
        const revisions = groupBy(
            await this.database(ProjectModelRevisionsTableName)
                .select(
                    'project_model_change_set_uuid',
                    'name',
                    'content_before',
                    'content_after',
                )
                .whereIn(
                    'project_model_change_set_uuid',
                    changeSets.map((row) => row.project_model_change_set_uuid),
                ),
            (revision) => revision.project_model_change_set_uuid,
        );
        return changeSets.map((row) => ({
            changeSetUuid: row.project_model_change_set_uuid,
            revertedByChangeSetUuid: row.reverted_by_change_set_uuid,
            createdAt: row.created_at,
            revisions: (revisions[row.project_model_change_set_uuid] ?? []).map(
                (revision) => ({
                    name: revision.name,
                    contentBefore: revision.content_before,
                    contentAfter: revision.content_after,
                }),
            ),
        }));
    }

    /** The changes to one model, newest first, with their full content before and after. */
    async findModelHistory(
        projectUuid: string,
        name: string,
    ): Promise<Omit<SemanticLayerModelChange, 'replaced'>[]> {
        const changeSetUuid = `${ProjectModelRevisionsTableName}.project_model_change_set_uuid`;
        const rows = await this.database(ProjectModelRevisionsTableName)
            .innerJoin(
                ProjectModelChangeSetsTableName,
                `${ProjectModelChangeSetsTableName}.project_model_change_set_uuid`,
                changeSetUuid,
            )
            .leftJoin(
                AiPromptTableName,
                `${AiPromptTableName}.ai_prompt_uuid`,
                `${ProjectModelChangeSetsTableName}.prompt_uuid`,
            )
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${ProjectModelChangeSetsTableName}.created_by_user_uuid`,
            )
            .select({
                changeSetUuid,
                firstName: `${UserTableName}.first_name`,
                lastName: `${UserTableName}.last_name`,
                byUserUuid: `${UserTableName}.user_uuid`,
                contentBefore: `${ProjectModelRevisionsTableName}.content_before`,
                contentAfter: `${ProjectModelRevisionsTableName}.content_after`,
                source: `${ProjectModelChangeSetsTableName}.kind`,
                revertedBy: `${ProjectModelChangeSetsTableName}.reverted_by_change_set_uuid`,
                createdAt: `${ProjectModelChangeSetsTableName}.created_at`,
                question: `${AiPromptTableName}.prompt`,
            })
            .where(
                `${ProjectModelChangeSetsTableName}.project_uuid`,
                projectUuid,
            )
            .where(`${ProjectModelRevisionsTableName}.name`, name)
            .orderBy(`${ProjectModelChangeSetsTableName}.created_at`, 'desc')
            .limit(MODEL_HISTORY_LIMIT);
        const others = groupBy(
            await this.database(ProjectModelRevisionsTableName)
                .select('project_model_change_set_uuid', 'name')
                .whereIn(
                    'project_model_change_set_uuid',
                    rows.map((row) => row.changeSetUuid),
                )
                .whereNot('name', name)
                .orderBy('name'),
            (other) => other.project_model_change_set_uuid,
        );
        return rows.map(({ revertedBy, firstName, lastName, ...row }) => ({
            ...row,
            by:
                typeof firstName === 'string'
                    ? `${firstName} ${lastName ?? ''}`.trim()
                    : null,
            reverted: revertedBy !== null,
            otherModels: (others[row.changeSetUuid] ?? []).map(
                (other) => other.name,
            ),
        }));
    }

    /** A person's draft on a project, oldest first. */
    async findDraftChanges(owner: DraftOwner): Promise<StoredDraftChange[]> {
        return ProjectModelDocumentModel.selectDraftChanges(
            ProjectModelDocumentModel.openDraftChanges(this.database, owner),
        );
    }

    async findWorkspaceDraftChanges({
        projectUuid,
        userUuid,
        workspaceUuid,
    }: WorkspaceDraftOwner): Promise<StoredDraftChange[]> {
        return this.findDraftChanges({ projectUuid, userUuid, workspaceUuid });
    }

    private static selectDraftChanges(
        query: ReturnType<typeof ProjectModelDocumentModel.openDraftChanges>,
    ): Promise<StoredDraftChange[]> {
        return query
            .leftJoin(
                AiPromptTableName,
                `${AiPromptTableName}.ai_prompt_uuid`,
                `${ProjectModelDraftChangesTableName}.prompt_uuid`,
            )
            .select({
                draftChangeUuid: `${ProjectModelDraftChangesTableName}.project_model_draft_change_uuid`,
                promptUuid: `${ProjectModelDraftChangesTableName}.prompt_uuid`,
                question: `${AiPromptTableName}.prompt`,
                createdAt: `${ProjectModelDraftChangesTableName}.created_at`,
                models: `${ProjectModelDraftChangesTableName}.models`,
                baseVersions: `${ProjectModelDraftChangesTableName}.base_versions`,
                projectContextEntries: `${ProjectModelDraftChangesTableName}.project_context_entries`,
            })
            .orderBy(`${ProjectModelDraftChangesTableName}.created_at`, 'asc');
    }

    /**
     * Swaps the place of two of a person's draft changes. A draft has no order of
     * its own beyond when each change was made, so the two trade times.
     */
    async swapDraftChanges(
        owner: DraftOwner,
        [first, second]: [string, string],
    ): Promise<void> {
        const table = ProjectModelDraftChangesTableName;
        await this.database.transaction(async (trx) => {
            const timeOf = (uuid: string) =>
                trx(table)
                    .select('created_at')
                    .where('project_model_draft_change_uuid', uuid);
            // One statement, so each side reads the other's time as it was, at the precision the database keeps.
            const swapped = await ProjectModelDocumentModel.openDraftChanges(
                trx,
                owner,
            )
                .whereIn('project_model_draft_change_uuid', [first, second])
                .update({
                    created_at: trx.raw(
                        'coalesce(case project_model_draft_change_uuid when ? then (?) else (?) end, created_at)',
                        [first, timeOf(second), timeOf(first)],
                    ),
                });
            // Rolls back a swap that found only one of the two.
            if (swapped !== 2) {
                throw new NotFoundError('Nothing in the draft matches');
            }
        });
    }

    /** Runs one publish at a time for a person on a project, on whichever server it lands; a second one waits its turn. */
    async withPublishLock<T>(
        { projectUuid, userUuid }: DraftPerson,
        publish: () => Promise<T>,
    ): Promise<T> {
        // Holds one pooled connection per concurrent publish; move to a lock row with a timestamp if publishes pile up.
        return this.database.transaction(async (trx) => {
            await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [
                `semantic-studio-publish:${projectUuid}:${userUuid}`,
            ]);
            return publish();
        });
    }

    /** What decides how a person's draft reads, without any of its content: every model's live version and every open change on the project. */
    async findDraftState(projectUuid: string): Promise<{
        versions: { name: string; version: number }[];
        changes: {
            uuid: string;
            userUuid: string;
            at: Date;
            baseVersions: Record<string, number | null> | null;
        }[];
    }> {
        // A repository-backed project has no versions, so a change there moves nothing here.
        const [versions, changes] = await Promise.all([
            this.database(ProjectModelDocumentsTableName)
                .select({ name: 'name', version: 'document_version' })
                .where('project_uuid', projectUuid)
                .orderBy('name'),
            this.database(ProjectModelDraftChangesTableName)
                .select({
                    uuid: 'project_model_draft_change_uuid',
                    userUuid: 'created_by_user_uuid',
                    at: 'created_at',
                    baseVersions: 'base_versions',
                })
                .where('project_uuid', projectUuid)
                .where('status', 'draft')
                .orderBy('created_at', 'asc'),
        ]);
        return { versions, changes };
    }

    /** Bases a person's draft of one model on the given version, once they have seen what was published and kept their own; false, and nothing written, when live is no longer at that version. */
    async rebaseDraftChanges(
        owner: DraftOwner,
        model: string,
        version: number | null,
    ): Promise<boolean> {
        return this.database.transaction(async (trx) => {
            // Held until this commits, so a publish to the model lands wholly before or wholly after.
            const live = await trx(ProjectModelDocumentsTableName)
                .select('document_version')
                .where('project_uuid', owner.projectUuid)
                .where('name', model)
                .forUpdate()
                .first();
            if ((live?.document_version ?? null) !== version) return false;
            await ProjectModelDocumentModel.openDraftChanges(trx, owner)
                .whereRaw('models @> ?::jsonb', [
                    JSON.stringify([{ name: model }]),
                ])
                .update({
                    base_versions: trx.raw(
                        "jsonb_set(coalesce(base_versions, '{}'::jsonb), ?::text[], ?::jsonb)",
                        [[model], JSON.stringify(version)],
                    ),
                });
            return true;
        });
    }

    /** What each of these models held at a given version, by model name; a version that was never written is left out. */
    async findDocumentsAt(
        projectUuid: string,
        versions: Map<string, number>,
    ): Promise<Map<string, string | null>> {
        if (versions.size === 0) return new Map();
        const rows = await this.database(ProjectModelRevisionsTableName)
            .innerJoin(
                ProjectModelChangeSetsTableName,
                `${ProjectModelChangeSetsTableName}.project_model_change_set_uuid`,
                `${ProjectModelRevisionsTableName}.project_model_change_set_uuid`,
            )
            .select<
                { name: string; version: number; content: string | null }[]
            >({
                name: `${ProjectModelRevisionsTableName}.name`,
                version: `${ProjectModelRevisionsTableName}.document_version`,
                content: `${ProjectModelRevisionsTableName}.content_after`,
            })
            .where(
                `${ProjectModelChangeSetsTableName}.project_uuid`,
                projectUuid,
            )
            .whereIn(`${ProjectModelRevisionsTableName}.name`, [
                ...versions.keys(),
            ])
            // Narrowed here so no other version's YAML is read; the exact pairing is checked below.
            .whereIn(`${ProjectModelRevisionsTableName}.document_version`, [
                ...new Set(versions.values()),
            ])
            .orderBy(`${ProjectModelChangeSetsTableName}.created_at`, 'asc');
        return new Map(
            rows
                .filter(({ name, version }) => versions.get(name) === version)
                .map(({ name, content }) => [name, content]),
        );
    }

    /** The models other people have unpublished changes to, with who and when they last changed their draft. */
    async findOtherDrafters(
        projectUuid: string,
        userUuid: string,
    ): Promise<OtherDrafter[]> {
        const rows = await this.database(ProjectModelDraftChangesTableName)
            .innerJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${ProjectModelDraftChangesTableName}.created_by_user_uuid`,
            )
            .select<
                {
                    userUuid: string;
                    firstName: string;
                    lastName: string;
                    draftChangeUuid: string;
                    workspaceUuid: string | null;
                    createdAt: Date;
                    models: SemanticLayerDraftModelInput[];
                }[]
            >({
                userUuid: `${UserTableName}.user_uuid`,
                firstName: `${UserTableName}.first_name`,
                lastName: `${UserTableName}.last_name`,
                draftChangeUuid: `${ProjectModelDraftChangesTableName}.project_model_draft_change_uuid`,
                workspaceUuid: `${ProjectModelDraftChangesTableName}.workspace_uuid`,
                createdAt: `${ProjectModelDraftChangesTableName}.created_at`,
                models: `${ProjectModelDraftChangesTableName}.models`,
            })
            .where(
                `${ProjectModelDraftChangesTableName}.project_uuid`,
                projectUuid,
            )
            .where(`${ProjectModelDraftChangesTableName}.status`, 'draft')
            .whereNot(
                `${ProjectModelDraftChangesTableName}.created_by_user_uuid`,
                userUuid,
            )
            .orderBy(`${ProjectModelDraftChangesTableName}.created_at`, 'asc');
        return Object.values(groupBy(rows, (row) => row.userUuid)).map(
            (changes) => ({
                userUuid: changes[0].userUuid,
                name: `${changes[0].firstName} ${changes[0].lastName}`.trim(),
                models: [
                    ...new Set(
                        changes.flatMap(({ models }) =>
                            models.map(({ name }) => name),
                        ),
                    ),
                ],
                lastActiveAt: new Date(
                    Math.max(
                        ...changes.map(({ createdAt }) => createdAt.getTime()),
                    ),
                ),
                changes: changes.map(
                    ({ draftChangeUuid, workspaceUuid, models }) => ({
                        draftChangeUuid,
                        workspaceUuid,
                        models,
                    }),
                ),
            }),
        );
    }

    /** The latest change published to each of these models after the given time, by anyone, marking the person's own. */
    async findPublishedSince(
        projectUuid: string,
        userUuid: string,
        since: Map<string, Date>,
    ): Promise<Map<string, { by: string | null; at: Date; isYours: boolean }>> {
        if (since.size === 0) return new Map();
        const rows = await this.database(ProjectModelRevisionsTableName)
            .innerJoin(
                ProjectModelChangeSetsTableName,
                `${ProjectModelChangeSetsTableName}.project_model_change_set_uuid`,
                `${ProjectModelRevisionsTableName}.project_model_change_set_uuid`,
            )
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${ProjectModelChangeSetsTableName}.created_by_user_uuid`,
            )
            .select<
                {
                    model: string;
                    firstName: string | null;
                    lastName: string | null;
                    at: Date;
                    publisherUuid: string | null;
                }[]
            >({
                model: `${ProjectModelRevisionsTableName}.name`,
                firstName: `${UserTableName}.first_name`,
                lastName: `${UserTableName}.last_name`,
                at: `${ProjectModelChangeSetsTableName}.created_at`,
                publisherUuid: `${ProjectModelChangeSetsTableName}.created_by_user_uuid`,
            })
            .where(
                `${ProjectModelChangeSetsTableName}.project_uuid`,
                projectUuid,
            )
            .whereIn(`${ProjectModelRevisionsTableName}.name`, [
                ...since.keys(),
            ])
            // Nothing older than the oldest start can count; each model's own start is checked below.
            .where(
                `${ProjectModelChangeSetsTableName}.created_at`,
                '>',
                new Date(
                    Math.min(...[...since.values()].map((at) => at.getTime())),
                ),
            )
            .orderBy(`${ProjectModelChangeSetsTableName}.created_at`, 'asc');
        // Oldest first, so the last one kept for a model is its latest.
        return new Map(
            rows.flatMap(
                ({ model, firstName, lastName, at, publisherUuid }) => {
                    const started = since.get(model);
                    return started && at > started
                        ? [
                              [
                                  model,
                                  {
                                      by:
                                          firstName === null
                                              ? null
                                              : `${firstName} ${lastName ?? ''}`.trim(),
                                      at,
                                      isYours: publisherUuid === userUuid,
                                  },
                              ],
                          ]
                        : [];
                },
            ),
        );
    }

    /** A person's changes sent as pull requests that are still open, oldest first. */
    async findInReviewDraftChanges(
        projectUuid: string,
        userUuid: string,
    ): Promise<
        { pullRequestUrl: string; models: SemanticLayerDraftModelInput[] }[]
    > {
        return this.database(ProjectModelDraftChangesTableName)
            .innerJoin(
                SemanticStudioWorkspacesTableName,
                `${SemanticStudioWorkspacesTableName}.semantic_studio_workspace_uuid`,
                `${ProjectModelDraftChangesTableName}.workspace_uuid`,
            )
            .select<
                {
                    pullRequestUrl: string;
                    models: SemanticLayerDraftModelInput[];
                }[]
            >({
                pullRequestUrl: `${ProjectModelDraftChangesTableName}.applied_pull_request_url`,
                models: `${ProjectModelDraftChangesTableName}.models`,
            })
            .where(
                `${ProjectModelDraftChangesTableName}.project_uuid`,
                projectUuid,
            )
            .where(
                `${ProjectModelDraftChangesTableName}.created_by_user_uuid`,
                userUuid,
            )
            .where(`${ProjectModelDraftChangesTableName}.status`, 'applied')
            .where(
                `${SemanticStudioWorkspacesTableName}.pull_request_state`,
                'open',
            )
            .whereRaw('?? = ??', [
                `${SemanticStudioWorkspacesTableName}.pull_request_url`,
                `${ProjectModelDraftChangesTableName}.applied_pull_request_url`,
            ])
            .orderBy(`${ProjectModelDraftChangesTableName}.created_at`, 'asc')
            .limit(SETTLED_DRAFT_CHANGES_LIMIT);
    }

    /** What became of a person's recent draft changes, newest first. */
    async findSettledDraftChanges(
        projectUuid: string,
        userUuid: string,
    ): Promise<SemanticLayerSettledDraftChange[]> {
        const rows = await this.database(ProjectModelDraftChangesTableName)
            .leftJoin(
                ProjectModelChangeSetsTableName,
                `${ProjectModelChangeSetsTableName}.project_model_change_set_uuid`,
                `${ProjectModelDraftChangesTableName}.applied_change_set_uuid`,
            )
            .leftJoin(
                `${UserTableName} as discarder`,
                'discarder.user_uuid',
                `${ProjectModelDraftChangesTableName}.discarded_by_user_uuid`,
            )
            .select<
                {
                    draftChangeUuid: string;
                    status: SettledDraftChangeStatus;
                    pullRequestUrl: string | null;
                    revertedBy: string | null;
                    models: SemanticLayerDraftModelInput[];
                    discarderFirstName: string | null;
                    discarderLastName: string | null;
                    discardedAt: Date | null;
                }[]
            >({
                draftChangeUuid: `${ProjectModelDraftChangesTableName}.project_model_draft_change_uuid`,
                status: `${ProjectModelDraftChangesTableName}.status`,
                pullRequestUrl: `${ProjectModelDraftChangesTableName}.applied_pull_request_url`,
                revertedBy: `${ProjectModelChangeSetsTableName}.reverted_by_change_set_uuid`,
                models: `${ProjectModelDraftChangesTableName}.models`,
                discarderFirstName: 'discarder.first_name',
                discarderLastName: 'discarder.last_name',
                discardedAt: `${ProjectModelDraftChangesTableName}.discarded_at`,
            })
            .where(
                `${ProjectModelDraftChangesTableName}.project_uuid`,
                projectUuid,
            )
            .where(
                `${ProjectModelDraftChangesTableName}.created_by_user_uuid`,
                userUuid,
            )
            .whereNot(`${ProjectModelDraftChangesTableName}.status`, 'draft')
            .orderBy(`${ProjectModelDraftChangesTableName}.created_at`, 'desc')
            .limit(SETTLED_DRAFT_CHANGES_LIMIT);
        return rows.map(
            ({
                draftChangeUuid,
                status,
                pullRequestUrl,
                revertedBy,
                models,
                discarderFirstName,
                discarderLastName,
                discardedAt,
            }) => ({
                draftChangeUuid,
                status: revertedBy ? 'undone' : status,
                pullRequestUrl,
                models: models.map(({ name }) => name),
                // Someone since removed has no name to show.
                discardedBy:
                    discardedAt !== null && discarderFirstName !== null
                        ? {
                              name: `${discarderFirstName} ${discarderLastName ?? ''}`.trim(),
                              at: discardedAt,
                          }
                        : null,
            }),
        );
    }

    async createCheckedOutDraftChange(
        /** `changeName` names the change this starts when the person is on Live. */
        input: NewDraftChange & { changeName: string },
        organizationUuid: string,
    ) {
        return this.database.transaction(async (trx) => {
            const checkedOut =
                await SemanticStudioWorkspaceModel.checkOutForDraft(
                    trx,
                    input,
                    {
                        expectedWorkspaceUuid: input.workspaceUuid,
                        organizationUuid,
                        name: input.changeName,
                        promptUuid: input.promptUuid,
                    },
                );
            if (!checkedOut) throw new ModelDocumentsChangedError();
            const { workspaceUuid, startedChange } = checkedOut;
            const draftChangeUuid = await this.createDraftChange(
                { ...input, workspaceUuid },
                trx,
            );
            return { workspaceUuid, draftChangeUuid, startedChange };
        });
    }

    async createDraftChange(
        {
            projectUuid,
            userUuid,
            workspaceUuid,
            promptUuid,
            models,
            baseVersions,
            projectContextEntries,
        }: NewDraftChange,
        database: Knex = this.database,
    ): Promise<string> {
        const [{ project_model_draft_change_uuid: draftChangeUuid }] =
            await database(ProjectModelDraftChangesTableName)
                .insert({
                    project_uuid: projectUuid,
                    created_by_user_uuid: userUuid,
                    workspace_uuid: workspaceUuid,
                    prompt_uuid: promptUuid,
                    models: JSON.stringify(models),
                    base_versions:
                        baseVersions === null
                            ? null
                            : JSON.stringify(baseVersions),
                    project_context_entries:
                        projectContextEntries === null
                            ? null
                            : JSON.stringify(projectContextEntries),
                })
                .returning('project_model_draft_change_uuid');
        return draftChangeUuid;
    }

    /** This person's latest check of their draft against saved content, whatever draft it was for. */
    async findDraftImpactCheck({
        projectUuid,
        userUuid,
    }: DraftPerson): Promise<DraftImpactCheck | null> {
        const row = await this.database(ProjectModelDraftImpactsTableName)
            .where({
                project_uuid: projectUuid,
                created_by_user_uuid: userUuid,
            })
            .first();
        return row
            ? {
                  draftHash: row.draft_hash,
                  status: row.status,
                  breaks: row.breaks,
                  startedAt: row.created_at,
              }
            : null;
    }

    /** Marks a check of this draft as running, replacing the person's previous one. */
    async startDraftImpactCheck({
        projectUuid,
        userUuid,
        draftHash,
    }: DraftPerson & { draftHash: string }): Promise<void> {
        await this.database(ProjectModelDraftImpactsTableName)
            .insert({
                project_uuid: projectUuid,
                created_by_user_uuid: userUuid,
                draft_hash: draftHash,
                status: 'checking',
                breaks: null,
                created_at: new Date(),
            })
            .onConflict(['project_uuid', 'created_by_user_uuid'])
            .merge();
    }

    /** Records how a check ended, unless a check of a newer draft replaced it. */
    async finishDraftImpactCheck({
        projectUuid,
        userUuid,
        draftHash,
        outcome,
    }: DraftPerson & {
        draftHash: string;
        outcome: DraftImpactOutcome;
    }): Promise<void> {
        await this.database(ProjectModelDraftImpactsTableName)
            .where({
                project_uuid: projectUuid,
                created_by_user_uuid: userUuid,
                draft_hash: draftHash,
            })
            .update({
                status: outcome.status,
                breaks:
                    outcome.status === 'done'
                        ? JSON.stringify(outcome.breaks)
                        : null,
            });
    }

    /** Moves `model` out of draft changes that also touch other models into one change of its own; returns the changes now holding only it. */
    private static async isolateDraftModel(
        trx: Knex.Transaction,
        owner: DraftOwner,
        changeUuids: string[],
        model: string,
    ): Promise<string[]> {
        const rows = await ProjectModelDocumentModel.openDraftChanges(
            trx,
            owner,
        )
            .whereIn('project_model_draft_change_uuid', changeUuids)
            .orderBy('created_at', 'asc')
            .select(
                'project_model_draft_change_uuid',
                'prompt_uuid',
                'created_at',
                'models',
                'base_versions',
            );
        const holding = rows.filter(({ models }) =>
            models.some(({ name }) => name === model),
        );
        const mixed = holding.filter(({ models }) =>
            models.some(({ name }) => name !== model),
        );
        const alone = holding
            .filter((row) => !mixed.includes(row))
            .map((row) => row.project_model_draft_change_uuid);
        if (mixed.length === 0) return alone;
        await Promise.all(
            mixed.map((row) =>
                trx(ProjectModelDraftChangesTableName)
                    .where(
                        'project_model_draft_change_uuid',
                        row.project_model_draft_change_uuid,
                    )
                    .update({
                        models: JSON.stringify(
                            row.models.filter(({ name }) => name !== model),
                        ),
                    }),
            ),
        );
        const [{ project_model_draft_change_uuid: moved }] = await trx(
            ProjectModelDraftChangesTableName,
        )
            .insert({
                project_uuid: owner.projectUuid,
                created_by_user_uuid: owner.userUuid,
                workspace_uuid: owner.workspaceUuid,
                prompt_uuid: mixed[mixed.length - 1].prompt_uuid,
                // Where the first of them was, so later changes still build on it.
                created_at: mixed[0].created_at,
                // The oldest base recorded for this model among them.
                base_versions: JSON.stringify(
                    Object.fromEntries(
                        mixed
                            .flatMap(({ base_versions: bases }) =>
                                bases && model in bases ? [bases[model]] : [],
                            )
                            .sort((a, b) => (a ?? -1) - (b ?? -1))
                            .slice(0, 1)
                            .map((version) => [model, version]),
                    ),
                ),
                models: JSON.stringify(
                    mixed.flatMap(({ models }) =>
                        models.filter(({ name }) => name === model),
                    ),
                ),
            })
            .returning('project_model_draft_change_uuid');
        return [...alone, moved];
    }

    private static async updateSelectedDraftChanges(
        trx: Knex.Transaction,
        owner: DraftOwner,
        { changeUuids, model }: DraftSelection,
        outcome: {
            status: SettledDraftChangeStatus;
            applied_change_set_uuid: string | null;
            applied_pull_request_url: string | null;
            discarded_by_user_uuid: string | null;
            discarded_at: Date | null;
        },
    ): Promise<number> {
        const settling =
            model === null
                ? changeUuids
                : await ProjectModelDocumentModel.isolateDraftModel(
                      trx,
                      owner,
                      changeUuids,
                      model,
                  );
        return ProjectModelDocumentModel.openDraftChanges(trx, owner)
            .whereIn('project_model_draft_change_uuid', settling)
            .update(outcome);
    }

    /** Settles draft changes without writing models; returns how many it settled. */
    async updateDraftChangeStatus({
        drafts,
        status,
        pullRequestUrl,
        discardedByUserUuid,
        withSettled,
        ...owner
    }: DraftOwner & {
        drafts: DraftSelection;
        status: SettledDraftChangeStatus;
        /** The pull request an applied draft was sent as; null for anything else. */
        pullRequestUrl: string | null;
        /** Someone other than the owner discarding it; null for anything else. */
        discardedByUserUuid: string | null;
        /** Runs in the same transaction once the rows are settled, given how many were; a throw settles nothing. */
        withSettled?: (trx: Knex.Transaction, settled: number) => Promise<void>;
    }): Promise<number> {
        return this.database.transaction(async (trx) => {
            const settled =
                await ProjectModelDocumentModel.updateSelectedDraftChanges(
                    trx,
                    owner,
                    drafts,
                    {
                        status,
                        applied_change_set_uuid: null,
                        applied_pull_request_url: pullRequestUrl,
                        discarded_by_user_uuid: discardedByUserUuid,
                        discarded_at:
                            discardedByUserUuid === null ? null : new Date(),
                    },
                );
            await withSettled?.(trx, settled);
            return settled;
        });
    }

    /** Writes documents, revisions and a change set, then runs `deploy`, under a per-project lock; throws ModelDocumentsChangedError on a stale read. */
    async createChangeSet<T>(
        {
            source,
            readVersions,
            documents,
            externalConnectionUuid,
            withSettled,
            ...owner
        }: Omit<DraftOwner, 'userUuid'> & {
            /** Null when no one made the change, as for a live source's starting models. */
            userUuid: string | null;
            source: ChangeSetSource;
            /** The version of every document the change set covers (the warehouse models, or one live source's models) as read before the change was made. */
            readVersions: Map<string, number>;
            /** Content null deletes the document. */
            documents: { name: string; content: string | null }[];
            /** The live source whose models these are; omitted for warehouse models. */
            externalConnectionUuid?: string;
            /** Runs in the same transaction once the draft's rows are settled; a throw writes nothing. */
            withSettled?: (trx: Knex.Transaction) => Promise<void>;
        },
        /** Runs in the change set's transaction, so it reads the documents as written. */
        deploy: (trx: Knex.Transaction) => Promise<T>,
    ): Promise<{ changeSetUuid: string; deployed: T }> {
        const { projectUuid, userUuid } = owner;
        return this.database.transaction(async (trx) => {
            await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [
                `semantic-layer:${projectUuid}`,
            ]);
            // Warehouse models and each live source's models deploy apart, so a write only goes stale when its own group changed.
            const stored = await trx(ProjectModelDocumentsTableName)
                .select('name', 'content', 'document_version')
                .where('project_uuid', projectUuid)
                .where(
                    'external_connection_uuid',
                    externalConnectionUuid ?? null,
                );
            const unchanged =
                stored.length === readVersions.size &&
                stored.every(
                    (row) =>
                        readVersions.get(row.name) === row.document_version,
                );
            if (!unchanged) throw new ModelDocumentsChangedError();

            const [{ project_model_change_set_uuid: changeSetUuid }] =
                await trx(ProjectModelChangeSetsTableName)
                    .insert({
                        project_uuid: projectUuid,
                        kind: source.kind,
                        prompt_uuid:
                            source.kind === 'draft' ? source.promptUuid : null,
                        created_by_user_uuid: userUuid,
                        // Taken under the lock, so history orders the way writes landed.
                        created_at: trx.raw('clock_timestamp()'),
                    })
                    .returning('project_model_change_set_uuid');

            const before = new Map(stored.map((row) => [row.name, row]));
            const added = documents
                .map(({ name }) => name)
                .filter((name) => !before.has(name));
            // A model made again keeps counting from its last version, so an old base never reads as live.
            const lastVersions = new Map(
                added.length === 0
                    ? []
                    : (
                          await trx(ProjectModelRevisionsTableName)
                              .innerJoin(
                                  ProjectModelChangeSetsTableName,
                                  `${ProjectModelChangeSetsTableName}.project_model_change_set_uuid`,
                                  `${ProjectModelRevisionsTableName}.project_model_change_set_uuid`,
                              )
                              .where(
                                  `${ProjectModelChangeSetsTableName}.project_uuid`,
                                  projectUuid,
                              )
                              .whereIn(
                                  `${ProjectModelRevisionsTableName}.name`,
                                  added,
                              )
                              .groupBy(`${ProjectModelRevisionsTableName}.name`)
                              .select({
                                  name: `${ProjectModelRevisionsTableName}.name`,
                              })
                              .max({
                                  version: `${ProjectModelRevisionsTableName}.document_version`,
                              })
                      ).map(({ name, version }): [string, number] => [
                          name,
                          Number(version),
                      ]),
            );
            await Promise.all(
                documents.map(async ({ name, content }) => {
                    const current = before.get(name);
                    const version =
                        (current?.document_version ??
                            lastVersions.get(name) ??
                            0) + 1;
                    const document = () =>
                        trx(ProjectModelDocumentsTableName).where({
                            project_uuid: projectUuid,
                            name,
                        });
                    if (content === null) {
                        await document().delete();
                    } else if (current) {
                        await document().update({
                            content,
                            document_version: version,
                        });
                    } else {
                        await trx(ProjectModelDocumentsTableName).insert({
                            project_uuid: projectUuid,
                            external_connection_uuid:
                                externalConnectionUuid ?? null,
                            name,
                            content,
                            document_version: version,
                        });
                    }
                    await trx(ProjectModelRevisionsTableName).insert({
                        project_model_change_set_uuid: changeSetUuid,
                        name,
                        document_version: version,
                        content_before: current?.content ?? null,
                        content_after: content,
                    });
                }),
            );

            if (source.kind === 'undo') {
                const reverted = await trx(ProjectModelChangeSetsTableName)
                    .update({ reverted_by_change_set_uuid: changeSetUuid })
                    .where('project_uuid', projectUuid)
                    .whereIn('project_model_change_set_uuid', source.reverts)
                    .whereNull('reverted_by_change_set_uuid');
                if (reverted !== source.reverts.length) {
                    throw new ModelDocumentsChangedError();
                }
            } else if (source.kind === 'draft') {
                const drafter = owner.userUuid;
                if (drafter === null) {
                    throw new Error('A draft change set needs its drafter');
                }
                const draftOwner = { ...owner, userUuid: drafter };
                const { changeUuids } = source.drafts;
                const present =
                    await ProjectModelDocumentModel.openDraftChanges(
                        trx,
                        draftOwner,
                    )
                        .whereIn('project_model_draft_change_uuid', changeUuids)
                        .select('project_model_draft_change_uuid');
                if (present.length !== changeUuids.length) {
                    throw new ModelDocumentsChangedError();
                }
                await ProjectModelDocumentModel.updateSelectedDraftChanges(
                    trx,
                    draftOwner,
                    source.drafts,
                    {
                        status: 'applied',
                        applied_change_set_uuid: changeSetUuid,
                        applied_pull_request_url: null,
                        discarded_by_user_uuid: null,
                        discarded_at: null,
                    },
                );
                await withSettled?.(trx);
            }

            // Deploy inside the lock so two writers never deploy out of order.
            return { changeSetUuid, deployed: await deploy(trx) };
        });
    }
}
