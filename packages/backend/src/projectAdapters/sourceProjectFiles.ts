import {
    mergeLightdashProjectConfigs,
    type LightdashProjectConfig,
    type ProjectContextEntry,
} from '@lightdash/common';
import {
    type ProjectAdapter,
    type SourceProjectFiles,
    type TrackingParams,
} from '../types';

export const readSourceProjectFiles = async (
    adapter: Pick<
        ProjectAdapter,
        'getLightdashProjectConfig' | 'getProjectContext'
    >,
    options: { readProjectContext: boolean; trackingParams?: TrackingParams },
): Promise<SourceProjectFiles> => ({
    lightdashProjectConfig: await adapter.getLightdashProjectConfig(
        options.trackingParams,
    ),
    projectContext: options.readProjectContext
        ? await adapter.getProjectContext()
        : [],
});

const withUnsetKeys = <T>(
    current: Record<string, T> | undefined,
    lastSaved: Record<string, T> | undefined,
): Record<string, T> | undefined => {
    const added = Object.entries(lastSaved ?? {}).filter(
        ([key]) => current === undefined || !Object.hasOwn(current, key),
    );
    return added.length === 0
        ? current
        : { ...current, ...Object.fromEntries(added) };
};

const withLastSavedConfig = (
    config: LightdashProjectConfig,
    lastSaved: LightdashProjectConfig,
): LightdashProjectConfig => {
    const categories = withUnsetKeys(
        config.spotlight.categories ?? undefined,
        lastSaved.spotlight.categories,
    );
    const sections = {
        parameters: withUnsetKeys(
            config.parameters ?? undefined,
            lastSaved.parameters,
        ),
        table_groups: withUnsetKeys(
            config.table_groups ?? undefined,
            lastSaved.table_groups,
        ),
        defaults: withUnsetKeys<unknown>(
            (config.defaults ?? undefined) as
                | Record<string, unknown>
                | undefined,
            lastSaved.defaults as Record<string, unknown> | undefined,
        ) as LightdashProjectConfig['defaults'],
    };
    return {
        ...config,
        spotlight: {
            ...config.spotlight,
            ...(categories === undefined ? {} : { categories }),
        },
        ...Object.fromEntries(
            Object.entries(sections).filter(
                ([, section]) => section !== undefined,
            ),
        ),
    };
};

type RegisteredSource = {
    name: string;
    precedence: number;
    dbtSourceUuid: string;
    projectFiles?: SourceProjectFiles;
};

export class SourceProjectFilesRegistry {
    private readonly sources = new Map<string, RegisteredSource>();

    private lastSavedConfig: LightdashProjectConfig | undefined;

    register(sources: RegisteredSource[]): void {
        sources.forEach((source) =>
            this.sources.set(source.dbtSourceUuid, source),
        );
    }

    unregister(dbtSourceUuids: string[]): void {
        dbtSourceUuids.forEach((dbtSourceUuid) =>
            this.sources.delete(dbtSourceUuid),
        );
    }

    keepLastSavedConfig(config: LightdashProjectConfig): void {
        this.lastSavedConfig = config;
    }

    private ordered(): (RegisteredSource & {
        projectFiles: SourceProjectFiles;
    })[] {
        return [...this.sources.values()]
            .filter(
                (
                    source,
                ): source is RegisteredSource & {
                    projectFiles: SourceProjectFiles;
                } => source.projectFiles !== undefined,
            )
            .sort(
                (a, b) =>
                    a.precedence - b.precedence || a.name.localeCompare(b.name),
            );
    }

    hasProjectFiles(): boolean {
        return this.ordered().length > 0;
    }

    hasCompleteProjectConfig(): boolean {
        return this.lastSavedConfig === undefined && this.hasProjectFiles();
    }

    lightdashProjectConfig(): {
        config: LightdashProjectConfig;
        warnings: string[];
    } {
        const merged = mergeLightdashProjectConfigs(
            this.ordered().map((source) => ({
                sourceName: source.name,
                config: source.projectFiles.lightdashProjectConfig,
            })),
        );
        return this.lastSavedConfig === undefined
            ? merged
            : {
                  ...merged,
                  config: withLastSavedConfig(
                      merged.config,
                      this.lastSavedConfig,
                  ),
              };
    }

    projectContext(): ProjectContextEntry[] {
        const entries = new Map<string, ProjectContextEntry>();
        this.ordered().forEach((source) =>
            source.projectFiles.projectContext.forEach((entry) => {
                if (!entries.has(entry.id)) entries.set(entry.id, entry);
            }),
        );
        return [...entries.values()];
    }
}
