import {
    DndContext,
    DragOverlay,
    KeyboardCode,
    KeyboardSensor,
    MouseSensor,
    TouchSensor,
    closestCenter,
    defaultDropAnimationSideEffects,
    useSensor,
    useSensors,
    type Announcements,
    type DragEndEvent,
    type DropAnimation,
    type Modifier,
} from '@dnd-kit/core';
import {
    SortableContext,
    arrayMove,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS, isKeyboardEvent } from '@dnd-kit/utilities';
import { getResourceViewItemName, type FavoriteItems } from '@lightdash/common';
import { Box, Text } from '@mantine/core';
import { useHotkeys, useReducedMotion } from '@mantine/hooks';
import { sortBy } from 'es-toolkit/compat';
import { useRef, useState, type FC } from 'react';
import { Link, useNavigate } from 'react-router';
import { useFavoritesOrderMutation } from '../../hooks/favorites/useFavoritesOrderMutation';
import { useIsTruncated } from '../../hooks/useIsTruncated';
import MantineIcon from '../common/MantineIcon';
import {
    getFavoriteItemIcon,
    getFavoriteItemUrl,
} from '../NavBar/favoriteItems';
import classes from './AppSidebar.module.css';
import { SidebarNavLink } from './SidebarNavLink';
import { SidebarSection } from './SidebarSection';
import {
    getFavoriteShortcut,
    toSidebarHotkeyItem,
    type SidebarShortcut,
} from './sidebarShortcuts';

// Enter stays free to open the link, so only space picks a favorite up.
const KEYBOARD_CODES = {
    start: [KeyboardCode.Space],
    cancel: [KeyboardCode.Esc],
    end: [KeyboardCode.Space, KeyboardCode.Enter],
};

const SCREEN_READER_INSTRUCTIONS = {
    draggable:
        'To reorder this favorite, press space to pick it up, use the up and down arrow keys to move it, and press space again to drop it. Press escape to cancel.',
};

const restrictToVerticalAxis: Modifier = ({ transform }) => ({
    ...transform,
    x: 0,
});

const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

const SORT_TRANSITION = { duration: 200, easing: EASE_OUT };

const DROP_ANIMATION: DropAnimation = {
    duration: 200,
    easing: EASE_OUT,
    sideEffects: defaultDropAnimationSideEffects({
        // The row stays hidden until the lifted copy has landed on it.
        styles: { active: { opacity: '0' } },
        className: { dragOverlay: classes.favoriteDropping },
    }),
};

const getKeyboardMoveTransition = (activatorEvent: Event | null) =>
    isKeyboardEvent(activatorEvent) ? `transform 150ms ${EASE_OUT}` : undefined;

const sortByUuids = (favorites: FavoriteItems, uuids: string[]) =>
    sortBy(favorites, (item) => {
        const index = uuids.indexOf(item.data.uuid);
        return index === -1 ? uuids.length : index;
    });

type FavoriteProps = {
    uuid: string;
    name: string;
    to: string;
    icon: ReturnType<typeof getFavoriteItemIcon>;
    isActive: boolean;
    shortcut: SidebarShortcut | null;
};

const SidebarFavorite: FC<FavoriteProps> = ({
    uuid,
    name,
    to,
    icon,
    isActive,
    shortcut,
}) => {
    const { ref, isTruncated } = useIsTruncated<HTMLDivElement>();
    const isMotionReduced = useReducedMotion();
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({
        id: uuid,
        transition: isMotionReduced ? null : SORT_TRANSITION,
    });

    return (
        <SidebarNavLink
            ref={setNodeRef}
            component={Link}
            to={to}
            tooltip={name}
            isTooltipShown={isTruncated && !isDragging}
            isActive={isActive}
            shortcut={shortcut}
            label={
                <Text ref={ref} inherit truncate>
                    {name}
                </Text>
            }
            leftSection={<MantineIcon icon={icon} />}
            className={classes.favorite}
            style={{
                '--favorite-drag-transform': CSS.Translate.toString(transform),
                '--favorite-drag-transition': transition,
            }}
            // The browser's own link drag would end the pointer drag.
            draggable={false}
            data-dragging={isDragging}
            aria-roledescription="sortable"
            aria-describedby={attributes['aria-describedby']}
            {...listeners}
        />
    );
};

type LiftedFavoriteProps = Pick<
    FavoriteProps,
    'name' | 'icon' | 'isActive' | 'shortcut'
>;

/** The copy of a favorite that follows the pointer while it is carried. */
const LiftedFavorite: FC<LiftedFavoriteProps> = ({
    name,
    icon,
    isActive,
    shortcut,
}) => (
    <SidebarNavLink
        component="div"
        tooltip={name}
        isTooltipShown={false}
        isActive={isActive}
        shortcut={shortcut}
        label={
            <Text inherit truncate>
                {name}
            </Text>
        }
        leftSection={<MantineIcon icon={icon} />}
        className={classes.favoriteLifted}
    />
);

type Props = {
    favorites: FavoriteItems | undefined;
    projectUuid: string;
    projectUrlIdentifier: string;
    isSidebarCollapsed: boolean;
    activeFavoriteUuid: string | null;
};

