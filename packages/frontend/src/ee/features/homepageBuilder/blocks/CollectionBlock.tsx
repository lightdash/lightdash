import { subject } from '@casl/ability';
import {
    closestCenter,
    DndContext,
    DragOverlay,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
    type DragEndEvent,
} from '@dnd-kit/core';
import {
    rectSortingStrategy,
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
    assertUnreachable,
    collectionLimitOf,
    collectionSourceOf,
    ContentType,
    contentToResourceViewItem,
    isPersonalCollectionSource,
    MAX_COLLECTION_LIMIT,
    type HomepageCollectionBlock,
    type HomepageCollectionItemRef,
    type HomepageCollectionSource,
    type HomepageContentLayout,
    type SummaryContent,
} from '@lightdash/common';
import {
    Box,
    Button,
    Checkbox,
    Chip,
    Divider,
    Group,
    SegmentedControl,
    Select,
    Skeleton,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import {
    IconLayoutGrid,
    IconPin,
    IconPlus,
    IconSearch,
} from '@tabler/icons-react';
import { useMemo, useRef, useState, type FC, type ReactNode } from 'react';
import { SpaceIcon } from '../../../../components/common/ContentIcons';
import MantineIcon from '../../../../components/common/MantineIcon';
import MantineModal from '../../../../components/common/MantineModal';
import { NumberInput } from '../../../../components/common/NumberInput';
import {
    ContentIcon,
    ResourceIcon,
} from '../../../../components/common/ResourceIcon';
import SpaceSelector from '../../../../components/common/SpaceSelector/SpaceSelector';
import {
    usePinnedItems,
    useReorder,
} from '../../../../hooks/pinning/usePinnedItems';
import { useInfiniteContent } from '../../../../hooks/useContent';
import { useProject } from '../../../../hooks/useProject';
import { useSpaceSummaries } from '../../../../hooks/useSpaces';
import useApp from '../../../../providers/App/useApp';
import { reorderCollectionItems, reorderPinnedItems } from '../configOps';
import layoutClasses from '../homepageLayout.module.css';
import { useCollectionItems } from '../hooks/useCollectionContent';
import { useCollectionSourceContent } from '../hooks/useCollectionSourceContent';
import {
    useHomepageFavorites,
    type HomepageFavorite,
} from '../hooks/useHomepageFavorites';
import { useReportRuntimeEmpty } from '../hooks/useRuntimeEmptyBlocks';
import { BlockHeader } from './BlockShell';
import classes from './blockStyles.module.css';
import { ContentCard } from './ContentCard';
import { ContentLayoutControl } from './ContentLayoutControl';
import { PageGrid, PageGridItem } from './PageGrid';
import { type BlockComponentProps, type BuildComponentProps } from './types';

const toItemRef = (content: SummaryContent): HomepageCollectionItemRef | null =>
    content.contentType === ContentType.COMPOSER_CHART
        ? null
        : { contentType: content.contentType, uuid: content.uuid };

type SortKey = 'name' | 'updated' | 'type';

const sortContent = (
    items: SummaryContent[],
    sort: SortKey,
): SummaryContent[] =>
    [...items].sort((a, b) => {
        switch (sort) {
            case 'name':
                return a.name.localeCompare(b.name);
            case 'updated':
                return (
                    new Date(b.lastUpdatedAt ?? 0).getTime() -
                    new Date(a.lastUpdatedAt ?? 0).getTime()
                );
            case 'type':
                return (
                    a.contentType.localeCompare(b.contentType) ||
                    a.name.localeCompare(b.name)
                );
            default:
                return assertUnreachable(sort, 'Unknown collection sort');
        }
    });

const PAGE_SIZE = 50;

const ContentRow: FC<{
    content: SummaryContent;
    checked: boolean;
    onToggle: () => void;
}> = ({ content, checked, onToggle }) => (
    <Group
        gap="sm"
        wrap="nowrap"
        className={classes.pickerRow}
        onClick={onToggle}
    >
        <Checkbox size="xs" checked={checked} readOnly />
        <ResourceIcon item={contentToResourceViewItem(content)} />
        <Text size="sm" truncate flex={1}>
            {content.name}
        </Text>
    </Group>
);

// The space itself as a selectable row — adds the space as a card in the
// collection, so spaces don't need their own picker tab.
const SpaceItselfRow: FC<{
    spaceName: string;
    checked: boolean;
    onToggle: () => void;
}> = ({ spaceName, checked, onToggle }) => (
    <Group
        gap="sm"
        wrap="nowrap"
        className={classes.pickerRow}
        onClick={onToggle}
    >
        <Checkbox size="xs" checked={checked} readOnly />
        <ContentIcon icon={SpaceIcon} color="violet.6" />
        <Text size="sm" truncate flex={1}>
            {spaceName}
        </Text>
        <Text size="xs" c="dimmed">
            Add the space itself
        </Text>
    </Group>
);

// The right pane: the selected space's charts/dashboards, fetched lazily so
// only the open space ever loads (scales to large projects).
const SpaceContent: FC<{
    projectUuid: string;
    space: { uuid: string; name: string };
    selected: Map<string, HomepageCollectionItemRef>;
    onToggleItem: (content: SummaryContent) => void;
    onToggleMany: (items: SummaryContent[]) => void;
    onToggleSpace: (spaceUuid: string) => void;
}> = ({
    projectUuid,
    space,
    selected,
    onToggleItem,
    onToggleMany,
    onToggleSpace,
}) => {
    const spaceUuid = space.uuid;
    const { data, isFetching, hasNextPage, fetchNextPage, isFetchingNextPage } =
        useInfiniteContent(
            {
                projectUuids: [projectUuid],
                spaceUuids: [spaceUuid],
                contentTypes: [ContentType.CHART, ContentType.DASHBOARD],
                pageSize: PAGE_SIZE,
            },
            { enabled: true, keepPreviousData: true },
        );
    const items = useMemo(
        () =>
            sortContent(
                (data?.pages ?? []).flatMap((page) => page.data),
                'name',
            ),
        [data],
    );

    const selectedCount = items.filter((content) =>
        selected.has(content.uuid),
    ).length;

    return (
        <Stack gap={2}>
            <SpaceItselfRow
                spaceName={space.name}
                checked={selected.has(spaceUuid)}
                onToggle={() => onToggleSpace(spaceUuid)}
            />
            <Divider my={4} />
            {isFetching && items.length === 0 ? (
                <Stack gap={4} p="xs">
                    <Skeleton h={24} />
                    <Skeleton h={24} />
                    <Skeleton h={24} />
                </Stack>
            ) : items.length === 0 ? (
                <Text size="sm" c="dimmed" p="sm">
                    This space has no charts or dashboards.
                </Text>
            ) : (
                <>
                    <Group gap="sm" wrap="nowrap" className={classes.pickerRow}>
                        <Checkbox
                            size="xs"
                            checked={selectedCount === items.length}
                            indeterminate={
                                selectedCount > 0 &&
                                selectedCount < items.length
                            }
                            onChange={() => onToggleMany(items)}
                        />
                        <Text size="xs" c="dimmed" fw={600} tt="uppercase">
                            Select all ({items.length})
                        </Text>
                    </Group>
                    {items.map((content) => (
                        <ContentRow
                            key={content.uuid}
                            content={content}
                            checked={selected.has(content.uuid)}
                            onToggle={() => onToggleItem(content)}
                        />
                    ))}
                    {hasNextPage && (
                        <Button
                            variant="subtle"
                            size="xs"
                            w="fit-content"
                            loading={isFetchingNextPage}
                            onClick={() => void fetchNextPage()}
                        >
                            Load more
                        </Button>
                    )}
                </>
            )}
        </Stack>
    );
};

const SearchContentList: FC<{
    projectUuid: string;
    contentType: ContentType.DATA_APP | ContentType.DOCUMENT;
    placeholder: string;
    emptyLabel: string;
    selected: Map<string, HomepageCollectionItemRef>;
    onToggleItem: (content: SummaryContent) => void;
}> = ({
    projectUuid,
    contentType,
    placeholder,
    emptyLabel,
    selected,
    onToggleItem,
}) => {
    const [search, setSearch] = useState('');
    const [debouncedSearch] = useDebouncedValue(search, 300);
    const { data, isFetching, hasNextPage, fetchNextPage, isFetchingNextPage } =
        useInfiniteContent(
            {
                projectUuids: [projectUuid],
                contentTypes: [contentType],
                dataAppVizsFilter: 'exclude',
                pageSize: PAGE_SIZE,
                search: debouncedSearch || undefined,
            },
            { keepPreviousData: true },
        );
    const items = useMemo(
        () => (data?.pages ?? []).flatMap((page) => page.data),
        [data],
    );

    return (
        <Stack gap="xs" flex={1} miw={0}>
            <TextInput
                size="xs"
                placeholder={placeholder}
                leftSection={<MantineIcon icon={IconSearch} size={14} />}
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
                autoFocus
            />
            <Box flex={1} miw={0} className={classes.pickerScrollList}>
                {isFetching && items.length === 0 ? (
                    <Stack gap={4} p="xs">
                        <Skeleton h={24} />
                        <Skeleton h={24} />
                        <Skeleton h={24} />
                    </Stack>
                ) : items.length === 0 ? (
                    <Text size="sm" c="dimmed" p="sm">
                        {emptyLabel}
                    </Text>
                ) : (
                    <Stack gap={2}>
                        {items.map((content) => (
                            <ContentRow
                                key={content.uuid}
                                content={content}
                                checked={selected.has(content.uuid)}
                                onToggle={() => onToggleItem(content)}
                            />
                        ))}
                        {hasNextPage && (
                            <Button
                                variant="subtle"
                                size="xs"
                                w="fit-content"
                                loading={isFetchingNextPage}
                                onClick={() => void fetchNextPage()}
                            >
                                Load more
                            </Button>
                        )}
                    </Stack>
                )}
            </Box>
        </Stack>
    );
};

type PickerTab = 'content' | 'apps' | 'documents';

const CollectionPicker: FC<{
    projectUuid: string;
    initialSelected: HomepageCollectionItemRef[];
    onApply: (refs: HomepageCollectionItemRef[]) => void;
    /** Hands the modal's Apply button a callback that commits the current
     * selection — the footer lives in MantineModal, outside this component. */
    registerApply: (commit: () => void) => void;
}> = ({ projectUuid, initialSelected, onApply, registerApply }) => {
    const [tab, setTab] = useState<PickerTab>('content');
    const [selectedSpaceUuid, setSelectedSpaceUuid] = useState<string | null>(
        null,
    );
    const [selected, setSelected] = useState<
        Map<string, HomepageCollectionItemRef>
    >(() => new Map(initialSelected.map((ref) => [ref.uuid, ref])));

    // Re-point the parent's apply ref every render so it always commits the
    // latest selection (idempotent, so safe during render — no effect needed).
    registerApply(() => onApply([...selected.values()]));

    const { data: spaces } = useSpaceSummaries(projectUuid, true);
    const selectedSpace = useMemo(() => {
        const match = spaces?.find((space) => space.uuid === selectedSpaceUuid);
        return match ? { uuid: match.uuid, name: match.name } : null;
    }, [spaces, selectedSpaceUuid]);

    const toggleItem = (content: SummaryContent) =>
        setSelected((prev) => {
            const next = new Map(prev);
            const ref = toItemRef(content);
            if (next.has(content.uuid)) next.delete(content.uuid);
            else if (ref) next.set(content.uuid, ref);
            return next;
        });

    const toggleSpace = (spaceUuid: string) =>
        setSelected((prev) => {
            const next = new Map(prev);
            if (next.has(spaceUuid)) next.delete(spaceUuid);
            else
                next.set(spaceUuid, {
                    contentType: ContentType.SPACE,
                    uuid: spaceUuid,
                });
            return next;
        });

    const toggleMany = (items: SummaryContent[]) =>
        setSelected((prev) => {
            const next = new Map(prev);
            const allSelected = items.every((content) =>
                next.has(content.uuid),
            );
            items.forEach((content) => {
                const ref = toItemRef(content);
                if (allSelected) next.delete(content.uuid);
                else if (ref) next.set(content.uuid, ref);
            });
            return next;
        });

    return (
        <Stack gap="sm">
            <Group justify="space-between" gap="sm" wrap="nowrap">
                <SegmentedControl
                    size="xs"
                    value={tab}
                    onChange={(value) => setTab(value as PickerTab)}
                    data={[
                        { label: 'Charts & dashboards', value: 'content' },
                        { label: 'Data apps', value: 'apps' },
                        { label: 'Documents', value: 'documents' },
                    ]}
                />
                <Text size="sm" c="dimmed">
                    {selected.size} selected
                </Text>
            </Group>
            <Box h="min(64vh, 720px)">
                {tab === 'content' && (
                    <Group align="stretch" gap="md" wrap="nowrap" h="100%">
                        <Box w={340} className={classes.pickerScrollList}>
                            <SpaceSelector
                                projectUuid={projectUuid}
                                spaces={spaces}
                                selectedSpaceUuid={selectedSpaceUuid}
                                onSelectSpace={setSelectedSpaceUuid}
                                itemType={undefined}
                                isRootSelectionEnabled={false}
                            />
                        </Box>
                        <Divider orientation="vertical" />
                        <Box
                            flex={1}
                            miw={0}
                            className={classes.pickerScrollList}
                        >
                            {selectedSpace == null ? (
                                <Text size="sm" c="dimmed" p="sm">
                                    Pick a space on the left to add it, or to
                                    see its charts and dashboards.
                                </Text>
                            ) : (
                                <SpaceContent
                                    key={selectedSpace.uuid}
                                    projectUuid={projectUuid}
                                    space={selectedSpace}
                                    selected={selected}
                                    onToggleItem={toggleItem}
                                    onToggleMany={toggleMany}
                                    onToggleSpace={toggleSpace}
                                />
                            )}
                        </Box>
                    </Group>
                )}
                {tab === 'documents' && (
                    <SearchContentList
                        projectUuid={projectUuid}
                        contentType={ContentType.DOCUMENT}
                        placeholder="Search documents..."
                        emptyLabel="No documents found."
                        selected={selected}
                        onToggleItem={toggleItem}
                    />
                )}
                {tab === 'apps' && (
                    <SearchContentList
                        projectUuid={projectUuid}
                        contentType={ContentType.DATA_APP}
                        placeholder="Search data apps..."
                        emptyLabel="No data apps found."
                        selected={selected}
                        onToggleItem={toggleItem}
                    />
                )}
            </Box>
        </Stack>
    );
};

const CollectionPickerModal: FC<{
    opened: boolean;
    onClose: () => void;
    projectUuid: string;
    initialSelected: HomepageCollectionItemRef[];
    onApply: (refs: HomepageCollectionItemRef[]) => void;
}> = ({ opened, onClose, projectUuid, initialSelected, onApply }) => {
    // The Apply/Cancel footer is MantineModal's own — it lives outside the
    // remountable picker body, so the picker hands its commit fn up via ref
    // rather than rendering a duplicate footer inline.
    const applyRef = useRef<() => void>(() => {});
    return (
        <MantineModal
            opened={opened}
            onClose={onClose}
            title="Add content"
            icon={IconPlus}
            size="min(92vw, 1280px)"
            confirmLabel="Apply"
            onConfirm={() => {
                applyRef.current();
                onClose();
            }}
        >
            {opened && (
                <CollectionPicker
                    projectUuid={projectUuid}
                    initialSelected={initialSelected}
                    onApply={onApply}
                    registerApply={(fn) => {
                        applyRef.current = fn;
                    }}
                />
            )}
        </MantineModal>
    );
};

const EMPTY_CONFIG: HomepageCollectionBlock['config'] = {
    title: '',
    items: [],
};

const collectionLayoutOf = (
    config: HomepageCollectionBlock['config'],
): HomepageContentLayout => config.layout ?? 'card';

/** The one place a resolved collection turns into pixels — view, dynamic
 * preview, and skeletons all agree on what each layout looks like. Compact
 * mode's geometry (tile columns vs rows) resolves from the block's width. */
const CollectionContentGrid: FC<{
    layout: HomepageContentLayout;
    itemSpan: number | null;
    contents: SummaryContent[];
    projectUuid: string;
    starFor?: (content: SummaryContent) => HomepageFavorite | undefined;
}> = ({ layout, itemSpan, contents, projectUuid, starFor }) => {
    if (layout === 'list') {
        return (
            <div className={classes.resTileGrid}>
                {contents.map((content) => (
                    <ContentCard
                        key={content.uuid}
                        content={content}
                        projectUuid={projectUuid}
                        variant="compact"
                        star={starFor?.(content)}
                    />
                ))}
            </div>
        );
    }
    return (
        <PageGrid itemSpan={itemSpan} elastic>
            {contents.map((content) => (
                <PageGridItem key={content.uuid}>
                    <ContentCard
                        content={content}
                        projectUuid={projectUuid}
                        variant="tile"
                        star={starFor?.(content)}
                    />
                </PageGridItem>
            ))}
        </PageGrid>
    );
};

const SkeletonGrid: FC<{ itemSpan: number | null }> = ({ itemSpan }) => (
    <PageGrid itemSpan={itemSpan} elastic>
        {[0, 1, 2].map((i) => (
            <PageGridItem key={i}>
                <Skeleton h={108} radius="md" />
            </PageGridItem>
        ))}
    </PageGrid>
);

export const CollectionBlockView: FC<BlockComponentProps> = ({
    itemSpan,
    block,
    projectUuid,
}) => {
    const config = block.type === 'collection' ? block.config : EMPTY_CONFIG;
    const { items: contents, isLoading } = useCollectionSourceContent(
        projectUuid,
        config,
    );
    const starFor = useHomepageFavorites(projectUuid);
    // Emptiness of a dynamic source is only knowable once its data lands, so
    // the page is told rather than inferring it from config.
    useReportRuntimeEmpty(block.id, contents.length === 0, isLoading);
    if (block.type !== 'collection') return null;
    // Nothing to show, and nothing on the way: render no header at all. The
    // page drops the row on the next commit.
    if (!isLoading && contents.length === 0) return null;
    return (
        <Stack gap={0}>
            <BlockHeader icon={IconLayoutGrid} title={block.config.title} />
            {isLoading ? (
                <SkeletonGrid itemSpan={itemSpan ?? null} />
            ) : (
                <CollectionContentGrid
                    layout={collectionLayoutOf(config)}
                    itemSpan={itemSpan ?? null}
                    contents={contents}
                    projectUuid={projectUuid}
                    starFor={starFor}
                />
            )}
        </Stack>
    );
};

const SORT_TRANSITION = {
    duration: 180,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
};

// Whole tile is the drag surface: build-mode tiles aren't links, and the 5px
// activation distance keeps the remove button clickable.
const SortableTile: FC<{
    content: SummaryContent;
    projectUuid: string;
    layout: HomepageContentLayout;
    onRemove?: () => void;
}> = ({ content, projectUuid, layout, onRemove }) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: content.uuid, transition: SORT_TRANSITION });
    const wrapperClass =
        layout === 'list'
            ? classes.sortableTile
            : `${classes.sortableTile} ${layoutClasses.pageGridItem}`;
    return (
        <Box
            ref={setNodeRef}
            className={wrapperClass}
            data-dragging={isDragging}
            style={{
                '--tile-drag-transform': CSS.Translate.toString(transform),
                '--tile-drag-transition': transition,
            }}
            {...attributes}
            {...listeners}
            // Keys pressed on the remove button must not pick the tile up.
            onKeyDown={(event) => {
                if (event.target === event.currentTarget)
                    listeners?.onKeyDown?.(event);
            }}
        >
            <ContentCard
                content={content}
                projectUuid={projectUuid}
                variant={layout === 'list' ? 'compact' : 'tile'}
                onRemove={onRemove}
                isSortable
            />
        </Box>
    );
};

