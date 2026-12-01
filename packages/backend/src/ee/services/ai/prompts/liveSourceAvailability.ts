import type { AgentUnavailableLiveSourceReason } from '../types/aiAgent';

/**
 * What the user can do about a live data source closed to them, shared by the
 * agent prompt and MCP. Rendered inside XML, so no apostrophes to escape.
 */
export const UNAVAILABLE_LIVE_SOURCE_REASONS: Record<
    AgentUnavailableLiveSourceReason,
    string
> = {
    no_access:
        'The user has no access to the data of this source. A Lightdash admin can give them access to its explores.',
    agent_tags:
        'The tags on this agent do not match the source. An admin can add one of the agent tags to the source, or remove the tags from the agent so it can use every source.',
    unverified_user:
        'The Slack user is not signed in to Lightdash, so their access cannot be checked. An admin can turn on the AI Agents OAuth requirement in the Slack integration settings, or set the channel to a service account.',
};

export const UNAVAILABLE_LIVE_SOURCE_RULES = [
    'These live data sources are connected to the project but closed to this conversation. Never query them or guess their data.',
    'When the user asks about one, say it is connected but not available here, give its reason, and suggest they contact a Lightdash admin.',
    'Agent tags can also hide a source: when an agent has tags, it only uses the sources that share one of them.',
];
