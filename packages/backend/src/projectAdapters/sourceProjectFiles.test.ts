import { type LightdashProjectConfig } from '@lightdash/common';
import { type SourceProjectFiles } from '../types';
import { SourceProjectFilesRegistry } from './sourceProjectFiles';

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
});