const SOURCE_OPTIONS: {
    value: HomepageCollectionSource;
    label: string;
    hint: string;
}[] = [
    {
        value: 'manual',
        label: 'Hand-picked',
        hint: 'Exactly the items you choose.',
    },
    {
        value: 'most-viewed',
        label: 'Most viewed',
        hint: 'What people in this project actually open.',
    },
    {
        value: 'pinned',
        label: 'Pinned',
        hint: "Follows the project's pin list, so new pins appear here.",
    },
    {
        value: 'favorites',
        label: 'Favourites',
        hint: "Each viewer's own favourites.",
    },
    {
        value: 'recently-viewed',
        label: 'Recently viewed',
        hint: "Each viewer's own history.",
    },
    {
        value: 'recently-updated',
        label: 'Recently updated',
        hint: 'Recently changed content. Surfaces churn, not importance.',
    },
    {
        value: 'verified',
        label: 'Verified',
        hint: "This project's admin-verified charts and dashboards.",
    },
];

const CONTENT_TYPE_OPTIONS: {
    value: HomepageCollectionItemRef['contentType'];
    label: string;
}[] = [
    { value: 'dashboard', label: 'Dashboards' },
    { value: 'chart', label: 'Charts' },
    { value: 'data_app', label: 'Apps' },
    { value: 'space', label: 'Spaces' },
    { value: 'document', label: 'Documents' },
];

