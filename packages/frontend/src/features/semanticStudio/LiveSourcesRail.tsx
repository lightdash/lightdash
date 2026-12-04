import { Box, Text } from '@mantine/core';
import { IconChevronRight } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import TruncatedText from '../../components/common/TruncatedText';
import { nodeKey, type Explore, type TreeNode } from './model';
import { KindIcon, NodeIcon } from './shared';
import { useAddSource } from './useAddSource';
import { type ViewModel } from './useSemanticStudio';
import classes from './Workspace.module.css';

/**
 * Live sources: an entry for their page, then each integration at the top
 * level, opening onto its models, the explores in use.
 */
export const LiveSourcesRail: FC<{
    node: TreeNode;
    view: ViewModel;
    /** The explore whose page is open. */
    openExplore: string | null;
    isOpen: (key: string, byDefault: boolean) => boolean;
    onToggle: (key: string, isOpen: boolean) => void;
    onOpenExplore: (explore: Explore) => void;
}> = ({ node, view, openExplore, isOpen, onToggle, onOpenExplore }) => {
    const { project } = view;
    const openSource = openExplore
        ? project.explores.find(({ id }) => id === openExplore)?.sourceId
        : undefined;
    const sources = project.sources
        .filter(({ kind }) => kind === 'live')
        .map((source) => ({
            source,
            explores: project.explores
                .filter(({ sourceId }) => sourceId === source.id)
                .sort((a, b) => a.label.localeCompare(b.label)),
        }))
        .filter(({ explores }) => explores.length > 0)
        .sort((a, b) => a.source.name.localeCompare(b.source.name));
    return (
        <>
            <button
                type="button"
                className={classes.row}
                data-selected={view.selectedKey === node.key}
                onClick={() => view.select(node.ref)}
            >
                <NodeIcon project={project} nodeRef={node.ref} size={14} />
                <Text truncate inherit fw={500} flex={1}>
                    {node.label}
                </Text>
                <Text fz={11} c="dimmed">
                    {node.exploreCount}
                </Text>
            </button>
            {sources.map(({ source, explores }) => {
                const ref = { type: 'source' as const, sourceId: source.id };
                const key = nodeKey(ref);
                const isSourceOpen = isOpen(key, openSource === source.id);
                return (
                    <Box key={source.id}>
                        <button
                            type="button"
                            className={classes.row}
                            aria-expanded={isSourceOpen}
                            data-selected={view.selectedKey === key}
                            onClick={() => {
                                // A row selects its page, and once selected, opens and closes
                                if (view.selectedKey === key)
                                    onToggle(key, !isSourceOpen);
                                else {
                                    view.select(ref);
                                    if (!isSourceOpen) onToggle(key, true);
                                }
                            }}
                        >
                            <MantineIcon
                                icon={IconChevronRight}
                                size={12}
                                color="dimmed"
                                className={classes.chevron}
                            />
                            <NodeIcon
                                project={project}
                                nodeRef={ref}
                                size={14}
                            />
                            <TruncatedText
                                fz={13}
                                fw={500}
                                maxWidth="100%"
                                inherit
                                miw={0}
                            >
                                {source.name}
                            </TruncatedText>
                            <Text fz={11} c="dimmed" ml="auto">
                                {explores.length}
                            </Text>
                        </button>
                        {(isSourceOpen ? explores : []).map((explore) => (
                            <button
                                key={explore.id}
                                type="button"
                                className={classes.row}
                                data-depth={1}
                                data-selected={explore.id === openExplore}
                                onClick={() => onOpenExplore(explore)}
                            >
                                <NodeIcon
                                    project={project}
                                    nodeRef={{
                                        type: 'explore',
                                        exploreId: explore.id,
                                    }}
                                    size={14}
                                />
                                <TruncatedText
                                    fz={13}
                                    maxWidth="100%"
                                    inherit
                                    miw={0}
                                >
                                    {explore.label}
                                </TruncatedText>
                            </button>
                        ))}
                    </Box>
                );
            })}
        </>
    );
};

/** With no live source yet, the entry opens their page, which offers the integrations. */
export const LiveSourcesAddEntry: FC<{ view: ViewModel }> = ({ view }) => {
    const { options } = useAddSource(view, 'live');
    if (options.length === 0) return null;
    const ref = { type: 'kind' as const, kind: 'live' as const };
    return (
        <button
            type="button"
            className={classes.row}
            data-selected={view.selectedKey === nodeKey(ref)}
            onClick={() => view.select(ref)}
        >
            <KindIcon kind="live" size={14} />
            <Text truncate inherit fw={500} flex={1}>
                Live sources
            </Text>
        </button>
    );
};