export const SidebarFavorites: FC<Props> = ({
    favorites,
    projectUuid,
    projectUrlIdentifier,
    isSidebarCollapsed,
    activeFavoriteUuid,
}) => {
    // Favorites already there when the list first loads just appear; only
    // the ones starred afterwards open into place.
    const initialFavorites = useRef<Set<string> | null>(null);
    if (favorites && initialFavorites.current === null) {
        initialFavorites.current = new Set(
            favorites.map((item) => item.data.uuid),
        );
    }
    const { mutate: reorderFavorites } = useFavoritesOrderMutation(projectUuid);
    const isMotionReduced = useReducedMotion();
    const [liftedUuid, setLiftedUuid] = useState<string | null>(null);
    // Shown from the moment of the drop, before the saved list catches up.
    const [droppedOrder, setDroppedOrder] = useState<string[] | null>(null);
    const sensors = useSensors(
        // A press that barely moves is still a click on the link.
        useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
        useSensor(TouchSensor, {
            activationConstraint: { delay: 250, tolerance: 5 },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
            keyboardCodes: KEYBOARD_CODES,
        }),
    );
    const navigate = useNavigate();
    const orderedFavorites = droppedOrder
        ? sortByUuids(favorites ?? [], droppedOrder)
        : (favorites ?? []);
    const rows = orderedFavorites.map((item, index) => ({
        item,
        to: getFavoriteItemUrl(projectUuid, projectUrlIdentifier, item),
        shortcut: getFavoriteShortcut(index),
    }));
    useHotkeys(
        rows.flatMap(({ to, shortcut }) =>
            shortcut
                ? [toSidebarHotkeyItem(shortcut, () => void navigate(to))]
                : [],
        ),
    );
    if (rows.length === 0) return null;

    const favoriteUuids = rows.map(({ item }) => item.data.uuid);
    const liftedRow = rows.find(({ item }) => item.data.uuid === liftedUuid);
    const getName = (uuid: string | number) => {
        const row = rows.find(({ item }) => item.data.uuid === uuid);
        return row ? getResourceViewItemName(row.item) : 'favorite';
    };
    const getPosition = (uuid: string | number) =>
        `position ${favoriteUuids.indexOf(String(uuid)) + 1} of ${favoriteUuids.length}`;
    const announcements: Announcements = {
        onDragStart: ({ active }) =>
            `Picked up ${getName(active.id)}, ${getPosition(active.id)}.`,
        onDragOver: ({ active, over }) =>
            over
                ? `${getName(active.id)} moved to ${getPosition(over.id)}.`
                : undefined,
        onDragEnd: ({ active, over }) =>
            over
                ? `${getName(active.id)} dropped at ${getPosition(over.id)}.`
                : `${getName(active.id)} dropped.`,
        onDragCancel: ({ active }) =>
            `Reordering cancelled. ${getName(active.id)} is back at ${getPosition(active.id)}.`,
    };

    const handleDragEnd = ({ active, over }: DragEndEvent) => {
        setLiftedUuid(null);
        if (!over || active.id === over.id) return;
        const reordered = arrayMove(
            orderedFavorites,
            favoriteUuids.indexOf(String(active.id)),
            favoriteUuids.indexOf(String(over.id)),
        );
        setDroppedOrder(reordered.map((item) => item.data.uuid));
        reorderFavorites(reordered, {
            onSettled: () => setDroppedOrder(null),
        });
    };

    return (
        <Box className={classes.favorites}>
            <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                modifiers={[restrictToVerticalAxis]}
                accessibility={{
                    announcements,
                    screenReaderInstructions: SCREEN_READER_INSTRUCTIONS,
                }}
                onDragStart={({ active }) => setLiftedUuid(String(active.id))}
                onDragEnd={handleDragEnd}
                onDragCancel={() => setLiftedUuid(null)}
            >
                <SortableContext
                    items={favoriteUuids}
                    strategy={verticalListSortingStrategy}
                >
                    <SidebarSection
                        sectionKey="favorites"
                        label="Favorites"
                        isSidebarCollapsed={isSidebarCollapsed}
                        items={rows.map(({ item, to, shortcut }) => ({
                            key: item.data.uuid,
                            isActive: item.data.uuid === activeFavoriteUuid,
                            animatesIn:
                                initialFavorites.current?.has(
                                    item.data.uuid,
                                ) === false,
                            element: (
                                <SidebarFavorite
                                    uuid={item.data.uuid}
                                    name={getResourceViewItemName(item)}
                                    to={to}
                                    icon={getFavoriteItemIcon(item)}
                                    isActive={
                                        item.data.uuid === activeFavoriteUuid
                                    }
                                    shortcut={shortcut}
                                />
                            ),
                        }))}
                    />
                </SortableContext>
                <DragOverlay
                    dropAnimation={isMotionReduced ? null : DROP_ANIMATION}
                    transition={
                        isMotionReduced ? undefined : getKeyboardMoveTransition
                    }
                >
                    {liftedRow && (
                        <LiftedFavorite
                            name={getResourceViewItemName(liftedRow.item)}
                            icon={getFavoriteItemIcon(liftedRow.item)}
                            isActive={
                                liftedRow.item.data.uuid === activeFavoriteUuid
                            }
                            shortcut={liftedRow.shortcut}
                        />
                    )}
                </DragOverlay>
            </DndContext>
        </Box>
    );
};
