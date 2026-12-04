import { Box, Button, Group, Text, Title } from '@mantine/core';
import { IconSettings } from '@tabler/icons-react';
import { useContext, useRef, useState, type FC, type MouseEvent } from 'react';
import { Link } from 'react-router';
import MantineIcon from '../../components/common/MantineIcon';
import { useLiveSourceActions } from '../externalConnections/liveSources/liveSourceActions';
import { LiveSourceBetaBadge } from '../externalConnections/liveSources/LiveSourceBetaBadge';
import { LiveSourceRefreshAction } from '../externalConnections/liveSources/LiveSourceRefreshAction';
import { LiveSourceSettings } from '../externalConnections/liveSources/LiveSourceSettings';
import {
    EmptyLiveSources,
    LiveSourceSummary,
    LiveSourcesTable,
} from '../externalConnections/liveSources/LiveSourcesView';
import { useManagedLiveSource } from '../externalConnections/liveSources/useManagedLiveSource';
import {
    ExternalSourceHeaderActions,
    ExternalSourceSummary,
    ExternalSourcesTable,
} from '../externalSources/components/ExternalSourcesView';
import { useExternalSourceActions } from '../externalSources/hooks/externalSourceActions';
import { useManagedExternalSource } from '../externalSources/hooks/useManagedExternalSource';
import { DraftMarksContext } from './draftMarks';
import { LiveExploreRows } from './LiveExploreDetails';
import {
    containerOf,
    findNode,
    pageNodes,
    getExplore,
    getSource,
    nodeKey,
    summaryOf,
    type NodeRef,
    type Source,
    type TreeNode,
    sourceWarehouse,
} from './model';
import { CHANGE_KIND_LABELS } from './modelCode';
import { ModelMark } from './ModelMark';
import { LiveSourceFlow } from './ModelTabs';
import { PageScrollContext, usePageVirtualizer } from './pageScroll';
import { WAREHOUSE_SETTINGS_PATH } from './realProject';
import { SemanticLayerNudge } from './SemanticLayerNudge';
import { NodeIcon } from './shared';
import sharedClasses from './shared.module.css';
import { addPath } from './useAddSource';
import { type ViewModel } from './useSemanticStudio';
import { WarehouseStatusLine } from './WarehouseStatusLine';
import classes from './WorkbenchMainPane.module.css';
import { WorkspaceWarehouse } from './WorkspaceWarehouse';

/** Opens the source's existing settings page; labelled, never a bare gear. */
const SettingsLink: FC<{
    view: ViewModel;
    source: Source;
    variant?: 'button' | 'subtle';
}> = ({ view, source, variant = 'button' }) => {
    if (
        !source.settingsPath ||
        !view.canOpenSettings ||
        !view.permissions[source.kind]
    )
        return null;
    return (
        <Button
            component={Link}
            to={addPath(view, source.settingsPath)}
            size="xs"
            variant={variant === 'subtle' ? 'subtle' : 'default'}
            color={variant === 'subtle' ? 'gray' : undefined}
            className={sharedClasses.pressable}
            leftSection={<MantineIcon icon={IconSettings} size={14} />}
            onClick={(event: MouseEvent) => event.stopPropagation()}
        >
            Settings
        </Button>
    );
};

const CHILD_ROW_HEIGHT = 40;

