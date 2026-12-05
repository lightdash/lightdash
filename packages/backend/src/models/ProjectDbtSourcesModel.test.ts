import { DbtProjectType } from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import {
    ExploreNameAllocationsTableName,
    type DbExploreNameAllocation,
} from '../database/entities/exploreNameAllocations';
import {
    ProjectDbtSourcesTableName,
    type DbProjectDbtSource,
} from '../database/entities/projectDbtSources';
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
        tracker.on.select(ExploreNameAllocationsTableName).responseOnce([]);

        await model.copySources(upstreamProjectUuid, previewProjectUuid);

        expect(tracker.history.select[0].bindings).toEqual([
            upstreamProjectUuid,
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
        expect(tracker.history.insert).toHaveLength(1);
    });

    describe('saved explore names', () => {
        const financeCopyUuid = '55555555-5555-4555-8555-555555555555';
        const marketingCopyUuid = '66666666-6666-4666-8666-666666666666';
        const allocation = (
            name: string,
            sourceKey: string,
            sourceName: string | null,
            modelName: string,
        ): Omit<DbExploreNameAllocation, 'explore_name_allocation_uuid'> => ({
            project_uuid: upstreamProjectUuid,
            name,
            source_key: sourceKey,
            source_name: sourceName,
            package_name: 'jaffle',
            model_unique_id: `model.jaffle.${modelName}`,
            model_name: modelName,
            is_reserved: false,
        });
        const reservation = (
            name: string,
        ): Omit<DbExploreNameAllocation, 'explore_name_allocation_uuid'> => ({
            project_uuid: upstreamProjectUuid,
            name,
            source_key: '__reserved__',
            source_name: null,
            package_name: '__reserved__',
            model_unique_id: '__reserved__',
            model_name: name,
            is_reserved: true,
        });
        const upstreamAllocations = [
            allocation('customers', 'primary', 'dbt_project', 'customers'),
            allocation(
                'finance_models__customers',
                sources[0].project_dbt_source_uuid,
                'finance_models',
                'customers',
            ),
            allocation(
                'orders',
                sources[1].project_dbt_source_uuid,
                'marketing_models',
                'orders',
            ),
            allocation(
                'removed__events',
                '77777777-7777-4777-8777-777777777777',
                'removed',
                'events',
            ),
            reservation('payments'),
        ];
        const copiedSources = [
            {
                project_dbt_source_uuid: financeCopyUuid,
                name: 'finance_models',
            },
            {
                project_dbt_source_uuid: marketingCopyUuid,
                name: 'marketing_models',
            },
        ];
        const insertedAllocations = () =>
            tracker.history.insert.find(({ sql }) =>
                sql.includes(ExploreNameAllocationsTableName),
            )?.bindings;
        const toBindings = (
            rows: Omit<
                DbExploreNameAllocation,
                'explore_name_allocation_uuid'
            >[],
        ) =>
            rows.flatMap((row) => [
                row.is_reserved,
                row.model_name,
                row.model_unique_id,
                row.name,
                row.package_name,
                row.project_uuid,
                row.source_key,
                row.source_name,
            ]);
        const previewAllocations = [
            {
                ...upstreamAllocations[0],
                project_uuid: previewProjectUuid,
            },
            {
                ...upstreamAllocations[1],
                project_uuid: previewProjectUuid,
                source_key: financeCopyUuid,
            },
            {
                ...upstreamAllocations[2],
                project_uuid: previewProjectUuid,
                source_key: marketingCopyUuid,
            },
            {
                ...upstreamAllocations[4],
                project_uuid: previewProjectUuid,
            },
        ];

        it.each([
            [
                'copySources',
                () =>
                    model.copySources(upstreamProjectUuid, previewProjectUuid),
            ],
            [
                'copySourcesWithConnectionMap',
                () =>
                    model.copySourcesWithConnectionMap(
                        upstreamProjectUuid,
                        previewProjectUuid,
                        new Map(),
                    ),
            ],
        ])(
            '%s gives the copy the saved explore names of each source and the reserved names',
            async (_method, copy) => {
                tracker.on
                    .select(
                        ({ sql, bindings }) =>
                            sql.includes(ProjectDbtSourcesTableName) &&
                            bindings.includes(upstreamProjectUuid),
                    )
                    .responseOnce(
                        sources.map((source) => ({
                            ...source,
                            warehouse_connection_uuid: null,
                        })),
                    );
                tracker.on.insert(ProjectDbtSourcesTableName).responseOnce([]);
                tracker.on
                    .select(ExploreNameAllocationsTableName)
                    .responseOnce(upstreamAllocations);
                tracker.on
                    .select(
                        ({ sql, bindings }) =>
                            sql.includes(ProjectDbtSourcesTableName) &&
                            bindings.includes(previewProjectUuid),
                    )
                    .responseOnce(copiedSources);
                tracker.on
                    .insert(ExploreNameAllocationsTableName)
                    .responseOnce([]);

                await copy();

                expect(
                    tracker.history.select.find(({ sql }) =>
                        sql.includes(ExploreNameAllocationsTableName),
                    )?.bindings,
                ).toEqual([upstreamProjectUuid]);
                expect(insertedAllocations()).toEqual(
                    toBindings(previewAllocations),
                );
            },
        );

        it('writes no explore names when the project has saved none', async () => {
            tracker.on.select(ProjectDbtSourcesTableName).responseOnce(sources);
            tracker.on.insert(ProjectDbtSourcesTableName).responseOnce([]);
            tracker.on.select(ExploreNameAllocationsTableName).responseOnce([]);

            await model.copySources(upstreamProjectUuid, previewProjectUuid);

            expect(insertedAllocations()).toBeUndefined();
            expect(tracker.history.select).toHaveLength(2);
        });

        it('reads no explore names when the project has no added source', async () => {
            tracker.on.select(ProjectDbtSourcesTableName).responseOnce([]);

            await model.copySources(upstreamProjectUuid, previewProjectUuid);

            expect(tracker.history.all).toHaveLength(1);
        });
    });
});
