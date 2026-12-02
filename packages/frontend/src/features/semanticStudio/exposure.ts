import {
    assertUnreachable,
    type AgentExposure,
    type ExploreExposure,
} from '@lightdash/common';
import { type Explore } from './model';

export const quoted = (tags: string[]) =>
    tags.map((tag) => `\`${tag}\``).join(', ');

export const getTablesSettingsPath = (projectUuid: string) =>
    `/generalSettings/projectManagement/${projectUuid}/tablesConfiguration`;

export const getAgentSettingsPath = (projectUuid: string, agentUuid: string) =>
    `/projects/${projectUuid}/ai-agents/${agentUuid}/edit`;

/** Why a model is in Explore or not; null when the project shows every model, which the home page says once. */
export const exploreExposureText = (
    exposure: ExploreExposure,
): string | null => {
    switch (exposure.reason) {
        case 'allModels':
            return null;
        case 'tagged':
            return `Shown in Explore because it is tagged ${quoted(exposure.tags)}`;
        case 'named':
            return 'Shown in Explore: the project lists it by name';
        case 'userManaged':
            return 'Shown in Explore: sources added here always show';
        case 'notTagged':
            return `Hidden: the project shows models tagged ${quoted(exposure.tags)} and this one is not`;
        case 'notNamed':
            return 'Hidden: the project shows models by name and this one is not listed';
        default:
            return assertUnreachable(exposure, 'Unknown explore exposure');
    }
};

/** What an agent can use of a model, said after its name. */
export const agentExposureText = (exposure: AgentExposure): string => {
    const agentTags = quoted(exposure.agent.tags ?? []);
    switch (exposure.access) {
        case 'full':
            if (exposure.reason === 'agentUntagged')
                return 'sees all of it: the agent has no tags, so it sees every model';
            return exposure.tags.length > 0
                ? `sees all of it: tagged ${quoted(exposure.tags)}`
                : 'sees all of it';
        case 'explore':
            return `can use it: tagged ${quoted(exposure.tags)}`;
        case 'fieldsOnly':
            return `can use only fields tagged ${agentTags}, if it has any`;
        case 'partial':
            return `sees ${exposure.visibleFields} of ${exposure.totalFields} fields: only fields tagged ${agentTags}`;
        case 'none':
            if (exposure.reason === 'hiddenFromExplore')
                return 'cannot use it: it is hidden from Explore';
            if (exposure.reason === 'compileError')
                return 'cannot use it: it fails to compile';
            if (exposure.reason === 'noMatch')
                return `cannot use it: nothing here is tagged ${agentTags}`;
            return `cannot use it: only joined tables carry ${agentTags}, and the model's own table needs it`;
        default:
            return assertUnreachable(exposure, 'Unknown agent exposure');
    }
};

/** Whether an agent can use the model at all, as far as the summary tells. */
export const canAgentUse = ({ access }: AgentExposure) =>
    access === 'full' || access === 'explore' || access === 'partial';

export type Audience = 'all' | 'shown' | 'hidden' | `agent:${string}`;

export const isInAudience = (explore: Explore, audience: Audience) => {
    if (audience === 'all') return true;
    if (audience === 'shown') return explore.exposure.explore.shown;
    if (audience === 'hidden') return !explore.exposure.explore.shown;
    const agent = explore.exposure.agents.find(
        ({ agent: { uuid } }) => `agent:${uuid}` === audience,
    );
    return !!agent && canAgentUse(agent);
};
