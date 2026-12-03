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

type RegisteredSource = {
    name: string;
    precedence: number;
    dbtSourceUuid: string;
    projectFiles?: SourceProjectFiles;
};

export class SourceProjectFilesRegistry {
    private readonly sources = new Map<string, RegisteredSource>();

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

    lightdashProjectConfig(): {
        config: LightdashProjectConfig;
        warnings: string[];
    } {
        return mergeLightdashProjectConfigs(
            this.ordered().map((source) => ({
                sourceName: source.name,
                config: source.projectFiles.lightdashProjectConfig,
            })),
        );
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
