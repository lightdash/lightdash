const AGENT_SETTINGS_SECTION_IDS = [
    'identity',
    'behaviour',
    'knowledge-and-data',
    'capabilities',
    'access-and-privacy',
    'connections',
    'danger-zone',
] as const;

export type AgentSettingsSectionId =
    (typeof AGENT_SETTINGS_SECTION_IDS)[number];

type AgentSettingsSectionMeta = {
    id: AgentSettingsSectionId;
    label: string;
    /** Sections that only exist once the agent has been created. */
    editOnly: boolean;
};

const SECTIONS: AgentSettingsSectionMeta[] = [
    { id: 'identity', label: 'Identity', editOnly: false },
    { id: 'behaviour', label: 'Behaviour', editOnly: false },
    { id: 'knowledge-and-data', label: 'Knowledge & data', editOnly: false },
    { id: 'capabilities', label: 'Capabilities', editOnly: false },
    { id: 'access-and-privacy', label: 'Access & privacy', editOnly: false },
    { id: 'connections', label: 'Connections', editOnly: false },
    { id: 'danger-zone', label: 'Danger zone', editOnly: true },
];

/** `readOnly`: can view the agent but not manage it, so no danger zone. */
export const getAgentSettingsSections = (
    mode: 'create' | 'edit',
    readOnly = false,
): AgentSettingsSectionMeta[] =>
    SECTIONS.filter(
        (section) =>
            (mode === 'edit' || !section.editOnly) &&
            !(readOnly && section.id === 'danger-zone'),
    );