const CollectionSourceControls: FC<{
    config: HomepageCollectionBlock['config'];
    onChange: (config: HomepageCollectionBlock['config']) => void;
    canReorderPins: boolean;
}> = ({ config, onChange, canReorderPins }) => {
    const source = collectionSourceOf(config);
    const sourceHint = SOURCE_OPTIONS.find((o) => o.value === source)?.hint;
    const hint =
        source === 'pinned' && canReorderPins
            ? `${sourceHint} Drag to reorder; changes save right away.`
            : sourceHint;
    return (
        <Stack gap={8}>
            <Group gap="md" align="center">
                <Group gap={8} wrap="nowrap">
                    <Text size="xs" c="dimmed">
                        Items
                    </Text>
                    <Select
                        size="xs"
                        aria-label="Items"
                        w={170}
                        data={SOURCE_OPTIONS.map(({ value, label }) => ({
                            value,
                            label,
                        }))}
                        value={source}
                        allowDeselect={false}
                        onChange={(next) =>
                            next &&
                            onChange({
                                ...config,
                                source: next as HomepageCollectionSource,
                            })
                        }
                    />
                </Group>
                <Group gap={8} wrap="nowrap">
                    <Text size="xs" c="dimmed">
                        Show at most
                    </Text>
                    <NumberInput
                        size="xs"
                        aria-label="Show at most"
                        w={64}
                        min={1}
                        max={MAX_COLLECTION_LIMIT}
                        value={collectionLimitOf(config)}
                        onNumberChange={(limit) =>
                            onChange({ ...config, limit })
                        }
                    />
                </Group>
                <Group gap={6}>
                    {source !== 'manual' && (
                        <Chip.Group
                            multiple
                            value={config.contentTypes ?? []}
                            onChange={(next) =>
                                onChange({
                                    ...config,
                                    contentTypes: next.length
                                        ? (next as HomepageCollectionItemRef['contentType'][])
                                        : undefined,
                                })
                            }
                        >
                            {CONTENT_TYPE_OPTIONS.map(({ value, label }) => (
                                <Chip
                                    key={value}
                                    value={value}
                                    size="xs"
                                    variant="outline"
                                >
                                    {label}
                                </Chip>
                            ))}
                        </Chip.Group>
                    )}
                    {source !== 'manual' && source !== 'verified' && (
                        <Divider orientation="vertical" mx={2} />
                    )}
                    {source !== 'verified' && (
                        <Chip
                            size="xs"
                            variant="outline"
                            color="green"
                            checked={config.verifiedOnly === true}
                            onChange={(checked) =>
                                onChange({ ...config, verifiedOnly: checked })
                            }
                        >
                            Verified only
                        </Chip>
                    )}
                </Group>
            </Group>
            {hint && (
                <Text size="xs" c="dimmed">
                    {hint}
                </Text>
            )}
        </Stack>
    );
};

