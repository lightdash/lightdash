import { DbtProjectType, type Explore } from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient } from 'knex-mock-client';
import {
    ProjectDbtSourcesModel,
    type PreviewSourceCopyOptions,
} from '../../models/ProjectDbtSourcesModel';
import { type EncryptionUtil } from '../../utils/EncryptionUtil/EncryptionUtil';
import { validExplore } from './ProjectService.mock';

const upstreamProjectUuid = 'upstream';
const previewProjectUuid = 'preview';
const cliSource = {
    name: 'finance',
    project_dbt_source_uuid: 'upstream-finance',
    dbt_connection_type: DbtProjectType.NONE,
};
const pulledSource = {
    name: 'inventory',
    project_dbt_source_uuid: 'upstream-inventory',
    dbt_connection_type: DbtProjectType.GITHUB,
};
const implicitCliSource = {
    name: 'orders',
    project_dbt_source_uuid: 'upstream-orders',
    dbt_connection_type: DbtProjectType.NONE,
};

const savedExplore = (source: typeof cliSource | typeof pulledSource) => ({
    name: source.name,
    table_names: [source.name],
    warehouse_connection_uuid: null,
    explore: {
        ...validExplore,
        name: source.name,
        baseTable: source.name,
        tables: {
            [source.name]: {
                ...validExplore.tables.a,
                dbtSourceUuid: source.project_dbt_source_uuid,
            },
        },
    } satisfies Explore,
});

test.each([
    { copyAllSourceExplores: false, expectedSources: [cliSource] },
    {
        copyAllSourceExplores: true,
        expectedSources: [cliSource, pulledSource, implicitCliSource],
    },
])(
    'copies saved source explores to the preview (copy all sources: $copyAllSourceExplores)',
    async ({ copyAllSourceExplores, expectedSources }) => {
        const database = knex({ client: MockClient, dialect: 'pg' });
        const tracker = getTracker();
        tracker.reset();
        const model = new ProjectDbtSourcesModel({
            database,
            encryptionUtil: {} as EncryptionUtil,
        });
        const sources = [cliSource, pulledSource];
        const cached = [...sources, implicitCliSource].map(savedExplore);
        tracker.on.select('project_dbt_sources').response(sources);
        tracker.on.insert('project_dbt_sources').response(
            sources.map(({ name }) => ({
                name,
                project_dbt_source_uuid: `preview-${name}`,
            })),
        );
        tracker.on.select('explore_name_allocations').response([]);
        tracker.on
            .select('cached_explore')
            .response(({ bindings }) =>
                cached.filter(({ name, explore }) =>
                    bindings[1].includes(explore.tables[name].dbtSourceUuid),
                ),
            );
        tracker.on.select('projects').response([
            {
                project_uuid: upstreamProjectUuid,
                dbt_source_uuid: implicitCliSource.project_dbt_source_uuid,
            },
            {
                project_uuid: previewProjectUuid,
                dbt_source_uuid: 'preview-orders',
            },
        ]);
        tracker.on.insert('cached_explore').response([]);
        const options: PreviewSourceCopyOptions = {
            copyExploreNames: true,
            copyCliExplores: true,
            ...(copyAllSourceExplores && { copyAllSourceExplores: true }),
        };

        try {
            await model.copySources(
                upstreamProjectUuid,
                previewProjectUuid,
                options,
            );

            const saved = tracker.history.insert.find(({ sql }) =>
                sql.startsWith('insert into "cached_explore"'),
            );
            const savedNames = saved?.bindings?.filter((binding) =>
                cached.some(({ name }) => name === binding),
            );
            expect(savedNames).toEqual(expectedSources.map(({ name }) => name));
            for (const source of expectedSources) {
                const { name, explore } = savedExplore(source);
                expect(saved?.bindings).toContain(
                    JSON.stringify({
                        ...explore,
                        tables: {
                            [name]: {
                                ...explore.tables[name],
                                dbtSourceUuid: `preview-${name}`,
                            },
                        },
                    }),
                );
            }
        } finally {
            tracker.reset();
            await database.destroy();
        }
    },
);
