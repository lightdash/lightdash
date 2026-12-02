import { type CopilotConfigForModel } from '.';

/**
 * Ambient calls prefer Anthropic, but never on the instance key once the org
 * brings its own keys: then they run on a provider the org supplied.
 */
export const pickAmbientProvider = (
    config: CopilotConfigForModel,
): CopilotConfigForModel['defaultProvider'] => {
    const byoProviders = config.byoProviders ?? [];
    const anthropicAllowed =
        byoProviders.length === 0 || byoProviders.includes('anthropic');
    return config.providers.anthropic?.apiKey && anthropicAllowed
        ? 'anthropic'
        : config.defaultProvider;
};

/** True when ambient calls are served by a key the org brought itself. */
export const isAmbientOnOrgKey = (config: CopilotConfigForModel): boolean => {
    const provider = pickAmbientProvider(config);
    return (config.byoProviders ?? []).some((byo) => byo === provider);
};
