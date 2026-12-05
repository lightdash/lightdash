import {
    DbtProjectType,
    getLightdashYamlProjectNameSuffix,
    ParameterError,
} from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import { ExploreNameAllocationsTableName } from '../database/entities/exploreNameAllocations';
import {
    ProjectDbtSourcesTableName,
    type DbProjectDbtSource,
} from '../database/entities/projectDbtSources';
import { ProjectTableName } from '../database/entities/projects';
import { type EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { ProjectDbtSourcesModel } from './ProjectDbtSourcesModel';

describe('ProjectDbtSourcesModel', () => {
    const upstreamProjectUuid = '11111111-1111-4111-8111-111111111111';
    const previewProjectUuid = '22222222-2222-4222-8222-222222222222';
    const githubCiphertext = Buffer.from('github-source-ciphertext');
    const gitlabCiphertext = Buffer.from('gitlab-source-ciphertext');
    const createdAt = new Date('2026-08-01T10:00:00.000Z');
    const updatedAt = new Date('2026-08-02T11:00:00.000Z');
    const sources: DbProjectDbtSource[] = [
        {
            project_dbt_source_uuid: '33333333-3333-4333-8333-333333333333',
            project_uuid: upstreamProjectUuid,
            name: 'finance_models',
            is_primary: false,
            precedence: 2,
            dbt_connection_type: DbtProjectType.GITHUB,
            dbt_connection: githubCiphertext,
            warehouse_database: 'finance_database',
            warehouse_schema: null,
            created_at: createdAt,
            updated_at: updatedAt,
        },
        {
            project_dbt_source_uuid: '44444444-4444-4444-8444-444444444444',
            project_uuid: upstreamProjectUuid,
            name: 'marketing_models',
            is_primary: false,
            precedence: 5,
            dbt_connection_type: DbtProjectType.GITLAB,
            dbt_connection: gitlabCiphertext,
            warehouse_database: null,
            warehouse_schema: 'marketing_schema',
            created_at: createdAt,
            updated_at: updatedAt,
        },
    ];
    const database = knex({ client: MockClient, dialect: 'pg' });
    const encryptionUtil = {
        encrypt: vi.fn(),
        decrypt: vi.fn(),
    } as unknown as EncryptionUtil;
    const model = new ProjectDbtSourcesModel({
        database: database as unknown as Knex,
        encryptionUtil,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
        vi.clearAllMocks();
    });

    it('copies raw source configuration with new identities', async () => {
        tracker.on.select(ProjectDbtSourcesTableName).responseOnce(sources);
        tracker.on.insert(ProjectDbtSourcesTableName).responseOnce([]);

        await model.copySources(upstreamProjectUuid, previewProjectUuid);

        expect(tracker.history.select[0].bindings).toEqual([
            upstreamProjectUuid,
            false,
        ]);
        expect(tracker.history.insert[0].bindings).toEqual([
            githubCiphertext,
            DbtProjectType.GITHUB,
            false,
            'finance_models',
            2,
            previewProjectUuid,
            'finance_database',
            null,
            gitlabCiphertext,
            DbtProjectType.GITLAB,
            false,
            'marketing_models',
            5,
            previewProjectUuid,
            null,
            'marketing_schema',
        ]);
        expect(tracker.history.insert[0].sql).not.toMatch(
            /project_dbt_source_uuid|created_at|updated_at/,
        );
        expect(encryptionUtil.decrypt).not.toHaveBeenCalled();
        expect(encryptionUtil.encrypt).not.toHaveBeenCalled();
    });

    it('copies saved preview explore names with their new source IDs and keeps reservations', async () => {
        const previewFinanceUuid = '55555555-5555-4555-8555-555555555555';
        const previewMarketingUuid = '66666666-6666-4666-8666-666666666666';
        const financeAllocation = {
            name: 'finance_models__orders',
            source_key: sources[0].project_dbt_source_uuid,
            source_name: 'finance_models',
            package_name: 'finance',
            model_unique_id: 'model.finance.orders',
            model_name: 'orders',
            is_reserved: false,
        };
        const reservation = {
            name: 'orders',
            source_key: '__reserved__',
            source_name: null,
            package_name: '__reserved__',
            model_unique_id: '__reserved__',
            model_name: 'orders',
            is_reserved: true,
        };
        const primaryAllocation = {
            ...financeAllocation,
            name: 'invoices',
            source_key: 'primary',
            source_name: 'core',
            package_name: 'core',
            model_unique_id: 'model.core.invoices',
            model_name: 'invoices',
        };
        const yamlPackage = (sourceUuid: string) =>
            `lightdash_yaml_sales${getLightdashYamlProjectNameSuffix(sourceUuid)}`;
        const yamlAllocation = {
            ...financeAllocation,
            name: 'marketing_models__revenue',
            source_key: sources[1].project_dbt_source_uuid,
            source_name: 'marketing_models',
            package_name: yamlPackage(sources[1].project_dbt_source_uuid),
            model_unique_id: `model.${yamlPackage(sources[1].project_dbt_source_uuid)}.revenue`,
            model_name: 'revenue',
        };
        tracker.on.select(ProjectDbtSourcesTableName).responseOnce(sources);
        tracker.on.insert(ProjectDbtSourcesTableName).responseOnce([
            {
                name: 'finance_models',
                project_dbt_source_uuid: previewFinanceUuid,
            },
            {
                name: 'marketing_models',
                project_dbt_source_uuid: previewMarketingUuid,
            },
        ]);
        tracker.on.select(ExploreNameAllocationsTableName).responseOnce([
            financeAllocation,
            reservation,
            primaryAllocation,
            yamlAllocation,
            {
                ...financeAllocation,
                name: 'stale',
                source_key: 'removed-source',
            },
        ]);
        tracker.on.insert(ExploreNameAllocationsTableName).responseOnce([]);

        await model.copySources(upstreamProjectUuid, previewProjectUuid, {
            copyExploreNames: true,
        });

        const [copiedNames] = tracker.history.insert.filter(({ sql }) =>
            sql.includes(ExploreNameAllocationsTableName),
        );
        expect(copiedNames?.bindings).toEqual([
            false,
            'orders',
            'model.finance.orders',
            'finance_models__orders',
            'finance',
            previewProjectUuid,
            previewFinanceUuid,
            'finance_models',
            true,
            'orders',
            '__reserved__',
            'orders',
            '__reserved__',
            previewProjectUuid,
            '__reserved__',
            null,
            false,
            'invoices',
            'model.core.invoices',
            'invoices',
            'core',
            previewProjectUuid,
            'primary',
            'core',
            false,
            'revenue',
            `model.${yamlPackage(previewMarketingUuid)}.revenue`,
            'marketing_models__revenue',
            yamlPackage(previewMarketingUuid),
            previewProjectUuid,
            previewMarketingUuid,
            'marketing_models',
        ]);
        expect(tracker.history.transactions).toHaveLength(1);
        expect(tracker.history.transactions[0]).toMatchObject({
            state: 'committed',
            queries: expect.arrayContaining([
                expect.objectContaining({
                    sql: expect.stringContaining(
                        `insert into "${ProjectDbtSourcesTableName}"`,
                    ),
                }),
                expect.objectContaining({ sql: copiedNames.sql }),
            ]),
        });
    });

    describe('readers of additional sources', () => {
        const primaryRow: DbProjectDbtSource & {
            warehouse_connection_uuid: string | null;
        } = {
            project_dbt_source_uuid: '77777777-7777-4777-8777-777777777777',
            project_uuid: upstreamProjectUuid,
            name: 'dbt_project',
            is_primary: true,
            precedence: 0,
            dbt_connection_type: DbtProjectType.GITHUB,
            dbt_connection: githubCiphertext,
            warehouse_database: null,
            warehouse_schema: null,
            created_at: createdAt,
            updated_at: updatedAt,
            warehouse_connection_uuid: null,
        };

        it.each([
            {
                reader: 'getSources',
                read: () => model.getSources(upstreamProjectUuid),
            },
            {
                reader: 'hasSources',
                read: () => model.hasSources(upstreamProjectUuid),
            },
            {
                reader: 'getSourcesWithBindings',
                read: () => model.getSourcesWithBindings(upstreamProjectUuid),
            },
            {
                reader: 'getSource',
                read: () =>
                    model
                        .getSource(primaryRow.project_dbt_source_uuid)
                        .catch(() => undefined),
            },
            {
                reader: 'copySourcesWithConnectionMap',
                read: () =>
                    model.copySourcesWithConnectionMap(
                        upstreamProjectUuid,
                        previewProjectUuid,
                        new Map(),
                    ),
            },
        ])('$reader leaves out the primary row', async ({ read }) => {
            tracker.on.select(ProjectDbtSourcesTableName).responseOnce([]);

            await read();

            expect(tracker.history.select).toHaveLength(1);
            expect(tracker.history.select[0].sql).toContain('"is_primary" = ');
            expect(tracker.history.select[0].bindings).toContain(false);
        });

        it('hasSources keeps its query, and hasServerCompiledSources leaves out the sources that the Lightdash CLI deploys', async () => {
            tracker.on.select(ProjectDbtSourcesTableName).responseOnce([]);
            tracker.on.select(ProjectDbtSourcesTableName).responseOnce([]);

            await model.hasSources(upstreamProjectUuid);
            await model.hasServerCompiledSources(upstreamProjectUuid);

            expect(tracker.history.select.map(({ sql }) => sql)).toEqual([
                'select * from "project_dbt_sources" where "project_uuid" = $1 and "is_primary" = $2 limit $3',
                'select * from "project_dbt_sources" where "project_uuid" = $1 and "is_primary" = $2 and "dbt_connection_type" IS DISTINCT FROM $3 limit $4',
            ]);
            expect(tracker.history.select[1].bindings).toEqual([
                upstreamProjectUuid,
                false,
                DbtProjectType.NONE,
                1,
            ]);
        });

        it('updateSource cannot change the primary row', async () => {
            tracker.on.update(ProjectDbtSourcesTableName).responseOnce([]);

            await expect(
                model.updateSource(primaryRow.project_dbt_source_uuid, {
                    name: 'renamed',
                }),
            ).rejects.toThrow('Cannot find dbt source');
            expect(tracker.history.update[0].sql).toContain('"is_primary" = ');
            expect(tracker.history.update[0].bindings).toContain(false);
        });

        it('deleteSource refuses the primary row', async () => {
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .responseOnce([{ is_primary: true }]);

            await expect(
                model.deleteSource(primaryRow.project_dbt_source_uuid),
            ).rejects.toThrow(
                'Cannot delete the primary dbt source of a project',
            );
            expect(tracker.history.delete).toHaveLength(0);
        });

        it('getAllSourcesWithBindings returns the primary row first among equal precedence', async () => {
            (
                encryptionUtil.decrypt as ReturnType<typeof vi.fn>
            ).mockReturnValue(JSON.stringify({ type: DbtProjectType.NONE }));
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .responseOnce([
                    primaryRow,
                    { ...sources[0], warehouse_connection_uuid: 'bound' },
                ]);

            const all =
                await model.getAllSourcesWithBindings(upstreamProjectUuid);

            expect(tracker.history.select[0].sql).not.toContain(
                'is_primary" =',
            );
            expect(tracker.history.select[0].sql).toContain(
                'order by "precedence" asc, "is_primary" desc, "name" asc',
            );
            expect(
                all.map((source) => [
                    source.name,
                    source.isPrimary,
                    source.warehouseConnectionUuid,
                ]),
            ).toEqual([
                ['dbt_project', true, null],
                ['finance_models', false, 'bound'],
            ]);
        });
    });

    describe('upsertPrimarySource', () => {
        it('copies the primary row from the project row in one statement', async () => {
            tracker.on.delete(ProjectDbtSourcesTableName).responseOnce(0);
            tracker.on.any(/insert into project_dbt_sources/i).responseOnce([]);

            await model.syncPrimarySource(upstreamProjectUuid);

            const query = tracker.history.all.find(({ sql }) =>
                /insert into project_dbt_sources/i.test(sql),
            )!;
            expect(tracker.history.all).toHaveLength(2);
            expect(query.bindings).toEqual([
                upstreamProjectUuid,
                DbtProjectType.NONE,
            ]);
            const sql = query.sql.replace(/\s+/g, ' ');
            expect(sql).toContain(
                'WITH project AS ( SELECT project_uuid, COALESCE(dbt_source_uuid, project_uuid) AS source_uuid, dbt_source_name, dbt_connection_type, dbt_connection FROM projects WHERE project_uuid = $1 AND dbt_connection IS NOT NULL AND dbt_connection_type IS DISTINCT FROM $2 )',
            );
            expect(sql).toContain(
                'ON CONFLICT (project_dbt_source_uuid) DO UPDATE SET name = EXCLUDED.name, dbt_connection_type = EXCLUDED.dbt_connection_type, dbt_connection = EXCLUDED.dbt_connection, updated_at = NOW() WHERE',
            );
            expect(sql.split('DO UPDATE SET')[1]).not.toContain(
                'warehouse_connection_uuid',
            );
            expect(encryptionUtil.decrypt).not.toHaveBeenCalled();
            expect(encryptionUtil.encrypt).not.toHaveBeenCalled();
        });

        it('gives the first source a free name and renames the project row to match when another source has its name', async () => {
            tracker.on.delete(ProjectDbtSourcesTableName).responseOnce(0);
            tracker.on.any(/insert into project_dbt_sources/i).responseOnce([]);

            await model.syncPrimarySource(upstreamProjectUuid);

            const sql = tracker.history.all
                .find(({ sql: text }) =>
                    /insert into project_dbt_sources/i.test(text),
                )!
                .sql.replace(/\s+/g, ' ');
            expect(sql).toContain(
                'WHERE NOT EXISTS ( SELECT 1 FROM project_dbt_sources AS taken WHERE taken.project_uuid = project.project_uuid AND NOT taken.is_primary AND taken.name = candidates.name ) ORDER BY candidates.attempt LIMIT 1',
            );
            expect(sql).toContain(
                "SELECT RTRIM(LEFT(project.dbt_source_name, 64 - LENGTH(attempt::text) - 1), '_') || '_' || attempt, attempt FROM generate_series(2, 1000) AS attempt",
            );
            expect(sql).toContain(
                'renamed AS ( UPDATE projects SET dbt_source_name = free_name.name FROM project, free_name WHERE projects.project_uuid = project.project_uuid AND projects.dbt_source_name IS DISTINCT FROM free_name.name )',
            );
            expect(sql).toContain(
                'SELECT project.source_uuid, project.project_uuid, free_name.name, TRUE, 0,',
            );
        });

        it('runs inside the given transaction', async () => {
            const transaction = { raw: vi.fn(async () => undefined) };

            await ProjectDbtSourcesModel.upsertPrimarySource(
                transaction as unknown as Knex,
                upstreamProjectUuid,
            );

            expect(transaction.raw).toHaveBeenCalledWith(
                expect.stringContaining('INSERT INTO project_dbt_sources'),
                [upstreamProjectUuid, DbtProjectType.NONE],
            );
        });

        it('writes no primary row for a project with no dbt connection of its own', async () => {
            tracker.on.delete(ProjectDbtSourcesTableName).responseOnce(1);
            tracker.on.any(/insert into project_dbt_sources/i).responseOnce([]);

            await model.syncPrimarySource(upstreamProjectUuid);

            const insert = tracker.history.all.find(({ sql }) =>
                /insert into project_dbt_sources/i.test(sql),
            )!;
            expect(insert.sql.replace(/\s+/g, ' ')).toContain(
                'AND dbt_connection_type IS DISTINCT FROM $2',
            );
            expect(insert.bindings[1]).toBe(DbtProjectType.NONE);
        });

        it('deletes a stale primary row of a project with no dbt connection of its own before the copy', async () => {
            tracker.on.delete(ProjectDbtSourcesTableName).responseOnce(1);
            tracker.on.any(/insert into project_dbt_sources/i).responseOnce([]);

            await model.syncPrimarySource(upstreamProjectUuid);

            const [stale, copy] = tracker.history.all;
            expect(stale.method).toBe('delete');
            expect(stale.sql).toBe(
                'delete from "project_dbt_sources" where "project_uuid" = $1 and "is_primary" = $2 and exists (select 1 from "projects" where "project_uuid" = $3 and "dbt_connection_type" = $4)',
            );
            expect(stale.bindings).toEqual([
                upstreamProjectUuid,
                true,
                upstreamProjectUuid,
                DbtProjectType.NONE,
            ]);
            expect(copy.sql).toMatch(/insert into project_dbt_sources/i);
        });
    });

    describe('copyPrimarySourceBindingWithConnectionMap', () => {
        const upstreamConnectionUuid = '55555555-5555-4555-8555-555555555555';
        const previewConnectionUuid = '66666666-6666-4666-8666-666666666666';

        it('binds the preview primary row to the mapped connection', async () => {
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .responseOnce([
                    { warehouse_connection_uuid: upstreamConnectionUuid },
                ]);
            tracker.on.any(/insert into project_dbt_sources/i).responseOnce([]);
            tracker.on.update(ProjectDbtSourcesTableName).responseOnce(1);

            await model.copyPrimarySourceBindingWithConnectionMap(
                upstreamProjectUuid,
                previewProjectUuid,
                new Map([[upstreamConnectionUuid, previewConnectionUuid]]),
            );

            expect(tracker.history.select[0].bindings).toEqual([
                upstreamProjectUuid,
                true,
                1,
            ]);
            const upsert = tracker.history.all.find(({ sql }) =>
                /insert into project_dbt_sources/i.test(sql),
            );
            expect(upsert?.bindings).toEqual([
                previewProjectUuid,
                DbtProjectType.NONE,
            ]);
            expect(tracker.history.update).toHaveLength(1);
            expect(tracker.history.update[0].sql).toContain(
                '"warehouse_connection_uuid" = ',
            );
            expect(tracker.history.update[0].bindings).toEqual([
                previewConnectionUuid,
                expect.any(Date),
                previewProjectUuid,
                true,
            ]);
        });

        it('refuses when the preview has no primary row to bind', async () => {
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .responseOnce([
                    { warehouse_connection_uuid: upstreamConnectionUuid },
                ]);
            tracker.on.any(/insert into project_dbt_sources/i).responseOnce([]);
            tracker.on.update(ProjectDbtSourcesTableName).responseOnce(0);

            await expect(
                model.copyPrimarySourceBindingWithConnectionMap(
                    upstreamProjectUuid,
                    previewProjectUuid,
                    new Map([[upstreamConnectionUuid, previewConnectionUuid]]),
                ),
            ).rejects.toThrow(
                new ParameterError(
                    "A preview with no dbt connection of its own cannot keep the binding of the upstream project's first source to another warehouse connection. Bind the first source to the original connection in the upstream project settings, then create the preview again.",
                ),
            );
        });

        it.each([
            {
                case: 'the upstream primary row is unbound',
                rows: [{ warehouse_connection_uuid: null }],
                map: new Map<string, string>(),
            },
            {
                case: 'the upstream has no primary row',
                rows: [],
                map: new Map([[upstreamConnectionUuid, previewConnectionUuid]]),
            },
            {
                case: 'the map has no connection for the upstream binding',
                rows: [{ warehouse_connection_uuid: upstreamConnectionUuid }],
                map: new Map<string, string>(),
            },
        ])(
            'writes nothing for the preview when $case',
            async ({ rows, map }) => {
                tracker.on
                    .select(ProjectDbtSourcesTableName)
                    .responseOnce(rows);

                await model.copyPrimarySourceBindingWithConnectionMap(
                    upstreamProjectUuid,
                    previewProjectUuid,
                    map,
                );

                expect(tracker.history.all).toHaveLength(1);
            },
        );
    });
});
