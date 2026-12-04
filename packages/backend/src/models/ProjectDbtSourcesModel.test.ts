import { DbtProjectType, NotFoundError } from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import {
    ProjectDbtSourcesTableName,
    type DbProjectDbtSource,
} from '../database/entities/projectDbtSources';
import { type EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { ProjectDbtSourcesModel } from './ProjectDbtSourcesModel';
import { respondWithMatchingRows } from './ProjectDbtSourcesModel.mock';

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

    describe("with a row for the project's own dbt source", () => {
        const primaryRow: DbProjectDbtSource & {
            warehouse_connection_uuid: string | null;
        } = {
            project_dbt_source_uuid: '55555555-5555-4555-8555-555555555555',
            project_uuid: upstreamProjectUuid,
            name: 'dbt_project',
            is_primary: true,
            precedence: 0,
            dbt_connection_type: DbtProjectType.GITHUB,
            dbt_connection: Buffer.from('primary-source-ciphertext'),
            warehouse_database: null,
            warehouse_schema: null,
            warehouse_connection_uuid: null,
            created_at: createdAt,
            updated_at: updatedAt,
        };
        const boundSources = sources.map((source) => ({
            ...source,
            warehouse_connection_uuid: null,
        }));

        beforeEach(() => {
            vi.mocked(encryptionUtil.decrypt).mockReturnValue(
                JSON.stringify({ type: DbtProjectType.NONE }),
            );
        });

        it('lists only the added sources', async () => {
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .response(respondWithMatchingRows([primaryRow, ...sources]));

            const listed = await model.getSources(upstreamProjectUuid);

            expect(listed.map((source) => source.name)).toEqual([
                'finance_models',
                'marketing_models',
            ]);
        });

        it('reports no added sources when only that row exists', async () => {
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .response(respondWithMatchingRows([primaryRow]));

            await expect(
                model.getSources(upstreamProjectUuid),
            ).resolves.toEqual([]);
            await expect(model.hasSources(upstreamProjectUuid)).resolves.toBe(
                false,
            );
            await expect(
                model.getSourcesWithBindings(upstreamProjectUuid),
            ).resolves.toEqual([]);
        });

        it('lists only the added sources with their bindings', async () => {
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .response(
                    respondWithMatchingRows([primaryRow, ...boundSources]),
                );

            const listed =
                await model.getSourcesWithBindings(upstreamProjectUuid);

            expect(listed.map((source) => source.name)).toEqual([
                'finance_models',
                'marketing_models',
            ]);
        });

        it('does not find that row as an added source', async () => {
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .response(respondWithMatchingRows([primaryRow]));

            await expect(
                model.getSource(primaryRow.project_dbt_source_uuid),
            ).rejects.toBeInstanceOf(NotFoundError);
        });

        it('does not copy that row into a preview', async () => {
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .response(respondWithMatchingRows([primaryRow, ...sources]));
            tracker.on.insert(ProjectDbtSourcesTableName).response([]);

            await model.copySources(upstreamProjectUuid, previewProjectUuid);

            expect(tracker.history.insert).toHaveLength(1);
            expect(tracker.history.insert[0].bindings).not.toContain(true);
            expect(tracker.history.insert[0].bindings).not.toContain(
                'dbt_project',
            );
        });

        it('copies nothing into a preview when only that row exists', async () => {
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .response(respondWithMatchingRows([primaryRow]));
            tracker.on.insert(ProjectDbtSourcesTableName).response([]);

            await model.copySources(upstreamProjectUuid, previewProjectUuid);
            await model.copySourcesWithConnectionMap(
                upstreamProjectUuid,
                previewProjectUuid,
                new Map(),
            );

            expect(tracker.history.insert).toHaveLength(0);
        });

        it('does not copy that row into a multi-connection preview', async () => {
            tracker.on
                .select(ProjectDbtSourcesTableName)
                .response(
                    respondWithMatchingRows([primaryRow, ...boundSources]),
                );
            tracker.on.insert(ProjectDbtSourcesTableName).response([]);

            await model.copySourcesWithConnectionMap(
                upstreamProjectUuid,
                previewProjectUuid,
                new Map(),
            );

            expect(tracker.history.insert).toHaveLength(1);
            expect(tracker.history.insert[0].bindings).not.toContain(true);
            expect(tracker.history.insert[0].bindings).not.toContain(
                'dbt_project',
            );
        });
    });
});
