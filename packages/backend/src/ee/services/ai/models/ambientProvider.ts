import { type CopilotConfigForModel } from '.';

/**
 * Ambient calls prefer Anthropic, but never on the instance key once the org
 * brings its own keys: then they run on a provider the org supplied. Kept
 * out of the index so tests that mock the model builders still get the real
 * selection.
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