const SortableContentGrid: FC<{
    layout: HomepageContentLayout;
    itemSpan: number | null;
    contents: SummaryContent[];
    projectUuid: string;
    onMove: (activeUuid: string, overUuid: string) => void;
    onRemove?: (uuid: string) => void;
    trailing?: ReactNode;
}> = ({
    layout,
    itemSpan,
    contents,
    projectUuid,
    onMove,
    onRemove,
    trailing,
}) => {
    const [activeId, setActiveId] = useState<string | null>(null);
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        }),
    );
    const activeContent = contents.find((content) => content.uuid === activeId);
    const tiles = contents.map((content) => (
        <SortableTile
            key={content.uuid}
            content={content}
            projectUuid={projectUuid}
            layout={layout}
            onRemove={onRemove ? () => onRemove(content.uuid) : undefined}
        />
    ));
    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={({ active }) => setActiveId(String(active.id))}
            onDragCancel={() => setActiveId(null)}
            onDragEnd={({ active, over }: DragEndEvent) => {
                setActiveId(null);
                if (over && active.id !== over.id)
                    onMove(String(active.id), String(over.id));
            }}
        >
            <SortableContext
                items={contents.map((content) => content.uuid)}
                strategy={rectSortingStrategy}
            >
                {layout === 'list' ? (
                    <div className={classes.resTileGrid}>
                        {tiles}
                        {trailing}
                    </div>
                ) : (
                    <PageGrid itemSpan={itemSpan} elastic>
                        {tiles}
                        {trailing && <PageGridItem>{trailing}</PageGridItem>}
                    </PageGrid>
                )}
            </SortableContext>
            <DragOverlay>
                {activeContent ? (
                    <div className={classes.dragOverlay}>
                        <ContentCard
                            content={activeContent}
                            projectUuid={projectUuid}
                            variant={layout === 'list' ? 'compact' : 'tile'}
                            isSortable
                        />
                    </div>
                ) : null}
            </DragOverlay>
        </DndContext>
    );
};

