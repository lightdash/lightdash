import {
    getDeferredExploreName,
    SupportedDbtAdapter,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { getTracker, MockClient } from 'knex-mock-client';
import { type EncryptionUtil } from '../../utils/EncryptionUtil/EncryptionUtil';
import { ProjectDbtSourcesModel } from '../ProjectDbtSourcesModel';
import { allocateStagedExploreNames } from './exploreNameAllocation';

const UPSTREAM = '11111111-1111-4111-8111-111111111111';
const PREVIEW = '22222222-2222-4222-8222-222222222222';
const UPSTREAM_EXTRA = '33333333-3333-4333-8333-333333333333';
const PREVIEW_EXTRA = '44444444-4444-4444-8444-444444444444';
const SAVE = '55555555-5555-4555-8555-555555555555';

type Row = Record<string, unknown>;

const createStore = () => {
    const tables: Record<string, Row[]> = {
        project_dbt_sources: [],
        explore_name_allocations: [],
        cached_explore_staging: [],
    };
    const db = knex({ client: MockClient, dialect: 'pg' });
    const tracker = getTracker();
    tracker.reset();
    tracker.on
        .any(/.*/)
        .response(
            (query: { sql: string; method: string; bindings: unknown[] }) => {
                const table = /(?:from|into|update)\s+"([a-z_]+)"/i.exec(
                    query.sql,
                )?.[1];
                if (query.method === 'first' && table === 'projects')
                    return {
                        dbt_source_uuid: null,
                        dbt_source_name: 'dbt_project',
                    };
                if (query.method === 'select' && table && tables[table])
                    return tables[table].filter(
                        (row) => row.project_uuid === query.bindings[0],
                    );
                return [];
            },
        );
    const inserted: Record<string, Row[]> = {};
    const database = new Proxy(db, {
        apply(target, thisArg, args) {
            const builder = Reflect.apply(target, thisArg, args);
            const table = args[0] as string;
            const insert = builder.insert.bind(builder);
            builder.insert = (rows: Row | Row[]) => {
                const list = Array.isArray(rows) ? rows : [rows];
                inserted[table] = [...(inserted[table] ?? []), ...list];
                if (table === 'project_dbt_sources')
                    tables[table].push(
                        ...list.map((row) => ({
                            ...row,
                            project_dbt_source_uuid:
                                row.project_uuid === PREVIEW
                                    ? PREVIEW_EXTRA
                                    : UPSTREAM_EXTRA,
                        })),
                    );
                if (table === 'explore_name_allocations')
                    tables[table].push(
                        ...list.map((row, index) => ({
                            explore_name_allocation_uuid: `copied-${index}`,
                            is_reserved: false,
                            ...row,
                        })),
                    );
                return insert(rows);
            };
            return builder;
        },
    });
    return { tables, inserted, database };
};

const owned = (
    name: string,
    sourceKey: string,
    sourceName: string,
    modelName: string,
): Row => ({
    explore_name_allocation_uuid: `upstream-${name}`,
    project_uuid: UPSTREAM,
    name,
    source_key: sourceKey,
    source_name: sourceName,
    package_name: 'jaffle',
    model_unique_id: `model.jaffle.${modelName}`,
    model_name: modelName,
    is_reserved: false,
});

const stagedExplore = (
    modelName: string,
    sourceUuid: string | null,
    sourceName: string,
): Explore => {
    const uniqueId = `model.jaffle.${modelName}`;
    const name = getDeferredExploreName({
        unique_id: uniqueId,
        lightdash_source_uuid: sourceUuid ?? undefined,
    });
    return {
        name,
        label: modelName,
        tags: [],
        baseTable: name,
        joinedTables: [],
        targetDatabase: SupportedDbtAdapter.POSTGRES,
        tables: {
            [name]: {
                name,
                label: modelName,
                database: 'db',
                schema: 'sch',
                sqlTable: `"db"."sch"."${modelName}"`,
                dimensions: {},
                metrics: {},
                lineageGraph: {},
                originalName: modelName,
                dbtPackageName: 'jaffle',
                dbtModelUniqueId: uniqueId,
                ...(sourceUuid
                    ? { dbtSourceUuid: sourceUuid, dbtSourceName: sourceName }
                    : {}),
            },
        },
        dbtModelIdentity: {
            sourceUuid,
            sourceName,
            packageName: 'jaffle',
            uniqueId,
            modelName,
        },
    } as Explore;
};

const compilePreview = async (
    store: ReturnType<typeof createStore>,
    explores: Explore[],
) => {
    store.tables.cached_explore_staging.push(
        ...explores.map((explore) => ({
            project_uuid: PREVIEW,
            save_uuid: SAVE,
            name: explore.name,
            table_names: Object.keys(explore.tables),
            explore,
        })),
    );
    const result = await allocateStagedExploreNames(
        store.database as never,
        PREVIEW,
        SAVE,
        {
            mode: 'refresh',
            models: [],
            refreshedSourceUuids: [
                PREVIEW,
                ...store.tables.project_dbt_sources
                    .filter((row) => row.project_uuid === PREVIEW)
                    .map((row) => String(row.project_dbt_source_uuid)),
            ],
            warnings: [],
        },
    );
    return new Map(
        result.explores.map((explore: Explore | ExploreError) => [
            `${explore.dbtModelIdentity?.sourceName}:${explore.dbtModelIdentity?.modelName}`,
            explore.name,
        ]),
    );
};

describe('explore names of a new preview', () => {
    const encryptionUtil = {
        encrypt: vi.fn(),
        decrypt: vi.fn(),
    } as unknown as EncryptionUtil;

    it('keeps the explore names of the project it copies', async () => {
        const store = createStore();
        store.tables.project_dbt_sources.push({
            project_dbt_source_uuid: UPSTREAM_EXTRA,
            project_uuid: UPSTREAM,
            name: 'd_extra',
            is_primary: false,
            precedence: 1,
            dbt_connection_type: null,
            dbt_connection: null,
            warehouse_database: null,
            warehouse_schema: null,
        });
        store.tables.explore_name_allocations.push(
            owned('customers', 'primary', 'dbt_project', 'customers'),
            owned('orders', 'primary', 'dbt_project', 'orders'),
            owned('d_extra__customers', UPSTREAM_EXTRA, 'd_extra', 'customers'),
        );

        await new ProjectDbtSourcesModel({
            database: store.database as unknown as Knex,
            encryptionUtil,
        }).copySources(UPSTREAM, PREVIEW);
        const names = await compilePreview(store, [
            stagedExplore('customers', null, 'dbt_project'),
            stagedExplore('orders', null, 'dbt_project'),
            stagedExplore('local_only', null, 'dbt_project'),
            stagedExplore('customers', PREVIEW_EXTRA, 'd_extra'),
        ]);

        expect(Object.fromEntries(names)).toEqual({
            'dbt_project:customers': 'customers',
            'dbt_project:orders': 'orders',
            'dbt_project:local_only': 'local_only',
            'd_extra:customers': 'd_extra__customers',
        });
    });

    it('changes nothing for a project with one source and no saved names', async () => {
        const store = createStore();

        await new ProjectDbtSourcesModel({
            database: store.database as unknown as Knex,
            encryptionUtil,
        }).copySources(UPSTREAM, PREVIEW);
        const names = await compilePreview(store, [
            stagedExplore('customers', null, 'dbt_project'),
        ]);

        expect(Object.fromEntries(names)).toEqual({
            'dbt_project:customers': 'customers',
        });
        expect(store.inserted.explore_name_allocations).toBeUndefined();
        expect(store.inserted.project_dbt_sources).toBeUndefined();
    });
});