/** Every child of the selection, virtualised: a folder can hold thousands. */
const ChildrenList: FC<{
    view: ViewModel;
    nodes: TreeNode[];
    onOpen: (node: TreeNode) => void;
}> = ({ view, nodes, onOpen }) => {
    const parentRef = useRef<HTMLDivElement>(null);
    const { kinds } = useContext(DraftMarksContext);
    const virtualizer = usePageVirtualizer(parentRef, {
        count: nodes.length,
        estimateSize: () => CHILD_ROW_HEIGHT,
        overscan: 12,
    });
    // Explores have no contents to count; they show their description,
    // when any has one.
    const exploresOnly = nodes.every(({ ref }) => ref.type === 'explore');
    const descriptionOf = (node: TreeNode) =>
        node.ref.type === 'explore'
            ? summaryOf(
                  getExplore(view.project, node.ref.exploreId).description,
              )
            : '';
    const describe = exploresOnly && nodes.some(descriptionOf);
    return (
        <Box className={classes.table}>
            <Box
                className={classes.childRow}
                data-head
                data-describe={describe}
                data-name-only={exploresOnly && !describe}
            >
                <span>Name</span>
                {describe ? (
                    <span>Description</span>
                ) : exploresOnly ? null : (
                    <span className={classes.alignRight}>Contents</span>
                )}
            </Box>
            <Box ref={parentRef} className={classes.childScroll}>
                <Box
                    className={classes.childInner}
                    h={virtualizer.getTotalSize()}
                >
                    {virtualizer.getVirtualItems().map((item) => {
                        const node = nodes[item.index];
                        const kind =
                            node.ref.type === 'explore'
                                ? kinds.get(node.ref.exploreId)
                                : undefined;
                        return (
                            <Box
                                key={node.key}
                                className={classes.childRow}
                                data-virtual
                                data-describe={describe}
                                data-name-only={exploresOnly && !describe}
                                top={
                                    item.start -
                                    virtualizer.options.scrollMargin
                                }
                                onClick={() => onOpen(node)}
                            >
                                <Group gap={10} wrap="nowrap" miw={0}>
                                    <Box flex="none" display="flex">
                                        <NodeIcon
                                            project={view.project}
                                            nodeRef={node.ref}
                                        />
                                    </Box>
                                    <Text
                                        truncate
                                        className={classes.childLabel}
                                        title={node.label}
                                    >
                                        {node.label}
                                    </Text>
                                    {kind ? (
                                        <Text
                                            className={classes.changeTag}
                                            data-change={kind}
                                        >
                                            {CHANGE_KIND_LABELS[kind]}
                                        </Text>
                                    ) : null}
                                    {node.ref.type === 'explore' ? (
                                        <ModelMark model={node.ref.exploreId} />
                                    ) : null}
                                </Group>
                                {describe ? (
                                    <Text
                                        truncate
                                        className={classes.childDescription}
                                    >
                                        {descriptionOf(node)}
                                    </Text>
                                ) : exploresOnly ? null : (
                                    <Text className={classes.count} ta="right">
                                        {node.ref.type === 'explore'
                                            ? ''
                                            : `${node.exploreCount.toLocaleString()} explore${node.exploreCount === 1 ? '' : 's'}`}
                                    </Text>
                                )}
                            </Box>
                        );
                    })}
                </Box>
            </Box>
        </Box>
    );
};

