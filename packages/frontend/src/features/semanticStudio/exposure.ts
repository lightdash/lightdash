import {
    assertUnreachable,
    type AgentExposure,
    type ExploreExposure,
} from '@lightdash/common';
import { useCallback } from 'react';
import { type Explore, type StudioAgent } from './model';
import { lensActions } from './store';
import { useStudioDispatch, useStudioSelector } from './store/hooks';

const quoted = (tags: string[]) => tags.map((tag) => `"${tag}"`).join(', ');

export const getTablesSettingsPath = (projectUuid: string) =>
    `/generalSettings/projectManagement/${projectUuid}/tablesConfiguration`;

/** Why a model is not in Explore; null when it is, which every listed model is unless a draft keeps it. */
export const exploreExposureText = (
    exposure: ExploreExposure,
): string | null => {
    if (exposure.shown) return null;
    switch (exposure.reason) {
        case 'notTagged':
            return `Not in Explore: the project shows models tagged ${quoted(exposure.tags)}.`;
        case 'notNamed':
            return "Not in Explore: the project shows models picked by name, and this one isn't picked.";
        default:
            return assertUnreachable(exposure, 'Unknown explore exposure');
    }
};

/** Why an agent can't use a model at all. */
const agentBlockedReason = (
    exposure: Extract<AgentExposure, { access: 'none' }>,
): string => {
    const agentTags = quoted(exposure.agent.tags ?? []);
    switch (exposure.reason) {
        case 'hiddenFromExplore':
            return "it isn't in Explore";
        case 'compileError':
            return 'it fails to compile';
        case 'noMatch':
            return `nothing here is tagged ${agentTags}`;
        case 'joinedTablesOnly':
            return `only joined tables are tagged ${agentTags}, and this model's own table needs the tag`;
        default:
            return assertUnreachable(exposure.reason, 'Unknown blocked reason');
    }
};

/** What an agent can use of a model, said after its name. */
export const agentExposureText = (exposure: AgentExposure): string => {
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
            return `can't use it: ${agentBlockedReason(exposure)}`;
        default:
            return assertUnreachable(exposure, 'Unknown agent exposure');
    }
};

/** What an agent's tags let it see, as one sentence. */
export const agentScopeText = ({ tags }: StudioAgent): string =>
    tags && tags.length > 0
        ? `Sees models and fields tagged ${tags.join(', ')}.`
        : 'Has no tags, so it sees every model in the table selection.';

export const isUsableBy = (explore: Explore, agentUuid: string | null) =>
    agentUuid === null ||
    explore.exposure.agents.some(
        ({ agent, access }) => agent.uuid === agentUuid && access !== 'none',
    );

/** The agent Studio is viewed as, with how to change it; null for everyone. */
export const useAgentLens = (agents: StudioAgent[]) => {
    const agentUuid = useStudioSelector((state) => state.lens.agentUuid);
    const dispatch = useStudioDispatch();
    const setAgentUuid = useCallback(
        (uuid: string | null) => dispatch(lensActions.agentPicked(uuid)),
        [dispatch],
    );
    return {
        agent: agents.find(({ uuid }) => uuid === agentUuid) ?? null,
        setAgentUuid,
    };
};
