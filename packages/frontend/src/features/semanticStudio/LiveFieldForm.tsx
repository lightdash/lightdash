import { Anchor, Box, Switch, Text, Textarea, TextInput } from '@mantine/core';
import { useEffect, useRef, useState, type FC, type ReactNode } from 'react';
import useTracking from '../../providers/Tracking/useTracking';
import { EventName } from '../../types/Events';
import { useUpdateLiveSourceFields } from '../externalConnections/hooks/useLiveSourceFields';
import {
    isSameDraft,
    toFieldChange,
    toFieldDraft,
    type FieldDraft,
} from './fieldDraft';
import { type Explore, type Field } from './model';
import { type ViewModel } from './useSemanticStudio';
import classes from './Workspace.module.css';

const WORDS: {
    name: string;
    key: 'label' | 'description' | 'aiHint';
    placeholder: string;
}[] = [
    { name: 'Label', key: 'label', placeholder: 'The name people see' },
    {
        name: 'Description',
        key: 'description',
        placeholder: 'Say what this field means',
    },
    {
        name: 'AI hint',
        key: 'aiHint',
        placeholder: 'Tell the agent when to use it',
    },
];

/** A live source's field has no file behind it: its words, its group and whether it is in use are saved to the source itself. */
export const LiveFieldForm: FC<{
    view: ViewModel;
    explore: Explore;
    field: Field;
    connectionUuid: string;
    /** What can be done with the field when nothing is waiting to be saved. */
    actions: ReactNode;
}> = ({ view, explore, field, connectionUuid, actions }) => {
    const { track } = useTracking();
    const saved = toFieldDraft(field);
    // Typed here and handed to the view on close, so opening another field keeps it
    const [draft, setDraft] = useState<FieldDraft>(
        () => view.getDraft(explore, field) ?? saved,
    );
    // What was just saved counts as saved before the field is read again
    const [committed, setCommitted] = useState<FieldDraft | null>(null);
    const isSaved = (next: FieldDraft) =>
        isSameDraft(next, saved) ||
        (committed !== null && isSameDraft(next, committed));
    const keep = useRef(() => {});
    keep.current = () =>
        view.setDraft(explore, field, isSaved(draft) ? null : draft);
    useEffect(() => () => keep.current(), []);
    const [isConfirming, setIsConfirming] = useState(false);
    const update = useUpdateLiveSourceFields({
        projectUuid: view.project.id,
        connectionUuid,
    });
    const canEdit = view.canEditFields(explore);
    const isDirty = !isSaved(draft);
    const charts = field.chartUsage ?? 0;
    const set = (next: Partial<FieldDraft>) => {
        if (!isDirty)
            track({
                name: EventName.SEMANTIC_STUDIO_EDIT_STARTED,
                properties: { projectId: view.project.id, kind: 'field' },
            });
        setDraft({ ...draft, ...next });
        setIsConfirming(false);
    };
    const save = () => {
        // Switching off a field that saved charts use asks first
        if (saved.inUse && !draft.inUse && charts > 0 && !isConfirming) {
            setIsConfirming(true);
            return;
        }
        update.mutate(
            [
                {
                    ...toFieldChange(field.name, draft, saved),
                    exploreName: explore.name,
                },
            ],
            {
                onSuccess: () => {
                    setCommitted(draft);
                    setIsConfirming(false);
                },
            },
        );
    };
    return (
        <>
            {WORDS.map(({ name, key, placeholder }) => (
                <Box key={key} display="contents">
                    <span className={classes.term}>{name}</span>
                    <Textarea
                        variant="unstyled"
                        className={classes.value}
                        aria-label={name}
                        placeholder={placeholder}
                        autosize
                        minRows={1}
                        maxRows={6}
                        readOnly={!canEdit}
                        value={draft[key]}
                        onChange={(event) =>
                            set({ [key]: event.currentTarget.value })
                        }
                    />
                </Box>
            ))}
            <span className={classes.term}>Group</span>
            <TextInput
                variant="unstyled"
                className={classes.value}
                aria-label="Group"
                placeholder="None"
                readOnly={!canEdit}
                value={draft.group}
                onChange={(event) => set({ group: event.currentTarget.value })}
            />
            <span className={classes.term}>In use</span>
            <Switch
                size="xs"
                aria-label="In use"
                disabled={!canEdit}
                checked={draft.inUse}
                onChange={(event) =>
                    set({ inUse: event.currentTarget.checked })
                }
            />
            <span />
            <Box className={classes.detailActions}>
                {!canEdit ? (
                    <Text fz="xs" c="dimmed">
                        Only project admins can edit live source fields
                    </Text>
                ) : isDirty ? (
                    <>
                        <Anchor
                            component="button"
                            fw={500}
                            disabled={update.isLoading}
                            onClick={save}
                        >
                            {isConfirming ? 'Switch off anyway' : 'Save'}
                        </Anchor>
                        <Anchor
                            component="button"
                            c="dimmed"
                            onClick={() => {
                                setDraft(committed ?? saved);
                                setIsConfirming(false);
                            }}
                        >
                            Discard
                        </Anchor>
                        {isConfirming ? (
                            <Text fz="xs" c="orange">
                                {charts === 1
                                    ? '1 chart uses this field and will break.'
                                    : `${charts} charts use this field and will break.`}
                            </Text>
                        ) : null}
                    </>
                ) : (
                    actions
                )}
            </Box>
        </>
    );
};
