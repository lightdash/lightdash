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

const hasNoProjectConfig = (config: LightdashProjectConfig): boolean =>
    isEqual(config, { spotlight: DEFAULT_SPOTLIGHT_CONFIG });

const mergeKeyedSection = <T>(
    section: string,
    sources: SourceLightdashProjectConfig[],
    pick: (config: LightdashProjectConfig) => Record<string, T> | undefined,
    warnings: string[],
): Record<string, T> | undefined => {
    const merged: Record<string, T> = {};
    const owners: Record<string, string> = {};
    let defined = false;
    sources.forEach(({ sourceName, config }) => {
        const entries = pick(config);
        if (entries === undefined) return;
        defined = true;
        Object.entries(entries).forEach(([key, value]) => {
            if (!(key in merged)) {
                merged[key] = value;
                owners[key] = sourceName;
            } else if (!isEqual(merged[key], value)) {
                warnings.push(
                    `Project config "${section}.${key}" is defined in sources "${owners[key]}" and "${sourceName}" with different values. The value from "${owners[key]}" is used.`,
                );
            }
        });
    });
    return defined ? merged : undefined;
};

export const mergeLightdashProjectConfigs = (
    sources: SourceLightdashProjectConfig[],
): MergedLightdashProjectConfig => {
    const configured = sources.filter(
        ({ config }) => !hasNoProjectConfig(config),
    );
    if (configured.length === 0) {
        return {
            config: { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
            warnings: [],
        };
    }
    if (configured.length === 1) {
        return { config: configured[0].config, warnings: [] };
    }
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
