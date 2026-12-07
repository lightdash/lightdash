import { isEqual } from 'es-toolkit/compat';
import {
    DEFAULT_SPOTLIGHT_CONFIG,
    type LightdashProjectConfig,
} from '../types/lightdashProjectConfig';

export type SourceLightdashProjectConfig = {
    sourceName: string;
    config: LightdashProjectConfig;
};

export type MergedLightdashProjectConfig = {
    config: LightdashProjectConfig;
    warnings: string[];
};

export const withoutEmptyProjectConfigSections = (
    config: LightdashProjectConfig,
): LightdashProjectConfig => ({
    ...(Object.fromEntries(
        Object.entries(config).filter(([, value]) => value != null),
    ) as Partial<LightdashProjectConfig>),
    spotlight: config.spotlight ?? DEFAULT_SPOTLIGHT_CONFIG,
});

const hasNoProjectConfig = (config: LightdashProjectConfig): boolean =>
    isEqual(withoutEmptyProjectConfigSections(config), {
        spotlight: DEFAULT_SPOTLIGHT_CONFIG,
    });

const mergeKeyedSection = <T>(
    section: string,
    sources: SourceLightdashProjectConfig[],
    pick: (config: LightdashProjectConfig) => Record<string, T> | undefined,
    warnings: string[],
): Record<string, T> | undefined => {
    const merged = new Map<string, { value: T; owner: string }>();
    let defined = false;
    sources.forEach(({ sourceName, config }) => {
        const entries = pick(config);
        if (entries == null) return;
        defined = true;
        Object.entries(entries).forEach(([key, value]) => {
            const existing = merged.get(key);
            if (existing === undefined) {
                merged.set(key, { value, owner: sourceName });
            } else if (!isEqual(existing.value, value)) {
                warnings.push(
                    `Project config "${section}.${key}" is defined in sources "${existing.owner}" and "${sourceName}" with different values. The value from "${existing.owner}" is used.`,
                );
            }
        });
    });
    return defined
        ? Object.fromEntries(
              [...merged.entries()].map(([key, { value }]) => [key, value]),
          )
        : undefined;
};

export const mergeLightdashProjectConfigs = (
    sources: SourceLightdashProjectConfig[],
): MergedLightdashProjectConfig => {
    const configuredSources = sources.filter(
        ({ config }) => !hasNoProjectConfig(config),
    );
    if (configuredSources.length === 0) {
        return {
            config: { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
            warnings: [],
        };
    }
    if (configuredSources.length === 1) {
        return {
            config: withoutEmptyProjectConfigSections(
                configuredSources[0].config,
            ),
            warnings: [],
        };
    }
    const configured = configuredSources.map(({ sourceName, config }) => ({
        sourceName,
        config: withoutEmptyProjectConfigSections(config),
    }));
    const warnings: string[] = [];
    const [first] = configured;
    const categories = mergeKeyedSection(
        'spotlight.categories',
        configured,
        (config) => config.spotlight.categories,
        warnings,
    );
    const parameters = mergeKeyedSection(
        'parameters',
        configured,
        (config) => config.parameters,
        warnings,
    );
    const customGranularities = mergeKeyedSection(
        'custom_granularities',
        configured,
        (config) => config.custom_granularities,
        warnings,
    );
    const tableGroups = mergeKeyedSection(
        'table_groups',
        configured,
        (config) => config.table_groups,
        warnings,
    );
    const defaults = mergeKeyedSection<unknown>(
        'defaults',
        configured,
        (config) => config.defaults as Record<string, unknown> | undefined,
        warnings,
    );
    const firstWith = <K extends keyof LightdashProjectConfig>(
        key: K,
    ): LightdashProjectConfig[K] | undefined =>
        configured.find(({ config }) => config[key] !== undefined)?.config[key];
    const warehouse = firstWith('warehouse');
    const contentAsCode = firstWith('content_as_code');
    return {
        config: {
            spotlight: {
                ...first.config.spotlight,
                ...(categories === undefined ? {} : { categories }),
            },
            ...(contentAsCode === undefined
                ? {}
                : { content_as_code: contentAsCode }),
            ...(parameters === undefined ? {} : { parameters }),
            ...(warehouse === undefined ? {} : { warehouse }),
            ...(defaults === undefined
                ? {}
                : { defaults: defaults as LightdashProjectConfig['defaults'] }),
            ...(customGranularities === undefined
                ? {}
                : { custom_granularities: customGranularities }),
            ...(tableGroups === undefined ? {} : { table_groups: tableGroups }),
        },
        warnings,
    };
};
