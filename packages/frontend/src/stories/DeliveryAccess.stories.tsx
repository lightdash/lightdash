import {
    Accordion,
    ActionIcon,
    Anchor,
    Group,
    Stack,
    Switch,
    Title,
    Tooltip,
} from '@mantine/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { IconInfoCircle, IconLock } from '@tabler/icons-react';
import { useArgs } from 'storybook/preview-api';
import MantineIcon from '../components/common/MantineIcon';

type AccessSettings = {
    allowSubscribe: boolean;
    allowUnsubscribe: boolean;
};

const AccessToggle = ({
    label,
    help,
    checked,
    onChange,
}: {
    label: string;
    help: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}) => (
    <Group justify="space-between" wrap="nowrap">
        <Switch
            label={label}
            checked={checked}
            onChange={(event) => onChange(event.currentTarget.checked)}
        />
        <Tooltip
            label={help}
            multiline
            w={260}
            withArrow
            events={{ hover: true, focus: true, touch: true }}
        >
            <ActionIcon
                variant="subtle"
                color="dimmed"
                aria-label={`More about: ${label}`}
            >
                <MantineIcon icon={IconInfoCircle} />
            </ActionIcon>
        </Tooltip>
    </Group>
);

const meta = {
    title: 'Scheduled Deliveries/Settings',
    parameters: { layout: 'centered' },
    args: { allowSubscribe: false, allowUnsubscribe: false },
} satisfies Meta<AccessSettings>;

export default meta;

export const Access: StoryObj<AccessSettings> = {
    render: function Render() {
        const [{ allowSubscribe, allowUnsubscribe }, updateArgs] =
            useArgs<AccessSettings>();

        return (
            <Stack w={480} maw="calc(100vw - 2rem)">
                <Title order={3}>Delivery settings</Title>
                <Accordion variant="separated" defaultValue="access">
                    <Accordion.Item value="access">
                        <Accordion.Control
                            icon={<MantineIcon icon={IconLock} />}
                        >
                            Access
                        </Accordion.Control>
                        <Accordion.Panel>
                            <Stack gap="md">
                                <AccessToggle
                                    label="Allow users to subscribe with their Lightdash email"
                                    help="Users can add themselves as recipients. Future deliveries go to the email address on their Lightdash account."
                                    checked={allowSubscribe}
                                    onChange={(checked) =>
                                        updateArgs({ allowSubscribe: checked })
                                    }
                                />
                                <AccessToggle
                                    label="Allow users to unsubscribe from this delivery"
                                    help="Recipients can stop future emails from this delivery to their own address. Other recipients continue to receive it."
                                    checked={allowUnsubscribe}
                                    onChange={(checked) =>
                                        updateArgs({
                                            allowUnsubscribe: checked,
                                        })
                                    }
                                />
                                <Anchor
                                    href="https://docs.lightdash.com/explore/create-scheduled-deliveries"
                                    size="sm"
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    Scheduled delivery docs
                                </Anchor>
                            </Stack>
                        </Accordion.Panel>
                    </Accordion.Item>
                </Accordion>
            </Stack>
        );
    },
};