export const MainPane: FC<{
    view: ViewModel;
    onOpen: (ref: NodeRef | null) => void;
    onOpenNode: (node: TreeNode) => void;
    onBuildModel: (() => void) | null;
}> = ({ view, onOpen, onOpenNode, onBuildModel }) => {
    const [pageScroll, setPageScroll] = useState<HTMLElement | null>(null);
    const selected = view.selected;
    const ref = selected ? containerOf(selected) : null;
    const node = ref ? findNode(view.tree.nodes, nodeKey(ref)) : undefined;
    const nodes = pageNodes(view.project, view.tree, ref);
    // The source whose settings this page links to. Every source of a kind
    // shares one settings page, so a kind links to it too.
    const source =
        ref?.type === 'source' || ref?.type === 'group'
            ? getSource(view.project, ref.sourceId)
            : ref?.type === 'kind'
              ? (view.project.sources.find(({ kind }) => kind === ref.kind) ??
                null)
              : !ref
                ? (view.tree.rootSource ?? null)
                : null;
    // Admins manage live sources here: the list on their kind's page,
    // and each source's usage and controls above its explores and fields.
    const liveActions = useLiveSourceActions();
    const isLiveKindPage = ref?.type === 'kind' && ref.kind === 'live';
    const isLiveSourcesPage = !!liveActions && isLiveKindPage;
    // Everyone else sees the integrations there until a source is added
    const isEmptyLiveSourcesPage =
        isLiveKindPage &&
        !view.project.sources.some(({ kind }) => kind === 'live');
    // A source shows its usage and controls on its own page, never on its
    // explores', however many it has
    const isLiveSourcePage = ref?.type !== 'kind' && ref?.type !== 'explore';
    const liveConnection = useManagedLiveSource(
        view.project.id,
        isLiveSourcePage && source?.kind === 'live'
            ? source.connectionUuid
            : undefined,
    );
    // A source's settings sit below its fields or explores, on one page
    const liveSettings = liveConnection ? (
        <LiveSourceSettings
            key={liveConnection.externalConnectionUuid}
            projectUuid={view.project.id}
            connection={liveConnection}
            reconnect={liveActions?.getReconnect(liveConnection) ?? null}
            onDelete={() => liveActions?.remove(liveConnection)}
        />
    ) : null;
    // External sources likewise: the list on their kind's page, and each
    // file's or sheet's state and controls above its fields.
    const externalActions = useExternalSourceActions();
    const isExternalSourcesPage =
        !!externalActions && ref?.type === 'kind' && ref.kind === 'files';
    const externalSource = useManagedExternalSource(
        view.project.id,
        ref?.type !== 'kind' && source?.kind === 'files'
            ? source.id
            : undefined,
    );
    // The warehouse's own page says what it is and links to its connection
    const isWarehousePage =
        ref?.type !== 'explore' &&
        source?.kind === 'modelled' &&
        !!sourceWarehouse(view.project, source);
    // The workspace's sidebar lists the models, so the warehouse's own page shows what is behind them instead
    const isWarehouseHome = isWarehousePage && ref?.type !== 'group';
    const title =
        node?.label ??
        (isLiveKindPage
            ? 'Live sources'
            : isExternalSourcesPage
              ? 'External sources'
              : ref?.type === 'source' && source
                ? source.name
                : view.project.name);
    return (
        <Box
            className={classes.main}
            data-page-scroll
            data-flat-tables
            data-flat-cards
            ref={setPageScroll}
        >
            <PageScrollContext.Provider value={pageScroll}>
                {/* Stays in view while the page scrolls under it */}
                <Box
                    className={classes.mainTop}
                    data-with-summary={liveConnection ? true : undefined}
                >
                    <Box className={classes.mainHeader}>
                        <Group justify="space-between" wrap="nowrap" gap="md">
                            <Group gap={10} wrap="nowrap" miw={0}>
                                <Title
                                    order={3}
                                    className={classes.title}
                                    title={title}
                                >
                                    {title}
                                </Title>
                                {isLiveKindPage ? (
                                    <LiveSourceBetaBadge />
                                ) : null}
                            </Group>
                            <Group gap={4} wrap="nowrap" flex="none">
                                {liveConnection ? (
                                    <LiveSourceRefreshAction
                                        projectUuid={view.project.id}
                                        connectionUuid={
                                            liveConnection.externalConnectionUuid
                                        }
                                    />
                                ) : null}
                                {externalSource ? (
                                    <ExternalSourceHeaderActions
                                        projectUuid={view.project.id}
                                        source={externalSource}
                                    />
                                ) : null}
                                {source &&
                                ref?.type !== 'explore' &&
                                !isWarehousePage ? (
                                    <SettingsLink
                                        view={view}
                                        source={source}
                                        variant="subtle"
                                    />
                                ) : null}
                            </Group>
                        </Group>
                    </Box>
                    {liveConnection ? (
                        <Box className={classes.mainTopSummary}>
                            <LiveSourceSummary
                                projectUuid={view.project.id}
                                connection={liveConnection}
                            />
                        </Box>
                    ) : null}
                </Box>
                <Box className={classes.mainBody}>
                    {onBuildModel && !ref ? (
                        <SemanticLayerNudge onBuild={onBuildModel} />
                    ) : null}
                    {isWarehousePage ? (
                        <WarehouseStatusLine
                            projectUuid={view.project.id}
                            named={!node}
                            settingsPath={
                                view.canOpenSettings && source?.settingsPath
                                    ? addPath(view, WAREHOUSE_SETTINGS_PATH)
                                    : null
                            }
                        />
                    ) : null}
                    {externalSource ? (
                        <ExternalSourceSummary source={externalSource} />
                    ) : null}
                    {isLiveSourcesPage ? (
                        <LiveSourcesTable
                            projectUuid={view.project.id}
                            onOpen={(connectionUuid) =>
                                onOpen({
                                    type: 'source',
                                    sourceId: connectionUuid,
                                })
                            }
                        />
                    ) : isEmptyLiveSourcesPage ? (
                        <EmptyLiveSources projectUuid={view.project.id} />
                    ) : isExternalSourcesPage ? (
                        <ExternalSourcesTable
                            projectUuid={view.project.id}
                            onOpen={(sourceUuid) =>
                                onOpen({ type: 'source', sourceId: sourceUuid })
                            }
                        />
                    ) : liveConnection && liveSettings ? (
                        <LiveSourceFlow
                            main={
                                <LiveExploreRows
                                    projectUuid={view.project.id}
                                    connectionUuid={
                                        liveConnection.externalConnectionUuid
                                    }
                                    isOpenable={(exploreName) =>
                                        view.project.explores.some(
                                            ({ id }) => id === exploreName,
                                        )
                                    }
                                    onOpen={(exploreName) =>
                                        onOpen({
                                            type: 'explore',
                                            exploreId: exploreName,
                                        })
                                    }
                                />
                            }
                            settings={liveSettings}
                        />
                    ) : isWarehouseHome ? (
                        <WorkspaceWarehouse projectUuid={view.project.id} />
                    ) : nodes.length > 0 ? (
                        <ChildrenList
                            view={view}
                            nodes={nodes}
                            onOpen={onOpenNode}
                        />
                    ) : (
                        liveSettings
                    )}
                </Box>
            </PageScrollContext.Provider>
        </Box>
    );
};
