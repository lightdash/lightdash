import {
    findFieldByIdInExplore,
    isExploreError,
    mergeLightdashProjectConfigs,
    withoutEmptyProjectConfigSections,
    type AiProjectContextObjectRef,
    type Explore,
    type ExploreError,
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
    lightdashProjectConfig: withoutEmptyProjectConfigSections(
        await adapter.getLightdashProjectConfig(
            options.trackingParams,
            withoutEmptyProjectConfigSections,
        ),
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

const publishedExploresBySource = (
    explores: readonly (Explore | ExploreError)[],
) => {
    const bySource = new Map<string, Map<string, Explore | null>>();
    explores.forEach((explore) => {
        const identity = explore.dbtModelIdentity;
        if (!identity?.sourceUuid || isExploreError(explore)) return;
        const byModel =
            bySource.get(identity.sourceUuid) ??
            new Map<string, Explore | null>();
        bySource.set(identity.sourceUuid, byModel);
        byModel.set(
            identity.modelName,
            byModel.has(identity.modelName) ? null : explore,
        );
    });
    return bySource;
};

const withPublishedExploreName = (
    ref: AiProjectContextObjectRef,
    explores: ReadonlyMap<string, Explore | null>,
): AiProjectContextObjectRef => {
    let name: string;
    if (typeof ref === 'string') {
        name = ref;
    } else {
        name = ref.type === 'explore' ? ref.name : ref.explore;
    }
    const explore = explores.get(name);
    if (!explore || explore.name === name) return ref;
    if (typeof ref === 'string') return explore.name;
    if (ref.type === 'explore') return { ...ref, name: explore.name };

    const renamedFieldId = ref.fieldId.startsWith(`${name}_`)
        ? `${explore.baseTable}${ref.fieldId.slice(name.length)}`
        : ref.fieldId;
    return {
        ...ref,
        explore: explore.name,
        fieldId:
            renamedFieldId !== ref.fieldId &&
            !findFieldByIdInExplore(explore, ref.fieldId) &&
            findFieldByIdInExplore(explore, renamedFieldId)
                ? renamedFieldId
                : ref.fieldId,
    };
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

    projectContext(
        publishedExplores: readonly (Explore | ExploreError)[] = [],
    ): { entries: ProjectContextEntry[]; warnings: string[] } {
        const exploresBySource = publishedExploresBySource(publishedExplores);
        const entries = new Map<
            string,
            { entry: ProjectContextEntry; sourceName: string }
        >();
        const warnings: string[] = [];
        this.ordered().forEach((source) => {
            const explores = exploresBySource.get(source.dbtSourceUuid);
            source.projectFiles.projectContext.forEach((entry) => {
                const existing = entries.get(entry.id);
                if (existing) {
                    if (existing.sourceName !== source.name) {
                        warnings.push(
                            `Project context entry "${entry.id}" is defined in sources "${existing.sourceName}" and "${source.name}". The entry from "${existing.sourceName}" is used.`,
                        );
                    }
                    return;
                }
                entries.set(entry.id, {
                    entry: explores
                        ? {
                              ...entry,
                              objects: entry.objects.map((ref) =>
                                  withPublishedExploreName(ref, explores),
                              ),
                          }
                        : entry,
                    sourceName: source.name,
                });
            });
        });
        return {
            entries: [...entries.values()].map(({ entry }) => entry),
            warnings,
        };
    }
}
