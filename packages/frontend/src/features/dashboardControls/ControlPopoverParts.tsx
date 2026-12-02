import {
    ActionIcon,
    Button,
    Group,
    Stack,
    Switch,
    Text,
    Tooltip,
    UnstyledButton,
} from '@mantine/core';
import {
    IconArrowLeft,
    IconEye,
    IconInfoCircle,
    IconLayoutGrid,
    IconSettings,
} from '@tabler/icons-react';
import { useId, type FC, type ReactNode, type Ref } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import TruncatedText from '../../components/common/TruncatedText';
import classes from './FilterEditor.module.css';
import { focusOnMount } from './mappingFocus';

// The control popovers' shared pieces

/** A setting's line and its caption, under the label's text. */
const CaptionedSetting: FC<{
    caption: string;
    captionId?: string;
    children: ReactNode;
}> = ({ caption, captionId, children }) => (
    <Stack gap={0}>
        {children}
        <Text
            id={captionId}
            size="xs"
            c="dimmed"
            className={classes.settingCaption}
        >
            {caption}
        </Text>
    </Stack>
);

/** The control's name; for editors, the button that renames it. */
export const RenamableName: FC<{
    name: string;
    nameRef: Ref<HTMLButtonElement>;
    /** Null: plain text. */
    onRename: (() => void) | null;
}> = ({ name, nameRef, onRename }) =>
    onRename === null ? (
        <TruncatedText maxWidth="100%" fw={500} miw={0}>
            {name}
        </TruncatedText>
    ) : (
        // The tooltip also shows a truncated name in full
        <Tooltip
            fz="xs"
            label={`Rename ${name}`}
            events={{ hover: true, focus: true, touch: false }}
            maw={300}
            multiline
        >
            <UnstyledButton
                ref={nameRef}
                fz="md"
                fw={500}
                className={classes.nameButton}
                aria-label={`Rename ${name}`}
                onClick={onRename}
            >
                {name}
            </UnstyledButton>
        </Tooltip>
    );

/** A description as an info icon after the name, its text in a tooltip. */
export const DescriptionInfo: FC<{ description: string }> = ({
    description,
}) => (
    <Tooltip
        fz="xs"
        label={description}
        events={{ hover: true, focus: true, touch: true }}
        multiline
        maw={300}
    >
        <ActionIcon size="xs" aria-label={description}>
            <MantineIcon icon={IconInfoCircle} color="dimmed" />
        </ActionIcon>
    </Tooltip>
);

/** The header's cog: named with the settings' summary, when there is one. */
export const SettingsButton: FC<{
    summary: string | null;
    buttonRef: Ref<HTMLButtonElement>;
    onClick: () => void;
}> = ({ summary, buttonRef, onClick }) => (
    <Tooltip fz="xs" label="Settings">
        <ActionIcon
            ref={buttonRef}
            size="sm"
            ml="auto"
            flex="0 0 auto"
            aria-label={summary === null ? 'Settings' : `Settings: ${summary}`}
            onClick={onClick}
        >
            <MantineIcon icon={IconSettings} size={14} />
        </ActionIcon>
    </Tooltip>
);

/** Back, "Settings" and the control's name on the value header's line; Back takes focus. */
export const SettingsHeader: FC<{ name: string; onBack: () => void }> = ({
    name,
    onBack,
}) => (
    <Group gap="xs" wrap="nowrap" className={classes.editorHeader}>
        <Tooltip fz="xs" label="Back">
            <ActionIcon
                size="sm"
                aria-label="Back"
                ref={focusOnMount}
                onClick={onBack}
            >
                <MantineIcon icon={IconArrowLeft} />
            </ActionIcon>
        </Tooltip>
        <Text fw={600} flex="0 0 auto">
            Settings
        </Text>
        <TruncatedText maxWidth="100%" miw={0} c="dimmed">
            {name}
        </TruncatedText>
    </Group>
);

/** "Show to viewers", with what still happens while hidden. */
export const ShowToViewersSetting: FC<{
    hidden: boolean;
    description: string;
    onChange: (hidden: boolean) => void;
}> = ({ hidden, description, onChange }) => {
    const id = useId();
    return (
        <CaptionedSetting caption={description} captionId={`${id}-description`}>
            <Group justify="space-between" wrap="nowrap">
                <Group gap={6} wrap="nowrap">
                    <MantineIcon icon={IconEye} size="sm" color="ldGray.6" />
                    <Text component="label" htmlFor={id} size="xs" fw={600}>
                        Show to viewers
                    </Text>
                </Group>
                <Switch
                    id={id}
                    size="xs"
                    checked={!hidden}
                    aria-describedby={`${id}-description`}
                    onChange={({ currentTarget }) =>
                        onChange(!currentTarget.checked)
                    }
                />
            </Group>
        </CaptionedSetting>
    );
};

/** The tiles a control reaches; with `onChooseTiles`, a button that maps them. */
export const TilesChip: FC<{
    label: string;
    chooseTiles: string;
    onChooseTiles: (() => void) | null;
}> = ({ label, chooseTiles, onChooseTiles }) =>
    onChooseTiles === null ? (
        <Group gap={6} wrap="nowrap" mih={24}>
            <MantineIcon icon={IconLayoutGrid} size={14} color="dimmed" />
            <Text span fz="xs" c="dimmed">
                {label}
            </Text>
        </Group>
    ) : (
        <Button
            variant="subtle"
            color="gray"
            size="compact-xs"
            mih={24}
            flex="0 0 auto"
            className={classes.edgeAlignedButton}
            aria-label={`${label}. ${chooseTiles}`}
            leftSection={<MantineIcon icon={IconLayoutGrid} size={14} />}
            onClick={onChooseTiles}
        >
            <Text span fz="xs">
                <Text span fz="xs" c="dimmed">
                    {label}
                </Text>
                {` · ${chooseTiles}`}
            </Text>
        </Button>
    );
