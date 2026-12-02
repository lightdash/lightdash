import { DbtProjectType } from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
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

    describe('copyPrimarySourceBindingWithConnectionMap', () => {
        const upstreamConnectionUuid = '55555555-5555-4555-8555-555555555555';
        const previewConnectionUuid = '66666666-6666-4666-8666-666666666666';

        it('binds the preview primary source to the mapped connection', async () => {
            tracker.on.select(ProjectTableName).responseOnce([
                {
                    dbt_source_warehouse_connection_uuid:
                        upstreamConnectionUuid,
                },
            ]);
            tracker.on.update(ProjectTableName).responseOnce(1);

            await model.copyPrimarySourceBindingWithConnectionMap(
                upstreamProjectUuid,
                previewProjectUuid,
                new Map([[upstreamConnectionUuid, previewConnectionUuid]]),
            );

            expect(tracker.history.select[0].bindings).toEqual([
                upstreamProjectUuid,
                1,
            ]);
            expect(tracker.history.update).toHaveLength(1);
            expect(tracker.history.update[0].sql).toContain(
                'dbt_source_warehouse_connection_uuid',
            );
            expect(tracker.history.update[0].bindings).toEqual([
                previewConnectionUuid,
                previewProjectUuid,
            ]);
        });

        it.each([
            {
                case: 'the upstream primary source is unbound',
                binding: null,
            },
            {
                case: 'the map has no connection for the upstream binding',
                binding: upstreamConnectionUuid,
            },
        ])(
            'leaves the preview primary source unbound when $case',
            async ({ binding }) => {
                tracker.on
                    .select(ProjectTableName)
                    .responseOnce([
                        { dbt_source_warehouse_connection_uuid: binding },
                    ]);

                await model.copyPrimarySourceBindingWithConnectionMap(
                    upstreamProjectUuid,
                    previewProjectUuid,
                    new Map(),
                );

                expect(tracker.history.update).toHaveLength(0);
            },
        );
    });
});
