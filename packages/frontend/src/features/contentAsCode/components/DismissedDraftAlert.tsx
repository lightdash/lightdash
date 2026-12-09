import { Alert, Button, Group, Text } from '@mantine/core';
import { IconRestore } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../../components/common/MantineIcon';

type DismissedDraftAlertProps = {
    isReopening: boolean;
    isDiscarding: boolean;
    onReopen: () => void;
    onDiscard: () => void;
};

const DismissedDraftAlert: FC<DismissedDraftAlertProps> = ({
    isReopening,
    isDiscarding,
    onReopen,
    onDiscard,
}) => (
    <Alert
        color="blue"
        icon={<MantineIcon icon={IconRestore} />}
        title="Your dismissed draft is still available"
        mx="md"
        mt="md"
    >
        <Group justify="space-between" wrap="nowrap">
            <Text size="sm">
                Reopen it to continue editing and send it back for review, or
                discard it to keep the published version.
            </Text>
            <Group gap="xs" wrap="nowrap">
                <Button
                    size="xs"
                    variant="subtle"
                    color="gray"
                    loading={isDiscarding}
                    disabled={isReopening}
                    onClick={onDiscard}
                >
                    Discard draft
                </Button>
                <Button
                    size="xs"
                    variant="light"
                    loading={isReopening}
                    disabled={isDiscarding}
                    onClick={onReopen}
                >
                    Reopen draft
                </Button>
            </Group>
        </Group>
    </Alert>
);

export default DismissedDraftAlert;
