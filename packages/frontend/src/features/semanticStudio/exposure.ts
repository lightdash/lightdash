import {
    assertUnreachable,
    type AgentExposure,
    type ExploreExposure,
} from '@lightdash/common';

const quoted = (tags: string[]) => tags.map((tag) => `\`${tag}\``).join(', ');

export const getTablesSettingsPath = (projectUuid: string) =>
    `/generalSettings/projectManagement/${projectUuid}/tablesConfiguration`;

export const getAgentSettingsPath = (projectUuid: string, agentUuid: string) =>
    `/projects/${projectUuid}/ai-agents/${agentUuid}/edit`;

/** Why a model is not in Explore; null when it is, which every listed model is unless a draft keeps it. */
export const exploreExposureText = (
    exposure: ExploreExposure,
): string | null => {
    switch (exposure.reason) {
        case 'allModels':
        case 'tagged':
        case 'named':
        case 'userManaged':
            return null;
        case 'notTagged':
            return `Not in Explore: the project shows models tagged ${quoted(exposure.tags)}.`;
        case 'notNamed':
            return "Not in Explore: the project shows models picked by name, and this one isn't picked.";
        default:
            return assertUnreachable(exposure, 'Unknown explore exposure');
    }
};

/** What an agent can use of a model, said after its name. */
export const agentExposureText = (exposure: AgentExposure): string => {
    const agentTags = quoted(exposure.agent.tags ?? []);
    switch (exposure.access) {
        case 'full':
            return exposure.reason === 'agentUntagged'
                ? 'sees all of it (it has no tags)'
                : 'sees all of it';
        case 'explore':
            return `can use it (tagged ${quoted(exposure.tags)})`;
        case 'fields':
            return `sees only fields tagged ${quoted(exposure.tags)}`;
        case 'partial':
            return `sees ${exposure.visibleFields} of ${exposure.totalFields} fields`;
        case 'none':
            if (exposure.reason === 'hiddenFromExplore')
                return "can't use it: it isn't in Explore";
            if (exposure.reason === 'compileError')
                return "can't use it: it fails to compile";
            if (exposure.reason === 'noMatch')
                return `can't use it: nothing here is tagged ${agentTags}`;
            return `can't use it: only joined tables are tagged ${agentTags}, and this model's own table needs the tag`;
        default:
            return assertUnreachable(exposure, 'Unknown agent exposure');
    }
};

/** An agent's name as one word for the field search, e.g. `hidden:customer-insights`. */
export const agentSearchKey = (name: string) =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

/** The field search split into its words and its `hidden:` filter; '' filters to fields hidden from any agent. */
export const parseFieldSearch = (
    search: string,
): { needle: string; hiddenFrom: string | null } => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hidden = words.find((word) => word.startsWith('hidden:'));
    return {
        needle: words.filter((word) => word !== hidden).join(' '),
        hiddenFrom:
            hidden === undefined ? null : hidden.slice('hidden:'.length),
    };
};
