import { Box, Button, Group, HoverCard, Portal, Text } from '@mantine/core';
import { useEffect, useState, type FC } from 'react';
import classes from './DesignModeBeacons.module.css';
import { DESIGN_MODE_BUTTON_TOUR_ID } from './steps';
import { AI_PANEL_BUTTON_TOUR_ID } from './tourStorage';

const MEASURE_EVERY_MS = 250;

type Corner = { x: number; y: number };

const findTarget = (selector: string): HTMLElement | undefined =>
    [...document.querySelectorAll<HTMLElement>(selector)].find((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
    });

// A target showing its own menu needs no pointer, and the card would cover it.
const isOpen = (element: HTMLElement): boolean =>
    element.getAttribute('aria-expanded') === 'true';

/** Where a beacon goes on the first visible element matching `selector`. */
const useCorner = (selector: string): Corner | null => {
    const [corner, setCorner] = useState<Corner | null>(null);
    useEffect(() => {
        const measure = () => {
            const found = findTarget(selector);
            const rect =
                found && !isOpen(found) ? found.getBoundingClientRect() : null;
            const next = rect ? { x: rect.right - 3, y: rect.top + 3 } : null;
            setCorner((last) =>
                last?.x === next?.x && last?.y === next?.y ? last : next,
            );
        };
        measure();
        // Panels slide and menus open without any event a listener could use.
        const timer = window.setInterval(measure, MEASURE_EVERY_MS);
        return () => window.clearInterval(timer);
    }, [selector]);
    return corner;
};

// A beacon covers part of its target, so pressing it presses the target.
const pressTarget = (selector: string) => findTarget(selector)?.click();

type Card = { title: string; body: string; onDismiss: () => void };

const Beacon: FC<{
    target: string;
    label: string;
    size: 'sm' | 'md';
    /** Shown while the beacon is pointed at; null for a beacon that only marks the spot. */
    card: Card | null;
}> = ({ target, label, size, card }) => {
    const corner = useCorner(target);
    if (!corner) return null;
    const dot = (
        <Box
            component="button"
            type="button"
            aria-label={label}
            className={classes.beacon}
            data-size={size}
            onClick={() => pressTarget(target)}
            __vars={{
                '--beacon-x': `${corner.x}px`,
                '--beacon-y': `${corner.y}px`,
            }}
        />
    );
    if (!card) return <Portal>{dot}</Portal>;
    return (
        <Portal>
            <HoverCard
                width={260}
                position="top"
                shadow="md"
                openDelay={80}
                closeDelay={160}
                zIndex="var(--ld-z-tour-card)"
            >
                <HoverCard.Target>{dot}</HoverCard.Target>
                <HoverCard.Dropdown>
                    <Text size="sm" fw={600}>
                        {card.title}
                    </Text>
                    <Text size="xs" c="dimmed" mt={4}>
                        {card.body}
                    </Text>
                    <Group justify="flex-end" mt="xs">
                        <Button
                            size="compact-xs"
                            variant="subtle"
                            color="gray"
                            onClick={card.onDismiss}
                        >
                            Got it
                        </Button>
                    </Group>
                </HoverCard.Dropdown>
            </HoverCard>
        </Portal>
    );
};

/**
 * First-run hints for Design Mode beside the AI panel: a beacon on the button
 * that opens the panel, then a small one on the composer menu, where the
 * switch is flagged as new. The page stays usable throughout.
 */
export const DesignModeBeacons: FC<{
    isPanelOpen: boolean;
    onDismiss: () => void;
}> = ({ isPanelOpen, onDismiss }) =>
    isPanelOpen ? (
        <Beacon
            target={`[data-tour="${DESIGN_MODE_BUTTON_TOUR_ID}"]`}
            label="Open the menu that holds Design Mode"
            size="sm"
            card={null}
        />
    ) : (
        <Beacon
            target={`[data-tour="${AI_PANEL_BUTTON_TOUR_ID}"]`}
            label="Design Mode is in the AI panel"
            size="md"
            card={{
                title: 'Design Mode is in the AI panel',
                body: 'Open the panel to mark parts of this dashboard and ask about them.',
                onDismiss,
            }}
        />
    );
