import { DbtProjectType } from '@lightdash/common';
import {
    Anchor,
    Group,
    Image,
    Stack,
    Text,
    UnstyledButton,
    VisuallyHidden,
} from '@mantine/core';
import {
    IconBrandAzure,
    IconBrandBitbucket,
    IconBrandGithub,
    IconBrandGitlab,
    IconFolder,
    IconTerminal2,
} from '@tabler/icons-react';
import {
    useEffect,
    useId,
    useRef,
    useState,
    type FC,
    type ReactNode,
} from 'react';
import LightdashLogo from '../../svgs/logo-icon.svg';
import MantineIcon from '../common/MantineIcon';
import { focusFirstControl } from './focusFirstControl';
import DbtLogo from './ProjectConnectFlow/Assets/dbt.svg';
import classes from './SourceTypeChooser.module.css';

const NOT_AVAILABLE = 'Not available for extra sources yet';

export type SourceFormat = 'dbt' | 'lightdash';

const SOURCE_FORMATS: {
    format: SourceFormat;
    label: string;
    icon: ReactNode;
}[] = [
    {
        format: 'dbt',
        label: 'dbt',
        icon: <Image src={DbtLogo} alt="" w={18} h={18} />,
    },
    {
        format: 'lightdash',
        label: 'Lightdash YAML',
        icon: <Image src={LightdashLogo} alt="" w={18} h={18} />,
    },
];

const SOURCE_FORMAT_LABELS: Record<SourceFormat, string> = {
    dbt: 'dbt',
    lightdash: 'Lightdash YAML',
};

type PlaceOpening = 'always' | 'allPlaces' | 'localDbt' | 'cli';

const SOURCE_TYPES: {
    type: DbtProjectType;
    label: string;
    hint: string;
    opening: PlaceOpening;
    lightdashYaml: boolean;
    icon: ReactNode;
}[] = [
    {
        type: DbtProjectType.GITHUB,
        label: 'GitHub',
        hint: 'Sign in or use a token',
        opening: 'always',
        lightdashYaml: true,
        icon: <MantineIcon icon={IconBrandGithub} size={18} />,
    },
    {
        type: DbtProjectType.BITBUCKET,
        label: 'Bitbucket',
        hint: 'Username and app password',
        opening: 'always',
        lightdashYaml: true,
        icon: <MantineIcon icon={IconBrandBitbucket} size={18} />,
    },
    {
        type: DbtProjectType.GITLAB,
        label: 'GitLab',
        hint: 'Personal access token',
        opening: 'allPlaces',
        lightdashYaml: false,
        icon: <MantineIcon icon={IconBrandGitlab} size={18} />,
    },
    {
        type: DbtProjectType.AZURE_DEVOPS,
        label: 'Azure DevOps',
        hint: 'Personal access token',
        opening: 'allPlaces',
        lightdashYaml: false,
        icon: <MantineIcon icon={IconBrandAzure} size={18} />,
    },
    {
        type: DbtProjectType.DBT_CLOUD_IDE,
        label: 'dbt Cloud',
        hint: 'Service token and environment',
        opening: 'allPlaces',
        lightdashYaml: false,
        icon: <Image src={DbtLogo} alt="" w={18} h={18} />,
    },
    {
        type: DbtProjectType.DBT,
        label: 'Local dbt project',
        hint: 'A folder on the server',
        opening: 'localDbt',
        lightdashYaml: false,
        icon: <MantineIcon icon={IconFolder} size={18} />,
    },
    {
        type: DbtProjectType.NONE,
        label: 'Lightdash CLI',
        hint: 'Deploy with lightdash deploy',
        opening: 'cli',
        lightdashYaml: true,
        icon: <MantineIcon icon={IconTerminal2} size={18} />,
    },
];

const isPlaceShown = (
    opening: PlaceOpening,
    allPlaces: boolean,
    localDbtAllowed: boolean,
) => {
    if (opening === 'localDbt') return allPlaces && localDbtAllowed;
    if (opening === 'cli') return allPlaces;
    return true;
};

const isPlaceOpen = (opening: PlaceOpening, allPlaces: boolean) =>
    opening === 'always' || allPlaces;

