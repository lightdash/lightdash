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
import { type FC, type ReactNode } from 'react';
import MantineIcon from '../common/MantineIcon';
import DbtLogo from './ProjectConnectFlow/Assets/dbt.svg';
import classes from './SourceTypeChooser.module.css';

const NOT_AVAILABLE = 'Not available for extra sources yet';

const SOURCE_TYPES: {
    type: DbtProjectType;
    label: string;
    hint: string;
    available: boolean;
    icon: ReactNode;
}[] = [
    {
        type: DbtProjectType.GITHUB,
        label: 'GitHub',
        hint: 'Sign in or use a token',
        available: true,
        icon: <MantineIcon icon={IconBrandGithub} size={18} />,
    },
    {
        type: DbtProjectType.BITBUCKET,
        label: 'Bitbucket',
        hint: 'Username and app password',
        available: true,
        icon: <MantineIcon icon={IconBrandBitbucket} size={18} />,
    },
    {
        type: DbtProjectType.GITLAB,
        label: 'GitLab',
        hint: NOT_AVAILABLE,
        available: false,
        icon: <MantineIcon icon={IconBrandGitlab} size={18} />,
    },
    {
        type: DbtProjectType.AZURE_DEVOPS,
        label: 'Azure DevOps',
        hint: NOT_AVAILABLE,
        available: false,
        icon: <MantineIcon icon={IconBrandAzure} size={18} />,
    },
    {
        type: DbtProjectType.DBT_CLOUD_IDE,
        label: 'dbt Cloud',
        hint: NOT_AVAILABLE,
        available: false,
        icon: <Image src={DbtLogo} alt="" w={18} h={18} />,
    },
];

export const SourceTypeChooser: FC<{
    onChoose: (type: DbtProjectType) => void;
}> = ({ onChoose }) => (
    <Stack gap="sm" className={classes.chooser}>
        <Text fw={600} ta="center">
            Where is this dbt project?
        </Text>
        <div
            className={classes.grid}
            role="group"
            aria-label="Where is this dbt project?"
        >
            {SOURCE_TYPES.map((source) => (
                <UnstyledButton
                    key={source.type}
                    className={classes.tile}
                    disabled={!source.available}
                    onClick={() => onChoose(source.type)}
                >
                    <span className={classes.icon}>{source.icon}</span>
                    <span className={classes.text}>
                        <Text component="span" size="sm" fw={500}>
                            {source.label}
                        </Text>
                        <Text component="span" size="xs" c="dimmed">
                            {source.hint}
                        </Text>
                    </span>
                </UnstyledButton>
            ))}
        </div>
    </Stack>
);

export const ChosenSourceType: FC<{
    type: DbtProjectType;
    onChange: () => void;
}> = ({ type, onChange }) => {
    const source = SOURCE_TYPES.find((option) => option.type === type);
    if (!source) return null;
    return (
        <Group gap="xs">
            <span className={classes.icon}>{source.icon}</span>
            <Text size="sm" fw={600}>
                {source.label}
            </Text>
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
