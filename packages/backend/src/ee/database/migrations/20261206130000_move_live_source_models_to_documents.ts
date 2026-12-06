import { Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: "Copies each live source's saved model YAML and its history into new model document rows; existing rows stay as they are",
} as const;

const CONNECTIONS = 'external_connections';
const CHANGES = 'live_source_model_changes';
const DOCUMENTS = 'project_model_documents';
const CHANGE_SETS = 'project_model_change_sets';
const REVISIONS = 'project_model_revisions';
/** Refresh never edits YAML, so its rows are not model history. */
const HISTORY_SOURCES = ['edit', 'as_code', 'reset'];
const LIVE_SOURCE_KINDS = ['edit', 'as_code', 'reset', 'backfill'] as const;

type LiveSourceKind = (typeof LIVE_SOURCE_KINDS)[number];

type SavedSource = {
    external_connection_uuid: string;
    project_uuid: string;
    source_name: string;
    models: unknown;
};

type SavedModels = Record<string, { yaml?: unknown }>;

type Revision = {
    name: string;
    version: number;
    before: string | null;
    after: string | null;
};

const savedYaml = (models: SavedModels): Map<string, string> =>
    new Map(
        Object.entries(models).flatMap(([model, saved]) =>
            typeof saved?.yaml === 'string' ? [[model, saved.yaml]] : [],
        ),
    );

const writeChangeSet = async (
    knex: Knex,
    {
        projectUuid,
        kind,
        userUuid,
        createdAt,
        revisions,
    }: {
        projectUuid: string;
        kind: LiveSourceKind;
        userUuid: string | null;
        createdAt: Date | null;
        revisions: Revision[];
    },
) => {
    const [{ project_model_change_set_uuid: changeSetUuid }] = await knex(
        CHANGE_SETS,
    )
        .insert({
            project_uuid: projectUuid,
            kind,
            prompt_uuid: null,
            created_by_user_uuid: userUuid,
            created_at: createdAt
                ? knex.raw('?::timestamptz', [createdAt])
                : knex.fn.now(),
        })
        .returning('project_model_change_set_uuid');
    await knex(REVISIONS).insert(
        revisions.map(({ name, version, before, after }) => ({
            project_model_change_set_uuid: changeSetUuid,
            name,
            document_version: version,
            content_before: before,
            content_after: after,
        })),
    );
};

/** Moves one source's saved models and their history; false when its documents would take a name the project already has. */
const moveSource = async (
    knex: Knex,
    {
        uuid,
        projectUuid,
        sourceName,
        models,
    }: {
        uuid: string;
        projectUuid: string;
        sourceName: string;
        models: Map<string, string>;
    },
): Promise<boolean> => {
    const toName = (model: string) => `${sourceName}_${model}`;
    const history = await knex(CHANGES)
        .select(
            'change_set_uuid',
            'model',
            'source',
            'content_before',
            'content_after',
            'created_by_user_uuid',
            'created_at',
        )
        .where('external_connection_uuid', uuid)
        .whereIn('source', HISTORY_SOURCES)
        .orderBy([
            { column: 'created_at', order: 'asc' },
            { column: 'live_source_model_change_uuid', order: 'asc' },
        ]);
    const names = [
        ...new Set([
            ...[...models.keys()].map(toName),
            ...history.map(({ model }) => toName(model)),
        ]),
    ];
    const taken = await knex(DOCUMENTS)
        .select('name')
        .where('project_uuid', projectUuid)
        .whereIn('name', names);
    if (taken.length > 0) {
        console.log(
            `Live source ${uuid} keeps its models in its settings: the project already has ${taken
                .map(({ name }) => name)
                .join(', ')}`,
        );
        return false;
    }

    const versions = new Map<string, number>();
    const contents = new Map<string, string | null>();
    const nextRevision = (
        model: string,
        before: string | null,
        after: string | null,
    ): Revision => {
        const name = toName(model);
        const version = (versions.get(name) ?? 0) + 1;
        versions.set(name, version);
        contents.set(name, after);
        return { name, version, before, after };
    };

    const changeSets = new Map<string, typeof history>();
    history.forEach((row) =>
        changeSets.set(row.change_set_uuid, [
            ...(changeSets.get(row.change_set_uuid) ?? []),
            row,
        ]),
    );
    // Sequential so versions follow the order changes landed
    for (const rows of changeSets.values()) {
        const [first] = rows;
        // eslint-disable-next-line no-await-in-loop
        await writeChangeSet(knex, {
            projectUuid,
            kind: first.source as LiveSourceKind,
            userUuid: first.created_by_user_uuid,
            createdAt: first.created_at,
            revisions: rows.map((row) =>
                nextRevision(row.model, row.content_before, row.content_after),
            ),
        });
    }

    // What is saved now wins over history that does not end on it
    const unrecorded = [...models].filter(
        ([model, yaml]) => contents.get(toName(model)) !== yaml,
    );
    if (unrecorded.length > 0) {
        await writeChangeSet(knex, {
            projectUuid,
            kind: 'backfill',
            userUuid: null,
            createdAt: null,
            revisions: unrecorded.map(([model, yaml]) =>
                nextRevision(model, contents.get(toName(model)) ?? null, yaml),
            ),
        });
    }

    if (models.size > 0) {
        await knex(DOCUMENTS).insert(
            [...models].map(([model, yaml]) => ({
                project_uuid: projectUuid,
                external_connection_uuid: uuid,
                name: toName(model),
                content: yaml,
                document_version: versions.get(toName(model)) ?? 1,
            })),
        );
    }
    return true;
};

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    const sources = (await knex(CONNECTIONS)
        .select(
            'external_connection_uuid',
            'project_uuid',
            knex.raw("api_source->>'sourceName' as source_name"),
            knex.raw("api_source->'models' as models"),
        )
        .whereRaw("jsonb_typeof(api_source->'models') = 'object'")
        .whereRaw("api_source->>'sourceName' IS NOT NULL")
        // A source that already has documents was moved by an earlier run
        .whereNotExists(
            knex(DOCUMENTS)
                .select(knex.raw('1'))
                .whereRaw(
                    `${DOCUMENTS}.external_connection_uuid = ${CONNECTIONS}.external_connection_uuid`,
                ),
        )) as unknown as SavedSource[];
    let moved = 0;
    for (const source of sources) {
        const models = savedYaml((source.models ?? {}) as SavedModels);
        const done =
            models.size > 0 &&
            // eslint-disable-next-line no-await-in-loop
            (await moveSource(knex, {
                uuid: source.external_connection_uuid,
                projectUuid: source.project_uuid,
                sourceName: source.source_name,
                models,
            }));
        if (done) moved += 1;
    }
    console.log(`Moved the saved models of ${moved} live sources`);
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    // Only live sources write these kinds, and the settings still hold every model
    await knex(CHANGE_SETS)
        .whereIn('kind', [...LIVE_SOURCE_KINDS])
        .delete();
    await knex(DOCUMENTS).whereNotNull('external_connection_uuid').delete();
}
