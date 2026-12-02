import { intersection } from 'es-toolkit/compat';
import {
    filterExploreByTags,
    isTaggedForAgent,
} from '../ee/AiAgent/filterExploreByTags';
import { TableSelectionType, type TablesConfiguration } from '../types/api';
import { isUserManagedExplore, type ExploreType } from '../types/explore';
import { isExploreIncludedInTableSelection } from './tableSelection';

export type ExposureAgent = {
    uuid: string;
    name: string;
    tags: string[] | null;
};

type ExposureExplore = { name: string; tags?: string[]; type?: ExploreType };

/** A summary's compile errors: a model that fails to compile reaches no agent. */
type ExposureSummary = ExposureExplore & {
    errors?: unknown[] | null;
    baseTableFieldTags?: string[];
};

export type ExploreExposure =
    | { shown: true; reason: 'allModels' | 'userManaged' }
    | { shown: true; reason: 'tagged'; tags: string[] }
    | { shown: true; reason: 'named' }
    | { shown: false; reason: 'notTagged'; tags: string[] }
    | { shown: false; reason: 'notNamed' };

export type AgentExposure = { agent: ExposureAgent } & (
    | { access: 'full'; reason: 'agentUntagged' }
    | { access: 'full'; reason: 'tagged'; tags: string[] }
    /** From a summary: the explore matches, but its fields may narrow what the agent sees. */
    | { access: 'explore'; tags: string[] }
    /** From a summary: no explore tag matches, but some of the base table's fields carry the agent's tags. */
    | { access: 'fields'; tags: string[] }
    | { access: 'partial'; visibleFields: number; totalFields: number }
    | {
          access: 'none';
          reason:
              | 'hiddenFromExplore'
              | 'compileError'
              | 'noMatch'
              | 'joinedTablesOnly';
      }
);

export type ModelExposure = {
    explore: ExploreExposure;
    agents: AgentExposure[];
};

export const getExploreExposure = (
    explore: ExposureExplore,
    { tableSelection }: TablesConfiguration,
): ExploreExposure => {
    const selected = tableSelection.value ?? [];
    const isShown = isExploreIncludedInTableSelection(explore, tableSelection);
    if (tableSelection.type === TableSelectionType.WITH_TAGS) {
        const tags = intersection(explore.tags ?? [], selected);
        if (tags.length > 0) return { shown: true, reason: 'tagged', tags };
        if (isShown) return { shown: true, reason: 'userManaged' };
        return { shown: false, reason: 'notTagged', tags: selected };
    }
    if (tableSelection.type === TableSelectionType.WITH_NAMES) {
        if (selected.includes(explore.name))
            return { shown: true, reason: 'named' };
        if (isShown) return { shown: true, reason: 'userManaged' };
        return { shown: false, reason: 'notNamed' };
    }
    return {
        shown: true,
        reason: isUserManagedExplore(explore) ? 'userManaged' : 'allModels',
    };
};

const isAgentUntagged = (agent: ExposureAgent) =>
    !agent.tags || agent.tags.length === 0;

/** What each agent can use of a model, from its explore summary: decided by explore-level tags. */
export const getModelExposureFromSummary = (
    explore: ExposureSummary,
    tablesConfiguration: TablesConfiguration,
    agents: ExposureAgent[],
): ModelExposure => {
    const exploreExposure = getExploreExposure(explore, tablesConfiguration);
    return {
        explore: exploreExposure,
        agents: agents.map((agent): AgentExposure => {
            if (!exploreExposure.shown)
                return { agent, access: 'none', reason: 'hiddenFromExplore' };
            if (explore.errors && explore.errors.length > 0)
                return { agent, access: 'none', reason: 'compileError' };
            if (isAgentUntagged(agent))
                return { agent, access: 'full', reason: 'agentUntagged' };
            if (isTaggedForAgent(explore.tags, agent.tags))
                return {
                    agent,
                    access: 'explore',
                    tags: intersection(explore.tags ?? [], agent.tags ?? []),
                };
            const fieldTags = intersection(
                explore.baseTableFieldTags ?? [],
                agent.tags ?? [],
            );
            if (fieldTags.length > 0)
                return { agent, access: 'fields', tags: fieldTags };
            return { agent, access: 'none', reason: 'noMatch' };
        }),
    };
};

type ExposureField = {
    tags?: string[];
    hidden?: boolean;
    timeIntervalBaseDimensionName?: string;
};

type ExposureTable = {
    dimensions: Record<string, ExposureField>;
    metrics: Record<string, ExposureField>;
};

const countFields = (tables: Record<string, ExposureTable>) =>
    Object.values(tables).reduce(
        (sum, table) =>
            sum +
            [
                ...Object.values(table.dimensions),
                ...Object.values(table.metrics),
                // Time intervals (order_date_month, ...) count as their base field
            ].filter(
                (field) =>
                    !field.hidden && !field.timeIntervalBaseDimensionName,
            ).length,
        0,
    );

/** What each agent can use of a model, from the compiled explore: exact down to its fields. */
export const getModelExposure = (
    explore: ExposureExplore & {
        tags: string[];
        baseTable: string;
        tables: Record<string, ExposureTable>;
    },
    tablesConfiguration: TablesConfiguration,
    agents: ExposureAgent[],
): ModelExposure => {
    const exploreExposure = getExploreExposure(explore, tablesConfiguration);
    const totalFields = countFields(explore.tables);
    return {
        explore: exploreExposure,
        agents: agents.map((agent): AgentExposure => {
            if (!exploreExposure.shown)
                return { agent, access: 'none', reason: 'hiddenFromExplore' };
            if (isAgentUntagged(agent))
                return { agent, access: 'full', reason: 'agentUntagged' };
            const filtered = filterExploreByTags({
                explore,
                availableTags: agent.tags,
            });
            if (!filtered) {
                // The base table rule: tags on joined tables alone do not open a model
                const joinedMatch = Object.entries(explore.tables).some(
                    ([name, table]) =>
                        name !== explore.baseTable &&
                        [
                            ...Object.values(table.dimensions),
                            ...Object.values(table.metrics),
                        ].some(
                            (field) =>
                                field.tags !== undefined &&
                                isTaggedForAgent(field.tags, agent.tags),
                        ),
                );
                return {
                    agent,
                    access: 'none',
                    reason: joinedMatch ? 'joinedTablesOnly' : 'noMatch',
                };
            }
            const visibleFields = countFields(filtered.tables);
            if (visibleFields === 0)
                return { agent, access: 'none', reason: 'noMatch' };
            if (visibleFields < totalFields)
                return { agent, access: 'partial', visibleFields, totalFields };
            return {
                agent,
                access: 'full',
                reason: 'tagged',
                tags: intersection(explore.tags, agent.tags ?? []),
            };
        }),
    };
};
