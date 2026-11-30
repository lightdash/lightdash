import { Box, Portal } from '@mantine/core';
import { useEffect, useState, type FC } from 'react';
import classes from './DesignModeBeacons.module.css';
import { DESIGN_MODE_BUTTON_TOUR_ID } from './steps';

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

/** A dot on a control worth trying; pressing it presses the control. */
const Beacon: FC<{ target: string; label: string }> = ({ target, label }) => {
    const corner = useCorner(target);
    if (!corner) return null;
    return (
        <Portal>
            <Box
                component="button"
                type="button"
                aria-label={label}
                className={classes.beacon}
                onClick={() => pressTarget(target)}
                __vars={{
                    '--beacon-x': `${corner.x}px`,
                    '--beacon-y': `${corner.y}px`,
                }}
            />
        </Portal>
    );
};

/** The first-run hint on the composer menu, where Design Mode is flagged as new. */
export const DesignModeBeacons: FC = () => (
    <Beacon
        target={`[data-tour="${DESIGN_MODE_BUTTON_TOUR_ID}"]`}
        label="Open the menu that holds Design Mode"
    />
);