// Pin order is project state, not homepage draft state, so a drop saves at once.
const useCanManagePins = (projectUuid: string): boolean => {
    const { user } = useApp();
    return (
        user.data?.ability?.can(
            'manage',
            subject('PinnedItems', {
                organizationUuid: user.data?.organizationUuid,
                projectUuid,
            }),
        ) ?? false
    );
};

const usePinReorder = (projectUuid: string) => {
    const canManage = useCanManagePins(projectUuid);
    const { data: project } = useProject(projectUuid);
    const { data: pinnedItems, refetch } = usePinnedItems(
        projectUuid,
        project?.pinnedListUuid,
    );
    const { mutate } = useReorder(projectUuid, project?.pinnedListUuid ?? '');
    if (!canManage || !pinnedItems) return null;
    return (activeUuid: string, overUuid: string) =>
        mutate(reorderPinnedItems(pinnedItems, activeUuid, overUuid), {
            // The mutation writes the new order to the cache up front.
            onError: () => void refetch(),
        });
};

// The editor shows what the rule resolves to *for the editing admin*, which is
// the honest preview for project-wide sources. Per-viewer sources say so
// instead of implying everyone sees the admin's favourites.
const DynamicSourcePreview: FC<{
    projectUuid: string;
    config: HomepageCollectionBlock['config'];
    itemSpan: number | null;
}> = ({ projectUuid, config, itemSpan }) => {
    const { items, isLoading } = useCollectionSourceContent(
        projectUuid,
        config,
    );
    const source = collectionSourceOf(config);
    const movePin = usePinReorder(projectUuid);
    const onMovePin = source === 'pinned' ? movePin : null;
    if (isLoading) {
        return <SkeletonGrid itemSpan={itemSpan} />;
    }
    return (
        <Stack gap={6}>
            {items.length === 0 ? (
                <div className={classes.dashedEmpty}>
                    Nothing matches this rule yet. The block won't render until
                    it does.
                </div>
            ) : onMovePin ? (
                <SortableContentGrid
                    layout={collectionLayoutOf(config)}
                    itemSpan={itemSpan}
                    contents={items}
                    projectUuid={projectUuid}
                    onMove={onMovePin}
                />
            ) : (
                <CollectionContentGrid
                    layout={collectionLayoutOf(config)}
                    itemSpan={itemSpan}
                    contents={items}
                    projectUuid={projectUuid}
                />
            )}
        </Stack>
    );
};

