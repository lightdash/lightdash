import { MissingConfigError } from '@lightdash/common';
import { type LightdashConfig } from '../../../config/parseConfig';
import { getModel } from './models';
import { type OrgAiCopilotConfigResolver } from './OrgAiCopilotConfigResolver';

export type ReviewJudgeConfigResolver = Pick<
    OrgAiCopilotConfigResolver,
    'getCopilotConfig' | 'getReviewJudgeAvailability' | 'isOrgBedrockRouted'
>;

/** Prefer Anthropic for review, otherwise use the configured default. */
export const resolveReviewJudgeProvider = (
    copilot: LightdashConfig['ai']['copilot'],
): LightdashConfig['ai']['copilot']['defaultProvider'] | undefined =>
    copilot.providers.anthropic ? 'anthropic' : undefined;

export const resolveReviewJudgeModel = async ({
    organizationUuid,
    projectUuid,
    credentialUuid,
    orgAiCopilotConfigResolver,
    instanceCopilotConfig,
}: {
    organizationUuid: string;
    /** The judged turn's project: its own credential must serve the judge. */
    projectUuid: string;
    /**
     * The judged agent's credential pin. Required so every judge path states
     * it: judges read the agent's responses, so a pinned agent must judge on
     * its own credential — the org-level availability check below would
     * otherwise route a pinned agent's content to the org default or the
     * instance provider.
     */
    credentialUuid: string | null;
    orgAiCopilotConfigResolver: ReviewJudgeConfigResolver;
    instanceCopilotConfig: LightdashConfig['ai']['copilot'];
}) => {
    // Pins are Bedrock-only, so their overlay replaces the provider set with
    // Bedrock alone; an unreadable credential, or a judge model it cannot
    // serve, fails closed rather than falling back out of region.
    if (
        credentialUuid ||
        (await orgAiCopilotConfigResolver.isOrgBedrockRouted(
            organizationUuid,
            projectUuid,
        ))
    ) {
        const copilotConfig = await orgAiCopilotConfigResolver.getCopilotConfig(
            { organizationUuid, projectUuid, credentialUuid },
        );
        const model = getModel(copilotConfig, {
            provider: copilotConfig.defaultProvider,
            useFastModel: true,
        });
        return { copilotConfig, model };
    }

    const { hasActiveByoKey, canJudgeOnByoKey, byoJudgeProvider } =
        await orgAiCopilotConfigResolver.getReviewJudgeAvailability(
            organizationUuid,
        );
    // An organization on its own keys never judges on the instance provider.
    if (hasActiveByoKey && !canJudgeOnByoKey) {
        throw new MissingConfigError(
            "The organization's own AI provider keys cannot serve the review model.",
        );
    }
    const copilotConfig = canJudgeOnByoKey
        ? await orgAiCopilotConfigResolver.getCopilotConfig({
              organizationUuid,
              projectUuid: null,
              credentialUuid: null,
          })
        : instanceCopilotConfig;
    const model = getModel(copilotConfig, {
        provider: byoJudgeProvider ?? resolveReviewJudgeProvider(copilotConfig),
        useFastModel: true,
    });

    return { copilotConfig, model };
};
