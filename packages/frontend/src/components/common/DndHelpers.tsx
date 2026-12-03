import { useDroppable } from '@dnd-kit/core';
import { Box } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import classes from './DndHelpers.module.css';

export const DroppableArea: FC<{
    id: string;
    children: ReactNode;
    orderedKeys: string[];
}> = ({ id, children, orderedKeys }) => {
    const { active, isOver, over, setNodeRef } = useDroppable({ id });

    // A thin line in the gap on the side the dragged item would land; none
    // for an item from outside this list (another group, a section capsule)
    let side: 'before' | 'after' | null = null;
    if (isOver && active && over && active.id !== over.id) {
        const oldIndex = orderedKeys.indexOf(String(active.id));
        const newIndex = orderedKeys.indexOf(String(over.id));
        if (oldIndex !== -1 && newIndex < oldIndex) side = 'before';
        else if (oldIndex !== -1 && newIndex > oldIndex) side = 'after';
    }

    return (
        <Box ref={setNodeRef} pos="relative">
            {children}
            {side && <Box className={classes.dropLine} data-side={side} />}
        </Box>
    );
};