export const CollectionBlockBuild: FC<BuildComponentProps> = ({
    itemSpan,
    block,
    projectUuid,
    onChange,
}) => {
    const [isPickerOpen, setIsPickerOpen] = useState(false);
    const canManagePins = useCanManagePins(projectUuid);
    const { data: contents } = useCollectionItems(
        projectUuid,
        block.type === 'collection' ? block.config.items : [],
    );
    const { data: project } = useProject(projectUuid);
    const { data: pinnedItems } = usePinnedItems(
        projectUuid,
        project?.pinnedListUuid,
    );
    if (block.type !== 'collection') return null;
    const source = collectionSourceOf(block.config);
    const layout = collectionLayoutOf(block.config);

    const importablePins = (pinnedItems ?? []).map(
        (item): HomepageCollectionItemRef => ({
            contentType: item.type,
            uuid: item.data.uuid,
        }),
    );

    const removeItem = (uuid: string) =>
        onChange({
            ...block,
            config: {
                ...block.config,
                items: block.config.items.filter((item) => item.uuid !== uuid),
            },
        });

    return (
        <Stack gap="sm">
            <BlockHeader
                icon={IconLayoutGrid}
                title={block.config.title}
                pill={
                    isPersonalCollectionSource(source)
                        ? 'Each viewer sees their own'
                        : undefined
                }
                onTitleChange={(title) =>
                    onChange({ ...block, config: { ...block.config, title } })
                }
                actions={
                    <ContentLayoutControl
                        value={layout}
                        onChange={(nextLayout) =>
                            onChange({
                                ...block,
                                config: { ...block.config, layout: nextLayout },
                            })
                        }
                    />
                }
            />
            {source !== 'manual' ? (
                <DynamicSourcePreview
                    projectUuid={projectUuid}
                    config={block.config}
                    itemSpan={itemSpan ?? null}
                />
            ) : (
                <SortableContentGrid
                    layout={layout}
                    itemSpan={itemSpan ?? null}
                    contents={contents ?? []}
                    projectUuid={projectUuid}
                    onRemove={removeItem}
                    onMove={(activeUuid, overUuid) =>
                        onChange({
                            ...block,
                            config: {
                                ...block.config,
                                items: reorderCollectionItems(
                                    block.config.items,
                                    activeUuid,
                                    overUuid,
                                ),
                            },
                        })
                    }
                    trailing={
                        <button
                            type="button"
                            className={classes.addContentTile}
                            onClick={() => setIsPickerOpen(true)}
                        >
                            <MantineIcon icon={IconPlus} size={14} />
                            Add content
                        </button>
                    }
                />
            )}
            {source === 'manual' &&
                block.config.items.length === 0 &&
                importablePins.length > 0 && (
                    <Button
                        variant="subtle"
                        size="xs"
                        w="fit-content"
                        leftSection={<MantineIcon icon={IconPin} />}
                        onClick={() =>
                            onChange({
                                ...block,
                                config: {
                                    ...block.config,
                                    items: importablePins,
                                },
                            })
                        }
                    >
                        Import pinned items
                    </Button>
                )}
            <div className={classes.settingsSection} data-block-settings>
                <CollectionSourceControls
                    config={block.config}
                    onChange={(config) => onChange({ ...block, config })}
                    canReorderPins={canManagePins}
                />
            </div>
            <CollectionPickerModal
                opened={isPickerOpen}
                onClose={() => setIsPickerOpen(false)}
                projectUuid={projectUuid}
                initialSelected={block.config.items}
                onApply={(refs) =>
                    onChange({
                        ...block,
                        config: { ...block.config, items: refs },
                    })
                }
            />
        </Stack>
    );
};
