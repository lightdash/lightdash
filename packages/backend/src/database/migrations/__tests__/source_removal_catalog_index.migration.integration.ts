import {
    DbtProjectType,
    DefaultSupportedDbtVersion,
    ProjectType,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import Logger from '../../../logging/logger';
import { CatalogModel } from '../../../models/CatalogModel/CatalogModel';
import { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { validExplore } from '../../../services/ProjectService/ProjectService.mock';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../testing/migratedDatabase';
import { EncryptionUtil } from '../../../utils/EncryptionUtil/EncryptionUtil';

vi.mock('../../../config/lightdashConfig', async () => {
    const { lightdashConfigMock: config } =
        await import('../../../config/lightdashConfig.mock');
    return { lightdashConfig: config };
});

describe('source removal and catalog indexing on the real schema', () => {
    const indexInsertBarrier = 125007;
    let migrated: MigratedDatabase;
    let database: Knex;
    let projectModel: ProjectModel;
    let catalogModel: CatalogModel;
    let projectUuid: string;

    beforeAll(async () => {
        migrated = await createMigratedDatabase();
        database = migrated.database;
        projectModel = new ProjectModel({
            database,
            lightdashConfig: lightdashConfigMock,
            encryptionUtil: new EncryptionUtil({
                lightdashConfig: lightdashConfigMock,
            }),
        });
        catalogModel = new CatalogModel({
            database,
            lightdashConfig: lightdashConfigMock,
        });
        const [{ organization_id: organizationId }] = await database(
            'organizations',
        )
            .insert({ organization_name: 'Catalog removal test' })
            .returning('organization_id');
        const [project] = await database('projects')
            .insert({
                name: 'Catalog removal test',
                organization_id: organizationId,
                project_type: ProjectType.DEFAULT,
                dbt_connection: null,
                dbt_connection_type: DbtProjectType.NONE,
                copied_from_project_uuid: null,
                dbt_version: DefaultSupportedDbtVersion,
                organization_warehouse_credentials_uuid: null,
                created_by_user_uuid: null,
            })
            .returning('project_uuid');
        projectUuid = project.project_uuid;
        await database.raw(
            `CREATE FUNCTION wait_before_index_insert() RETURNS trigger
             LANGUAGE plpgsql AS $$
             BEGIN
                 PERFORM pg_advisory_xact_lock(${indexInsertBarrier}, 0);
                 RETURN NULL;
             END;
             $$;
             CREATE TRIGGER wait_before_index_insert
             BEFORE INSERT ON catalog_search
             FOR EACH STATEMENT EXECUTE FUNCTION wait_before_index_insert();`,
        );
    });

    afterAll(async () => migrated?.destroy());
    afterEach(() => vi.restoreAllMocks());

    const addSource = async (name: string, precedence: number) => {
        const [{ project_dbt_source_uuid: sourceUuid }] = await database(
            'project_dbt_sources',
        )
            .insert({
                project_uuid: projectUuid,
                name,
                is_primary: false,
                precedence,
                dbt_connection_type: null,
                dbt_connection: null,
                warehouse_database: null,
                warehouse_schema: null,
            })
            .returning('project_dbt_source_uuid');
        const [{ cached_explore_uuid: exploreUuid }] = await database(
            'cached_explore',
        )
            .insert({
                project_uuid: projectUuid,
                name,
                table_names: Object.keys(validExplore.tables),
                explore: {
                    ...validExplore,
                    name,
                    dbtSourceUuid: sourceUuid,
                },
            })
            .returning('cached_explore_uuid');
        return { sourceUuid, exploreUuid };
    };

    const removeSource = (sourceUuid: string) =>
        projectModel.runInDbtSourceWriteLock(projectUuid, (trx) =>
            projectModel.removeDbtSourceAndItsExplores(
                projectUuid,
                sourceUuid,
                'additional',
                trx,
            ),
        );

    const index = async () =>
        catalogModel.indexCatalog(
            projectUuid,
            await projectModel.findExploresFromCache(projectUuid, 'uuid'),
            [],
            undefined,
        );

    const waitForBlockedStatement = async (statement: RegExp) => {
        await vi.waitFor(
            async () => {
                const waiting = await database('pg_stat_activity')
                    .whereRaw('datname = current_database()')
                    .where('wait_event_type', 'Lock')
                    .pluck<string[]>('query');
                expect(waiting.some((query) => statement.test(query))).toBe(
                    true,
                );
            },
            { timeout: 5000 },
        );
    };

    test('removes a source while its catalog is indexed in either transaction order', async () => {
        const errors = vi.spyOn(Logger, 'error').mockReturnValue(Logger);
        const kept = await addSource('kept', 0);

        const expectCleanState = async () => {
            await expect(
                database('project_dbt_sources')
                    .where('project_uuid', projectUuid)
                    .pluck('project_dbt_source_uuid'),
            ).resolves.toEqual([kept.sourceUuid]);
            await expect(
                database('cached_explore')
                    .where('project_uuid', projectUuid)
                    .pluck('cached_explore_uuid'),
            ).resolves.toEqual([kept.exploreUuid]);
            await expect(
                database('catalog_search')
                    .where('project_uuid', projectUuid)
                    .distinct('cached_explore_uuid'),
            ).resolves.toEqual([{ cached_explore_uuid: kept.exploreUuid }]);
            expect(errors).not.toHaveBeenCalled();
        };

        await [1, 2, 3].reduce(async (previous) => {
            await previous;
            const { sourceUuid } = await addSource('removed', 1);
            expect((await index()).catalogInserts.length).toBeGreaterThan(0);

            const barrier = await database.transaction();
            const pending: Promise<unknown>[] = [];
            try {
                await barrier.raw('SELECT pg_advisory_xact_lock(?, 0)', [
                    indexInsertBarrier,
                ]);
                const indexing = index();
                pending.push(indexing);
                await waitForBlockedStatement(/^insert into "catalog_search"/);
                pending.push(removeSource(sourceUuid));
                await waitForBlockedStatement(
                    /^SELECT pg_advisory_xact_lock\(|^delete from "cached_explore"/,
                );
            } finally {
                await barrier.rollback();
                await Promise.all(pending);
            }
            await expectCleanState();

            const stale = await addSource('stale', 1);
            expect((await index()).catalogInserts.length).toBeGreaterThan(0);
            const snapshot = await projectModel.findExploresFromCache(
                projectUuid,
                'uuid',
            );
            const release = Promise.withResolvers<void>();
            const removed = Promise.withResolvers<void>();
            const removal = projectModel.runInDbtSourceWriteLock(
                projectUuid,
                async (trx) => {
                    await projectModel.removeDbtSourceAndItsExplores(
                        projectUuid,
                        stale.sourceUuid,
                        'additional',
                        trx,
                    );
                    removed.resolve();
                    await release.promise;
                },
            );
            await Promise.race([removal, removed.promise]);
            const indexing = catalogModel.indexCatalog(
                projectUuid,
                snapshot,
                [],
                undefined,
            );
            try {
                await waitForBlockedStatement(
                    /^SELECT pg_advisory_xact_lock_shared\(|^delete from "catalog_search"/,
                );
            } finally {
                release.resolve();
                await Promise.all([removal, indexing]);
            }
            await expectCleanState();
        }, Promise.resolve());
    });
});