const ChooserTile: FC<{
    label: string;
    hint?: string;
    description?: string;
    icon: ReactNode;
    disabled?: boolean;
    selected?: boolean;
    onClick: () => void;
}> = ({
    label,
    hint,
    description,
    icon,
    disabled = false,
    selected,
    onClick,
}) => {
    const descriptionId = useId();
    return (
        <>
            <UnstyledButton
                className={classes.tile}
                disabled={disabled}
                aria-pressed={selected}
                aria-describedby={description ? descriptionId : undefined}
                data-selected={selected || undefined}
                data-compact={hint === undefined || undefined}
                onClick={onClick}
            >
                <span className={classes.icon}>{icon}</span>
                <span className={classes.text}>
                    <Text component="span" size="sm" fw={500}>
                        {label}
                    </Text>
                    {hint === undefined ? null : (
                        <Text component="span" size="xs" c="dimmed">
                            {hint}
                        </Text>
                    )}
                </span>
            </UnstyledButton>
            {description ? (
                <VisuallyHidden id={descriptionId}>
                    {description}
                </VisuallyHidden>
            ) : null}
        </>
    );
};

const FORMAT_QUESTION = 'What kind of project is this?';

const placeQuestion = (format: SourceFormat | null) =>
    format === null
        ? 'Where is this project?'
        : `Where is this ${SOURCE_FORMAT_LABELS[format]} project?`;

const unavailableReason = (format: SourceFormat | null) =>
    format === null
        ? 'Choose a kind of project first.'
        : `Not available for ${SOURCE_FORMAT_LABELS[format]} projects yet.`;

export const SourceTypeChooser: FC<{
    onChoose: (type: DbtProjectType, format: SourceFormat) => void;
    formatFirst?: boolean;
    initialFormat?: SourceFormat | null;
    focusOnMount?: boolean;
    allPlaces?: boolean;
    localDbtAllowed?: boolean;
}> = ({
    onChoose,
    formatFirst = false,
    initialFormat = null,
    focusOnMount = false,
    allPlaces = false,
    localDbtAllowed = false,
}) => {
    const [chosenFormat, setChosenFormat] = useState<SourceFormat | null>(
        formatFirst ? initialFormat : 'dbt',
    );
    const rootRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (focusOnMount) focusFirstControl(rootRef.current);
    }, [focusOnMount]);
    const question = placeQuestion(chosenFormat);
    return (
        <Stack gap="lg" className={classes.chooser} ref={rootRef}>
            {formatFirst ? (
                <Stack gap="sm">
                    <Text component="h3" fw={600} ta="center">
                        {FORMAT_QUESTION}
                    </Text>
                    <div
                        className={classes.grid}
                        role="group"
                        aria-label={FORMAT_QUESTION}
                    >
                        {SOURCE_FORMATS.map((option) => (
                            <ChooserTile
                                key={option.format}
                                label={option.label}
                                icon={option.icon}
                                selected={chosenFormat === option.format}
                                onClick={() => setChosenFormat(option.format)}
                            />
                        ))}
                    </div>
                </Stack>
            ) : null}
            <Stack gap="sm">
                <Text
                    component={formatFirst ? 'h3' : 'p'}
                    fw={600}
                    ta="center"
                    c={chosenFormat === null ? 'dimmed' : undefined}
                >
                    {question}
                </Text>
                <div
                    className={classes.grid}
                    role="group"
                    aria-label={question}
                >
                    {SOURCE_TYPES.filter((source) =>
                        isPlaceShown(
                            source.opening,
                            allPlaces,
                            localDbtAllowed,
                        ),
                    ).map((source) => {
                        const open = isPlaceOpen(source.opening, allPlaces);
                        const fitsFormat =
                            chosenFormat !== 'lightdash' ||
                            source.lightdashYaml;
                        const disabled =
                            chosenFormat === null || !open || !fitsFormat;
                        return (
                            <ChooserTile
                                key={source.type}
                                label={source.label}
                                hint={
                                    formatFirst
                                        ? undefined
                                        : open
                                          ? source.hint
                                          : NOT_AVAILABLE
                                }
                                description={
                                    formatFirst && disabled
                                        ? unavailableReason(chosenFormat)
                                        : undefined
                                }
                                icon={source.icon}
                                disabled={disabled}
                                onClick={() => {
                                    if (chosenFormat !== null)
                                        onChoose(source.type, chosenFormat);
                                }}
                            />
                        );
                    })}
                </div>
            </Stack>
        </Stack>
    );
};

export const ChosenSourceType: FC<{
    type: DbtProjectType;
    format?: SourceFormat;
    onChange: () => void;
}> = ({ type, format, onChange }) => {
    const source = SOURCE_TYPES.find((option) => option.type === type);
    if (!source) return null;
    return (
        <Group gap="xs">
            <span className={classes.icon}>{source.icon}</span>
            <Text size="sm" fw={600}>
                {source.label}
            </Text>
            {format ? (
                <Text size="sm" c="dimmed">
                    {SOURCE_FORMAT_LABELS[format]}
                </Text>
            ) : null}
            <Anchor
                component="button"
                type="button"
                size="sm"
                onClick={onChange}
            >
                Change
            </Anchor>
        </Group>
    );
};
