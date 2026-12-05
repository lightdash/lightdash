import {
    type LiveStorageBrowseItem,
    type LiveStorageSelection,
    type LiveStorageSelectionItem,
} from '@lightdash/common';
import {
    Alert,
    Anchor,
    Breadcrumbs,
    Checkbox,
    CloseButton,
    Group,
    Loader,
    Pill,
    ScrollArea,
    Stack,
    Text,
    TextInput,
    Tooltip,
} from '@mantine/core';
import {
    IconAlertCircle,
    IconFile,
    IconFolder,
    IconSearch,
} from '@tabler/icons-react';
import { useEffect, useMemo, useState, type FC } from 'react';
import MantineIcon from '../../../components/common/MantineIcon';
import MantineModal from '../../../components/common/MantineModal';
import { useLiveStorageBrowse } from '../hooks/useLiveStorageBrowse';
import { formatStorageSize, toggleStorageSelection } from './storageSelection';

type Props = {
    projectUuid: string;
    connectionUuid: string;
    /** The selection to start from: the source's, when editing it. */
    selection: LiveStorageSelection;
    saving?: boolean;
    onClose: () => void;
    onSave: (selection: LiveStorageSelection) => void;
};

type Folder = { id: string | null; name: string };

const ROOT: Folder = { id: null, name: 'All files' };

const ItemRow: FC<{
    item: LiveStorageBrowseItem;
    checked: boolean;
    onToggle: () => void;
    onOpen: () => void;
}> = ({ item, checked, onToggle, onOpen }) => {
    const isFolder = item.kind === 'folder';
    const row = (
        <Group gap="xs" wrap="nowrap" py={4}>
            <Checkbox
                aria-label={`Select ${item.name}`}
                checked={checked}
                disabled={!!item.unsupportedReason}
                onChange={onToggle}
            />
            <MantineIcon
                icon={isFolder ? IconFolder : IconFile}
                color={item.unsupportedReason ? 'ldGray.4' : 'ldGray.6'}
            />
            {isFolder ? (
                <Anchor component="button" fz="sm" onClick={onOpen} truncate>
                    {item.name}
                </Anchor>
            ) : (
                <Text
                    fz="sm"
                    truncate
                    c={item.unsupportedReason ? 'dimmed' : undefined}
                >
                    {item.name}
                </Text>
            )}
            <Text fz="xs" c="dimmed" ml="auto" flex="none">
                {isFolder && checked
                    ? 'Covers files directly in this folder'
                    : item.unsupportedReason
                      ? 'Not supported'
                      : formatStorageSize(item.size)}
            </Text>
        </Group>
    );
    return item.unsupportedReason ? (
        <Tooltip label={item.unsupportedReason} position="top-start">
            <div>{row}</div>
        </Tooltip>
    ) : (
        row
    );
};

/**
 * Picks the files and folders a storage source covers. A folder covers
 * the files directly in it, never its subfolders; picks in several
 * folders add up. Changes apply on the source's next Refresh.
 */
export const StoragePickerModal: FC<Props> = ({
    projectUuid,
    connectionUuid,
    selection,
    saving = false,
    onClose,
    onSave,
}) => {
    const [path, setPath] = useState<Folder[]>([ROOT]);
    const [search, setSearch] = useState('');
    const [picked, setPicked] = useState<LiveStorageSelectionItem[]>(
        selection.items,
    );
    const folder = path[path.length - 1];
    const browse = useLiveStorageBrowse({
        projectUuid,
        connectionUuid,
        parentId: folder.id,
    });
    const items = useMemo(() => {
        const all = browse.data?.pages.flatMap((page) => page.items) ?? [];
        const term = search.trim().toLowerCase();
        return term
            ? all.filter(({ name }) => name.toLowerCase().includes(term))
            : all;
    }, [browse.data, search]);
    const pickedIds = new Set(picked.map(({ id }) => id));
    // Search covers the whole folder: load its remaining pages while searching
    const isSearching = search.trim().length > 0;
    useEffect(() => {
        if (isSearching && browse.hasNextPage && !browse.isFetchingNextPage) {
            void browse.fetchNextPage();
        }
    }, [isSearching, browse]);

    const open = (item: LiveStorageBrowseItem) => {
        setSearch('');
        setPath([...path, { id: item.id, name: item.name }]);
    };

    return (
        <MantineModal
            opened
            onClose={onClose}
            title="Select files"
            size="lg"
            confirmLabel="Save"
            confirmDisabled={picked.length === 0}
            confirmLoading={saving}
            cancelDisabled={saving}
            onConfirm={() => onSave({ items: picked })}
            leftActions={
                <Group gap={4} maw={420}>
                    <Text fz="xs" c="dimmed">
                        Selected ({picked.length})
                    </Text>
                    {picked.map((item) => (
                        <Pill
                            key={item.id}
                            withRemoveButton
                            onRemove={() =>
                                setPicked(toggleStorageSelection(picked, item))
                            }
                        >
                            {item.kind === 'folder'
                                ? `${item.name}/`
                                : item.name}
                        </Pill>
                    ))}
                </Group>
            }
        >
            <Stack gap="sm">
                <Group justify="space-between" wrap="nowrap">
                    <Breadcrumbs separator="›" miw={0}>
                        {path.map((crumb, index) => (
                            <Anchor
                                key={crumb.id ?? 'root'}
                                component="button"
                                fz="sm"
                                onClick={() => {
                                    setSearch('');
                                    setPath(path.slice(0, index + 1));
                                }}
                            >
                                {crumb.name}
                            </Anchor>
                        ))}
                    </Breadcrumbs>
                    <TextInput
                        size="xs"
                        placeholder="Search this folder"
                        leftSection={<MantineIcon icon={IconSearch} />}
                        rightSection={
                            search ? (
                                <CloseButton
                                    size="xs"
                                    aria-label="Clear search"
                                    onClick={() => setSearch('')}
                                />
                            ) : null
                        }
                        value={search}
                        onChange={(event) =>
                            setSearch(event.currentTarget.value)
                        }
                    />
                </Group>
                {browse.isError ? (
                    <Alert
                        color="red"
                        icon={<MantineIcon icon={IconAlertCircle} />}
                    >
                        {browse.error.error.message}
                    </Alert>
                ) : (
                    <ScrollArea.Autosize
                        mah={360}
                        onBottomReached={() => {
                            if (
                                browse.hasNextPage &&
                                !browse.isFetchingNextPage
                            ) {
                                void browse.fetchNextPage();
                            }
                        }}
                    >
                        <Stack gap={0}>
                            {items.map((item) => (
                                <ItemRow
                                    key={item.id}
                                    item={item}
                                    checked={pickedIds.has(item.id)}
                                    onToggle={() =>
                                        setPicked(
                                            toggleStorageSelection(picked, {
                                                id: item.id,
                                                kind: item.kind,
                                                name: item.name,
                                            }),
                                        )
                                    }
                                    onOpen={() => open(item)}
                                />
                            ))}
                            {browse.isLoading || browse.isFetchingNextPage ? (
                                <Loader size="sm" my="xs" />
                            ) : items.length === 0 ? (
                                <Text fz="sm" c="dimmed" py="xs">
                                    {search
                                        ? 'Nothing here matches your search'
                                        : 'This folder is empty'}
                                </Text>
                            ) : null}
                        </Stack>
                    </ScrollArea.Autosize>
                )}
            </Stack>
        </MantineModal>
    );
};
