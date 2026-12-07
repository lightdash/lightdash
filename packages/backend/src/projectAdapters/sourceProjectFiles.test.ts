import {
    DEFAULT_SPOTLIGHT_CONFIG,
    loadLightdashProjectConfig,
    SupportedDbtVersions,
    type LightdashProjectConfig,
} from '@lightdash/common';
import fs from 'fs/promises';
import { analyticsMock } from '../analytics/LightdashAnalytics.mock';
import { type DbtClient, type SourceProjectFiles } from '../types';
import { warehouseClientMock } from '../utils/QueryBuilder/MetricQueryBuilder.mock';
import { DbtBaseProjectAdapter } from './dbtBaseProjectAdapter';
import {
    readSourceProjectFiles,
    SourceProjectFilesRegistry,
} from './sourceProjectFiles';

describe('readSourceProjectFiles', () => {
    it.each([
        'spotlight',
        'parameters',
        'defaults',
        'table_groups',
        'custom_granularities',
        'content_as_code',
    ])(
        'reads an empty %s section during an individual compile',
        async (section) => {
            const adapter = new DbtBaseProjectAdapter(
                vi.fn() as unknown as DbtClient,
                warehouseClientMock,
                {
                    warehouseCatalog: undefined,
                    onWarehouseCatalogChange: vi.fn(),
                },
                SupportedDbtVersions.V1_12,
                './source',
                analyticsMock,
            );
            const track = vi.spyOn(analyticsMock, 'track');
            const readFile = vi
                .spyOn(fs, 'readFile')
                .mockResolvedValueOnce(`${section}:\n`);
            try {
                const files = await readSourceProjectFiles(adapter, {
                    readProjectContext: false,
                    trackingParams: {
                        userUuid: 'user',
                        organizationUuid: 'org',
                        projectUuid: 'project',
                    },
                });
                expect(files.lightdashProjectConfig).toStrictEqual({
                    spotlight: DEFAULT_SPOTLIGHT_CONFIG,
                });
                expect(track).toHaveBeenCalledWith(
                    expect.objectContaining({
                        event: 'lightdashconfig.loaded',
                        properties: expect.objectContaining({
                            categories_count: 0,
                            default_visibility: 'show',
                        }),
                    }),
                );
            } finally {
                readFile.mockRestore();
                track.mockRestore();
            }
        },
    );
});

const projectFiles = (
    config: Partial<LightdashProjectConfig>,
): SourceProjectFiles => ({
    lightdashProjectConfig: {
        spotlight: { default_visibility: 'show' },
        ...config,
    },
    projectContext: [],
});

const lastSavedConfig: LightdashProjectConfig = {
    spotlight: {
        default_visibility: 'show',
        categories: {
            from_failed: { label: 'From failed', color: 'gray' },
            shared: { label: 'Old shared label', color: 'gray' },
        },
    },
    parameters: {
        failed_param: { label: 'Failed param', default: 'b' },
        shared_param: { label: 'Old shared param', default: 'old' },
    },
    table_groups: { failed_group: { label: 'Failed group' } },
    defaults: { case_sensitive: false },
};

describe('SourceProjectFilesRegistry with the last saved config', () => {
    const registryWithHealthySource = () => {
        const registry = new SourceProjectFilesRegistry();
        registry.register([
            {
                name: 'healthy',
                precedence: 1,
                dbtSourceUuid: 'healthy-uuid',
                projectFiles: projectFiles({
                    spotlight: {
                        default_visibility: 'show',
                        categories: {
                            own: { label: 'Own' },
                            shared: { label: 'New shared label' },
                        },
                    },
                    parameters: {
                        shared_param: { label: 'New shared param' },
                    },
                }),
            },
        ]);
        return registry;
    };

    it('adds only the keys that no source of the compile defines', () => {
        const registry = registryWithHealthySource();

        registry.keepLastSavedConfig(lastSavedConfig);

        expect(registry.lightdashProjectConfig()).toEqual({
            config: {
                spotlight: {
                    default_visibility: 'show',
                    categories: {
                        own: { label: 'Own' },
                        shared: { label: 'New shared label' },
                        from_failed: { label: 'From failed', color: 'gray' },
                    },
                },
                parameters: {
                    shared_param: { label: 'New shared param' },
                    failed_param: { label: 'Failed param', default: 'b' },
                },
                table_groups: { failed_group: { label: 'Failed group' } },
                defaults: { case_sensitive: false },
            },
            warnings: [],
        });
    });

    it('uses no saved config until a skipped source asks for it', () => {
        const registry = registryWithHealthySource();

        expect(registry.lightdashProjectConfig().config).toEqual({
            spotlight: {
                default_visibility: 'show',
                categories: {
                    own: { label: 'Own' },
                    shared: { label: 'New shared label' },
                },
            },
            parameters: { shared_param: { label: 'New shared param' } },
        });
    });

    it('keeps saved Spotlight categories when the pulled config has an empty Spotlight section', async () => {
        const registry = new SourceProjectFilesRegistry();
        registry.register([
            {
                name: 'pulled',
                precedence: 0,
                dbtSourceUuid: 'pulled-uuid',
                projectFiles: {
                    lightdashProjectConfig: await loadLightdashProjectConfig(
                        'spotlight:\nparameters:\n  region:\n    label: Region\n    allow_custom_values: true\n',
                    ),
                    projectContext: [],
                },
            },
        ]);
        registry.keepLastSavedConfig(lastSavedConfig);

        expect(registry.lightdashProjectConfig().config).toMatchObject({
            spotlight: lastSavedConfig.spotlight,
            parameters: { region: { label: 'Region' } },
        });
    });

    it('keeps saved parameter names that the current config does not define', () => {
        const registry = registryWithHealthySource();
        const parameters = Object.fromEntries([
            ['constructor', { label: 'Constructor' }],
            ['toString', { label: 'Display name' }],
        ]);
        registry.keepLastSavedConfig({ ...lastSavedConfig, parameters });

        expect(registry.lightdashProjectConfig().config.parameters).toEqual({
            shared_param: { label: 'New shared param' },
            ...parameters,
        });
    });
});
