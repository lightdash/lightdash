import { assertUnreachable, type McpProjectAccess } from '@lightdash/common';
import { MultiSelect, SegmentedControl, Stack, Text } from '@mantine/core';
import { useState, type FC } from 'react';
import Callout from '../../../../../../components/common/Callout';
import InlineErrorState from '../../../../../../components/common/InlineErrorState';
import { SettingRow } from '../../../../../../components/common/Settings/SettingLayout';
import { SettingsCard } from '../../../../../../components/common/Settings/SettingsCard';
import { useProjects } from '../../../../../../hooks/useProjects';

type Props = {
    policy: McpProjectAccess | undefined;
    /** The loaded settings object: a refetch drops an unsaved selection. */
    settings: object | undefined;
    disabled: boolean;
    ariaLabel: string;
    description: string;
    emptySelectionWarning: string;
    /**
     * Save "Only selected projects" as an empty selection straight away
     * instead of waiting for the first project. For a feature that is still
     * off, so turning it on cannot open it to every project.
     */
    persistEmptySelection?: boolean;
    onChange: (policy: McpProjectAccess) => void;
};

/** All-or-selected project picker shared by the org-level AI settings. */
export const ProjectAccessSettingsCard: FC<Props> = ({
    policy,
    settings,
    disabled,
    ariaLabel,
    description,
    emptySelectionWarning,
    persistEmptySelection = false,
    onChange,
}) => {
    const [selectionDraftFor, setSelectionDraftFor] = useState<object>();
    const isSelectionDraft =
        settings !== undefined &&
        selectionDraftFor === settings &&
        policy?.mode === 'all';
    const {
        data: projects = [],
        isInitialLoading: isProjectsLoading,
        isError: isProjectsError,
        refetch: refetchProjects,
    } = useProjects({
        enabled: isSelectionDraft || policy?.mode === 'selected',
    });

    if (!policy) return null;

    let selectedProjectUuids: string[] | undefined;
    switch (policy.mode) {
        case 'all':
            selectedProjectUuids = isSelectionDraft ? [] : undefined;
            break;
        case 'selected':
            selectedProjectUuids = policy.projectUuids;
            break;
        default:
            return assertUnreachable(policy, 'Unknown project access mode');
    }

    return (
        <SettingsCard>
            <SettingRow title="Project access" description={description}>
                <Stack gap="sm" mt="sm">
                    <SegmentedControl<McpProjectAccess['mode']>
                        aria-label={ariaLabel}
                        value={isSelectionDraft ? 'selected' : policy.mode}
                        data={[
                            { value: 'all', label: 'All projects' },
                            {
                                value: 'selected',
                                label: 'Only selected projects',
                            },
                        ]}
                        disabled={disabled}
                        onChange={(mode) => {
                            switch (mode) {
                                case 'all':
                                    setSelectionDraftFor(undefined);
                                    if (!isSelectionDraft) {
                                        onChange({ mode });
                                    }
                                    break;
                                case 'selected':
                                    if (persistEmptySelection) {
                                        onChange({ mode, projectUuids: [] });
                                    } else {
                                        setSelectionDraftFor(settings);
                                    }
                                    break;
                                default:
                                    assertUnreachable(
                                        mode,
                                        'Unknown project access mode',
                                    );
                            }
                        }}
                    />
                    {selectedProjectUuids !== undefined && (
                        <>
                            <MultiSelect
                                label="Allowed projects"
                                placeholder={
                                    isProjectsLoading
                                        ? 'Loading projects'
                                        : 'Select projects'
                                }
                                data={projects.map((project) => ({
                                    value: project.projectUuid,
                                    label: project.name,
                                }))}
                                value={selectedProjectUuids}
                                searchable
                                nothingFoundMessage="No projects found"
                                disabled={
                                    disabled ||
                                    isProjectsLoading ||
                                    isProjectsError
                                }
                                onChange={(projectUuids) => {
                                    if (
                                        isSelectionDraft &&
                                        projectUuids.length === 0
                                    )
                                        return;
                                    onChange({
                                        mode: 'selected',
                                        projectUuids,
                                    });
                                }}
                            />
                            {isProjectsError && (
                                <InlineErrorState
                                    message="Could not load projects"
                                    onRetry={() => void refetchProjects()}
                                />
                            )}
                            {isSelectionDraft && (
                                <Text c="dimmed" fz="xs">
                                    Select at least one project to apply
                                </Text>
                            )}
                            {!isSelectionDraft &&
                                selectedProjectUuids.length === 0 && (
                                    <Callout
                                        variant="warning"
                                        title="No projects allowed"
                                    >
                                        {emptySelectionWarning}
                                    </Callout>
                                )}
                        </>
                    )}
                </Stack>
            </SettingRow>
        </SettingsCard>
    );
};
