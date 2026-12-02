import { DbtProjectType } from '@lightdash/common';
import {
    Anchor,
    Group,
    Image,
    Stack,
    Text,
    UnstyledButton,
} from '@mantine/core';
import {
    IconBrandAzure,
    IconBrandBitbucket,
    IconBrandGithub,
    IconBrandGitlab,
} from '@tabler/icons-react';
import { useState, type FC, type ReactNode } from 'react';
import LightdashLogo from '../../svgs/logo-icon.svg';
import MantineIcon from '../common/MantineIcon';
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

const SOURCE_TYPES: {
    type: DbtProjectType;
    label: string;
    hint: string;
    available: boolean;
    lightdashYaml: boolean;
    icon: ReactNode;
}[] = [
    {
        type: DbtProjectType.GITHUB,
        label: 'GitHub',
        hint: 'Sign in or use a token',
        available: true,
        lightdashYaml: true,
        icon: <MantineIcon icon={IconBrandGithub} size={18} />,
    },
    {
        type: DbtProjectType.BITBUCKET,
        label: 'Bitbucket',
        hint: 'Username and app password',
        available: true,
        lightdashYaml: true,
        icon: <MantineIcon icon={IconBrandBitbucket} size={18} />,
    },
    {
        type: DbtProjectType.GITLAB,
        label: 'GitLab',
        hint: NOT_AVAILABLE,
        available: false,
        lightdashYaml: false,
        icon: <MantineIcon icon={IconBrandGitlab} size={18} />,
    },
    {
        type: DbtProjectType.AZURE_DEVOPS,
        label: 'Azure DevOps',
        hint: NOT_AVAILABLE,
        available: false,
        lightdashYaml: false,
        icon: <MantineIcon icon={IconBrandAzure} size={18} />,
    },
    {
        type: DbtProjectType.DBT_CLOUD_IDE,
        label: 'dbt Cloud',
        hint: NOT_AVAILABLE,
        available: false,
        lightdashYaml: false,
        icon: <Image src={DbtLogo} alt="" w={18} h={18} />,
    },
];

const ChooserTile: FC<{
    label: string;
    hint?: string;
    icon: ReactNode;
    disabled?: boolean;
    selected?: boolean;
    onClick: () => void;
}> = ({ label, hint, icon, disabled = false, selected, onClick }) => (
    <UnstyledButton
        className={classes.tile}
        disabled={disabled}
        aria-pressed={selected}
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
);

const FORMAT_QUESTION = 'What kind of project is this?';

const placeQuestion = (format: SourceFormat | null) =>
    format === null
        ? 'Where is this project?'
        : `Where is this ${SOURCE_FORMAT_LABELS[format]} project?`;

export const SourceTypeChooser: FC<{
    onChoose: (type: DbtProjectType, format: SourceFormat) => void;
    formatFirst?: boolean;
}> = ({ onChoose, formatFirst = false }) => {
    const [chosenFormat, setChosenFormat] = useState<SourceFormat | null>(
        formatFirst ? null : 'dbt',
    );
    const question = placeQuestion(chosenFormat);
    return (
        <Stack gap="lg" className={classes.chooser}>
            {formatFirst ? (
                <Stack gap="sm">
                    <Text fw={600} ta="center">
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
                    {SOURCE_TYPES.map((source) => {
                        const fitsFormat =
                            chosenFormat !== 'lightdash' ||
                            source.lightdashYaml;
                        return (
                            <ChooserTile
                                key={source.type}
                                label={source.label}
                                hint={formatFirst ? undefined : source.hint}
                                icon={source.icon}
                                disabled={
                                    chosenFormat === null ||
                                    !source.available ||
                                    !fitsFormat
                                }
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
