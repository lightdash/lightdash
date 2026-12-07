import {
    DbtProjectType,
    DefaultSupportedDbtVersion,
    ProjectType,
    type Explore,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { ProjectDbtSourcesModel } from '../../../models/ProjectDbtSourcesModel';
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

let migrated: MigratedDatabase;
let database: Knex;
let sourcesModel: ProjectDbtSourcesModel;
let upstreamProjectUuid: string;
let upstreamPrimarySourceUuid: string;
let cliSourceUuid: string;
let pulledSourceUuid: string;
let organizationId: number;

const seedProject = async (name: string, upstreamUuid: string | null) => {
    const [{ project_uuid: projectUuid }] = await database('projects')
        .insert({
            name,
            organization_id: organizationId,
            project_type: upstreamUuid
                ? ProjectType.PREVIEW
                : ProjectType.DEFAULT,
            copied_from_project_uuid: upstreamUuid,
            dbt_connection_type: DbtProjectType.NONE,
            dbt_connection: null,
            dbt_version: DefaultSupportedDbtVersion,
            organization_warehouse_credentials_uuid: null,
            created_by_user_uuid: null,
        })
        .returning('project_uuid');
    return projectUuid;
};

const seedExplore = (projectUuid: string, name: string, sourceUuid: string) =>
    database('cached_explore').insert({
        project_uuid: projectUuid,
        name,
        table_names: ['a', 'b', 'c'],
        explore: {
            ...validExplore,
            name,
            joinedTables: [
                ...validExplore.joinedTables,
                { ...validExplore.joinedTables[0], table: 'c' },
            ],
            dbtModelIdentity: {
                sourceUuid,
                sourceName: name,
                packageName: name,
                uniqueId: `model.${name}.${name}`,
                modelName: name,
            },
            tables: {
                a: { ...validExplore.tables.a, dbtSourceUuid: sourceUuid },
                b: {
                    ...validExplore.tables.b,
                    dbtSourceUuid: pulledSourceUuid,
                },
                c: {
                    ...validExplore.tables.b,
                    name: 'c',
                    dbtSourceUuid: upstreamPrimarySourceUuid,
                },
            },
        } satisfies Explore,
    });

beforeAll(async () => {
    migrated = await createMigratedDatabase();
    database = migrated.database;
    sourcesModel = new ProjectDbtSourcesModel({
        database,
        encryptionUtil: new EncryptionUtil({
            lightdashConfig: lightdashConfigMock,
        }),
    });
    [{ organization_id: organizationId }] = await database('organizations')
        .insert({ organization_name: 'Preview source fixture' })
        .returning('organization_id');
    upstreamProjectUuid = await seedProject('Upstream project', null);
    const upstream = await database('projects')
        .select('dbt_source_uuid')
        .where('project_uuid', upstreamProjectUuid)
        .first();
    upstreamPrimarySourceUuid =
        upstream?.dbt_source_uuid ?? upstreamProjectUuid;
    const seedSource = async (name: string, type: DbtProjectType) => {
        const [{ project_dbt_source_uuid: sourceUuid }] = await database(
            'project_dbt_sources',
        )
            .insert({
                project_uuid: upstreamProjectUuid,
                name,
                is_primary: false,
                precedence: 1,
                dbt_connection_type: type,
                dbt_connection: null,
                warehouse_database: null,
                warehouse_schema: null,
            })
            .returning('project_dbt_source_uuid');
        return sourceUuid;
    };
    cliSourceUuid = await seedSource('deployed', DbtProjectType.NONE);
    pulledSourceUuid = await seedSource('pulled', DbtProjectType.GITHUB);
    await seedExplore(upstreamProjectUuid, 'deployed', cliSourceUuid);
    await seedExplore(upstreamProjectUuid, 'pulled', pulledSourceUuid);
});

afterAll(async () => migrated?.destroy());

const copy = (previewUuid: string) =>
    sourcesModel.copySources(upstreamProjectUuid, previewUuid, {
        copyExploreNames: true,
        copyCliExplores: true,
    });

test('copies the deployed explores as soon as the preview sources are copied', async () => {
    const previewUuid = await seedProject('CLI preview', upstreamProjectUuid);

    await copy(previewUuid);

    const previewSources = await sourcesModel.getSources(previewUuid);
    const preview = await database('projects')
        .select('dbt_source_uuid')
        .where('project_uuid', previewUuid)
        .first();
    const localIds = Object.fromEntries(
        previewSources.map((source) => [
            source.name,
            source.projectDbtSourceUuid,
        ]),
    );
    expect(localIds.deployed).not.toBe(cliSourceUuid);
    expect(localIds.pulled).not.toBe(pulledSourceUuid);
    await expect(
        database('cached_explore')
            .select('name', 'table_names', 'explore')
            .where('project_uuid', previewUuid),
    ).resolves.toEqual([
        {
            name: 'deployed',
            table_names: ['a', 'b', 'c'],
            explore: expect.objectContaining({
                name: 'deployed',
                dbtModelIdentity: expect.objectContaining({
                    sourceUuid: localIds.deployed,
                }),
                tables: expect.objectContaining({
                    a: expect.objectContaining({
                        dbtSourceUuid: localIds.deployed,
                    }),
                    b: expect.objectContaining({
                        dbtSourceUuid: localIds.pulled,
                    }),
                    c: expect.objectContaining({
                        dbtSourceUuid: preview?.dbt_source_uuid ?? previewUuid,
                    }),
                }),
            }),
        },
    ]);
});

test('rolls back the source copy when a deployed explore cannot be copied', async () => {
    const previewUuid = await seedProject(
        'Conflicting preview',
        upstreamProjectUuid,
    );
    await seedExplore(previewUuid, 'deployed', cliSourceUuid);

    await expect(copy(previewUuid)).rejects.toMatchObject({ code: '23505' });

    await expect(sourcesModel.getSources(previewUuid)).resolves.toEqual([]);
});
