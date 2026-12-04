import { Button, Group, Stack, Text } from '@mantine/core';
import { IconCalendarEvent } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import { trackOutsideProvider } from '../../providers/Tracking/trackOutsideProvider';
import { EventName } from '../../types/Events';
import {
    DEMO_BOOK_CALL_URL,
    DEMO_GATED_ACTION_LABELS,
    type DemoGatedAction,
} from './constants';

/** The body of the book-a-call prompt: what's unavailable and where to go. */
export const DemoBookCallPrompt: FC<{
    action: DemoGatedAction | null;
    onClose: () => void;
}> = ({ action, onClose }) => (
    <Stack gap="lg">
        <Text size="sm">
            {action ? DEMO_GATED_ACTION_LABELS[action] : 'This'} isn&apos;t
            available in this public demo. Book a call with the Lightdash team
            to try it on your own data.
        </Text>
        <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={onClose}>
                Not now
            </Button>
            <Button
                component="a"
                href={DEMO_BOOK_CALL_URL}
                target="_blank"
                rel="noopener noreferrer"
                leftSection={<MantineIcon icon={IconCalendarEvent} />}
                onClick={() => {
                    trackOutsideProvider({
                        name: EventName.DEMO_BOOK_CALL_CLICKED,
                        properties: { action, path: window.location.pathname },
                    });
                    onClose();
                }}
                data-testid="DemoBookCallPrompt/BookCall"
            >
                Book a call
            </Button>
        </Group>
    </Stack>
);
