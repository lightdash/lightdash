import { interpolateUiString, type SourceQuery } from '@lightdash/common';
import { Badge, Box, Button, Group, Paper, Text } from '@mantine/core';
import {
    useElementSize,
    useWindowEvent,
    type SplitterPaneSize,
} from '@mantine/hooks';
import {
    Background,
    getNodesBounds,
    Handle,
    Position,
    ReactFlow,
    ReactFlowProvider,
    useNodesInitialized,
    useNodesState,
    useReactFlow,
    type EdgeTypes,
    type NodeProps,
    type NodeTypes,
} from '@xyflow/react';
import { clsx } from 'clsx';
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FC,
    type ReactNode,
} from 'react';
import '@xyflow/react/dist/style.css';
import DefaultEdge from '../../../components/common/ReactFlow/DefaultEdge';
import reactFlowStyles from '../../../components/common/ReactFlow/reactFlow.module.css';
import ResizableSplitter from '../../../components/common/ResizableSplitter';
import { useUiStrings } from '../../../ee/providers/Embed/useUiStrings';
import styles from './AiComposerLineage.module.css';
import { ComposerNodeIcon } from './ComposerNodeIcon';
import {
    useComposerNodeRowsLabel,
    useComposerNodeStatusLabel,
} from './composerNodeStatus';
import { NodeStatusIndicator } from './ComposerNodeStatusIndicator';
import {
    groupPipeline,
    type NodeLineage,
    type PipelineLayer,
} from './groupPipeline';
import {
    PipelineNotebook,
    type PipelineNotebookHandle,
    type PipelineNotebookProps,
} from './notebook/PipelineNotebook';
import {
    getFittedGraphShare,
    getPipelineFlowSize,
    GRAPH_FIT_PADDING,
    layoutPipelineFlow,
    toPipelineFlow,
    type PipelineFlowDirection,
    type PipelineFlowNode,
} from './pipelineGraph';
import { useComposerNodeTypeLabel } from './useComposerNodeLiveSource';
import { type ComposerRunNodeStatus } from './useComposerRunNodeStatuses';

type GraphDisplay = {
    selectedNodeId: string | null;
    notebookLineage: NodeLineage | null;
    onFocusNode: (nodeId: string) => void;
    onHoverNode: (nodeId: string | null) => void;
    onClearSelection: () => void;
    nodeStatuses: Readonly<Record<string, ComposerRunNodeStatus>>;
};

const NodeFacts: FC<{
    query: SourceQuery;
    status: ComposerRunNodeStatus | null;
}> = ({ query, status }) => {
    const statusLabel = useComposerNodeStatusLabel();
    const rowsLabel = useComposerNodeRowsLabel();
    if (!status) return null;
    if (status.status !== 'success') {
        return (
            <Group gap={6} wrap="nowrap">
                <NodeStatusIndicator status={status.status} />
                <Text component="span" fz="xs" c="dimmed">
                    {statusLabel(status.status)}
                </Text>
            </Group>
        );
    }
    if (status.totalRowCount === null) return null;
    return (
        <Text component="span" fz="xs" c="dimmed" className={styles.facts}>
            {rowsLabel(query, status.totalRowCount)}
        </Text>
    );
};

const LineageNodeView: FC<NodeProps<PipelineFlowNode>> = ({
    data,
    selected,
    targetPosition = Position.Left,
    sourcePosition = Position.Right,
}) => {
    const getUiString = useUiStrings();
    const typeLabel = useComposerNodeTypeLabel(data.query);
    return (
        <Paper
            component="button"
            type="button"
            className={styles.graphNode}
            data-terminal={data.isTerminal}
            data-dimmed={data.isDimmed}
            data-lineage-role={data.lineageRole ?? undefined}
            data-selected={selected}
            aria-pressed={selected}
            aria-label={interpolateUiString(
                getUiString('aiAgent.composer.lineage.focusNode'),
                { node: data.title },
            )}
            title={data.title}
        >
            <Handle
                type="target"
                position={targetPosition}
                className={styles.handle}
            />
            <Group
                gap="xs"
                wrap="nowrap"
                align="flex-start"
                className={styles.graphNodeHead}
            >
                <Box className={styles.graphNodeIcon}>
                    <ComposerNodeIcon query={data.query} size={14} />
                </Box>
                <Box className={styles.graphNodeText}>
                    <Text
                        component="span"
                        className={styles.graphNodeTitle}
                        lineClamp={2}
                    >
                        {data.title}
                    </Text>
                    <Text component="span" className={styles.graphNodeType}>
                        {typeLabel}
                    </Text>
                </Box>
            </Group>
            {/* Always drawn: nodes are laid out once, so their height must not change. */}
            <Group
                gap="xs"
                wrap="nowrap"
                justify="space-between"
                className={styles.graphNodeFooter}
            >
                <NodeFacts query={data.query} status={data.status} />
                {data.isTerminal && (
                    <Badge size="xs" ml="auto">
                        {getUiString('aiAgent.composer.node.finalResult')}
                    </Badge>
                )}
            </Group>
            <Handle
                type="source"
                position={sourcePosition}
                className={styles.handle}
            />
        </Paper>
    );
};

const nodeTypes: NodeTypes = { pipeline: LineageNodeView };
const edgeTypes: EdgeTypes = { pipeline: DefaultEdge };
// Never enlarge past 100%, so node labels keep their CSS size.
const FIT_VIEW_OPTIONS = { padding: GRAPH_FIT_PADDING, maxZoom: 1 };
const GRAPH_SHARE_BOUNDS = { min: 15, max: 35 };
const DEFAULT_SIZES: SplitterPaneSize[] = [
    GRAPH_SHARE_BOUNDS.max,
    100 - GRAPH_SHARE_BOUNDS.max,
];
const ASIDE_GRAPH_SHARE = 55;
const SIDE_BY_SIDE_GRAPH_SHARE_BOUNDS = { min: 25, max: 50 };
// Clears the focus hint drawn over the graph's top-left corner.
const TOP_ALIGNED_GRAPH_GAP = 48;

/** Graph above the steps, or a graph column beside a steps column. */
export type LineageLayout = 'stacked' | 'sideBySide';

const HANDLE_POSITIONS: Record<
    PipelineFlowDirection,
    { targetPosition: Position; sourcePosition: Position }
> = {
    LR: { targetPosition: Position.Left, sourcePosition: Position.Right },
    TB: { targetPosition: Position.Top, sourcePosition: Position.Bottom },
};

type GraphSize = { width: number; height: number };

const LineageFlow: FC<
    {
        layers: PipelineLayer[];
        direction: PipelineFlowDirection;
        onLayout: (contentSize: GraphSize) => void;
    } & GraphDisplay
> = ({
    layers,
    direction,
    onLayout,
    selectedNodeId,
    notebookLineage,
    onFocusNode,
    onHoverNode,
    onClearSelection,
    nodeStatuses,
}) => {
    const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
    const focusedNodeId = hoveredNodeId ?? selectedNodeId;
    const flow = useMemo(
        () =>
            toPipelineFlow(layers, {
                focusedNodeId,
                notebookLineage,
                nodeStatuses,
            }),
        [layers, focusedNodeId, notebookLineage, nodeStatuses],
    );
    // State holds what React Flow owns (positions, sizes); data comes from props.
    const [nodes, setNodes, onNodesChange] = useNodesState(flow.nodes);
    const renderedNodes = useMemo(() => {
        const dataById = new Map(
            flow.nodes.map((node) => [node.id, node.data]),
        );
        return nodes.map((node) => ({
            ...node,
            ...HANDLE_POSITIONS[direction],
            selected: node.id === selectedNodeId,
            data: dataById.get(node.id) ?? node.data,
        }));
    }, [nodes, flow.nodes, selectedNodeId, direction]);
    const laidOut = useRef(false);
    const initialized = useNodesInitialized();
    const { fitView, getNodes, getViewport, setViewport } =
        useReactFlow<PipelineFlowNode>();
    // A downward graph starts at the top of its column, level with the first step.
    const fitGraph = useCallback(async () => {
        await fitView(FIT_VIEW_OPTIONS);
        if (direction !== 'TB') return;
        const { x, y, zoom } = getViewport();
        const top = getNodesBounds(getNodes()).y;
        // Only ever moves up, so a graph that fills the column keeps its fit.
        await setViewport({
            x,
            y: Math.min(y, TOP_ALIGNED_GRAPH_GAP - top * zoom),
            zoom,
        });
    }, [direction, fitView, getNodes, getViewport, setViewport]);
    const { ref, width, height } = useElementSize();
    const getUiString = useUiStrings();
    const focusedTitle =
        focusedNodeId !== null && flow.nodes.some((node) => node.data.isDimmed)
            ? (flow.nodes.find((node) => node.id === focusedNodeId)?.data
                  .title ?? null)
            : null;

    // Positions need measured sizes, so lay out once React Flow has them.
    useEffect(() => {
        if (!initialized || laidOut.current) return;
        laidOut.current = true;
        const laidOutNodes = layoutPipelineFlow(
            getNodes(),
            flow.edges,
            direction,
        );
        setNodes(laidOutNodes);
        onLayout(getPipelineFlowSize(laidOutNodes));
        requestAnimationFrame(() => void fitGraph());
    }, [
        initialized,
        flow.edges,
        direction,
        setNodes,
        getNodes,
        fitGraph,
        onLayout,
    ]);

    // Wait a frame so React Flow has measured the resized viewport first.
    useEffect(() => {
        if (!laidOut.current) return;
        const frame = requestAnimationFrame(() => void fitGraph());
        return () => cancelAnimationFrame(frame);
    }, [width, height, fitGraph]);

    return (
        <Box
            className={styles.graph}
            ref={ref}
            data-tour="composer-lineage-graph"
        >
            <ReactFlow<PipelineFlowNode>
                proOptions={{ hideAttribution: true }}
                className={clsx(
                    reactFlowStyles.reactFlow,
                    !laidOut.current && styles.flowPending,
                )}
                nodes={renderedNodes}
                edges={flow.edges}
                onNodesChange={onNodesChange}
                onNodeClick={(_, node) => onFocusNode(node.id)}
                onPaneClick={onClearSelection}
                onNodeMouseEnter={(_, node) => {
                    setHoveredNodeId(node.id);
                    onHoverNode(node.id);
                }}
                onNodeMouseLeave={() => {
                    setHoveredNodeId(null);
                    onHoverNode(null);
                }}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                fitView
                fitViewOptions={FIT_VIEW_OPTIONS}
                minZoom={0.25}
                maxZoom={1.5}
                attributionPosition="bottom-right"
                nodesDraggable={false}
                nodesConnectable={false}
                nodesFocusable={false}
                edgesFocusable={false}
                elementsSelectable={false}
                zoomOnScroll={false}
                zoomOnDoubleClick={false}
                preventScrolling={false}
            >
                <Background />
            </ReactFlow>
            {focusedTitle !== null && (
                <Paper className={styles.focusHint}>
                    <Text component="span" fz="xs" c="dimmed" truncate>
                        {interpolateUiString(
                            getUiString('aiAgent.composer.lineage.focusHint'),
                            { node: focusedTitle },
                        )}
                    </Text>
                    {selectedNodeId !== null && (
                        <Button
                            size="compact-xs"
                            variant="subtle"
                            onClick={onClearSelection}
                        >
                            {getUiString('aiAgent.composer.lineage.clearFocus')}
                        </Button>
                    )}
                </Paper>
            )}
        </Box>
    );
};

// Remount provider and flow when the pipeline shape changes, so the React Flow
// store does not carry the previous pipeline's measured nodes into the new one.
const pipelineKey = (layers: PipelineLayer[]) =>
    layers
        .flatMap((layer) => layer.nodes)
        .map((node) => `${node.nodeId}<${node.readNodeIds.join(',')}`)
        .join('|');

type Props = Pick<
    PipelineNotebookProps,
    | 'projectUuid'
    | 'nodeStatuses'
    | 'displayableNodeIds'
    | 'renderNodeResult'
    | 'threadActions'
    | 'initialFocusNodeId'
> & {
    queries: SourceQuery[];
    terminalNodeId: string;
    /** Drawn left of the graph, e.g. the chart the pipeline feeds; the graph pane then takes a fixed, larger share. */
    graphAside: ReactNode | null;
    layout: LineageLayout;
};

// The lineage graph above (or beside) one notebook cell per node; selecting a
// node in either highlights it in both.
export const AiComposerLineage: FC<Props> = ({
    queries,
    terminalNodeId,
    nodeStatuses,
    graphAside,
    layout,
    ...notebookProps
}) => {
    const layers = useMemo(
        () => groupPipeline(queries, terminalNodeId),
        [queries, terminalNodeId],
    );
    const getUiString = useUiStrings();
    const notebookRef = useRef<PipelineNotebookHandle>(null);
    const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
    const [notebookLineage, setNotebookLineage] = useState<NodeLineage | null>(
        null,
    );
    const clearSelection = () => setSelectedNodeId(null);
    const isSideBySide = layout === 'sideBySide';
    // A column beside the steps is tall and narrow, so the graph flows downwards there.
    const direction: PipelineFlowDirection = isSideBySide ? 'TB' : 'LR';
    // Default graph size fits its nodes along the split, capped at the default share.
    const {
        ref: splitRef,
        width: splitWidth,
        height: splitHeight,
    } = useElementSize();
    const [graphContentSize, setGraphContentSize] = useState<GraphSize>({
        width: 0,
        height: 0,
    });
    const fittedShare = isSideBySide
        ? getFittedGraphShare(
              graphContentSize.width,
              splitWidth,
              SIDE_BY_SIDE_GRAPH_SHARE_BOUNDS,
          )
        : getFittedGraphShare(
              graphContentSize.height,
              splitHeight,
              GRAPH_SHARE_BOUNDS,
          );
    const defaultShare = graphAside === null ? fittedShare : ASIDE_GRAPH_SHARE;
    const fittedSizes: SplitterPaneSize[] = [defaultShare, 100 - defaultShare];
    // Follows the fitted default until the user resizes in the current layout.
    const [userSizes, setUserSizes] = useState<{
        layout: LineageLayout;
        sizes: SplitterPaneSize[];
    } | null>(null);
    const sizes = userSizes?.layout === layout ? userSizes.sizes : fittedSizes;
    useWindowEvent('keydown', (event) => {
        if (event.key === 'Escape' && selectedNodeId !== null) {
            // Claims the key so the panel stays expanded.
            event.preventDefault();
            clearSelection();
        }
    });

    const graph = layers.length > 0 && (
        <ReactFlowProvider key={`${direction}:${pipelineKey(layers)}`}>
            <LineageFlow
                layers={layers}
                direction={direction}
                onLayout={setGraphContentSize}
                nodeStatuses={nodeStatuses}
                selectedNodeId={selectedNodeId}
                notebookLineage={notebookLineage}
                onFocusNode={(nodeId) => notebookRef.current?.focusNode(nodeId)}
                onHoverNode={(nodeId) =>
                    nodeId
                        ? notebookRef.current?.showLineage(nodeId)
                        : notebookRef.current?.hideLineage()
                }
                onClearSelection={clearSelection}
            />
        </ReactFlowProvider>
    );

    return (
        <Box ref={splitRef} className={styles.split}>
            <ResizableSplitter
                orientation={isSideBySide ? 'horizontal' : 'vertical'}
                handleLabel={getUiString('aiAgent.composer.lineage.resize')}
                classNames={{ handle: styles.splitHandle }}
                sizes={sizes}
                onSizeChange={(nextSizes) =>
                    setUserSizes({ layout, sizes: nextSizes })
                }
            >
                <ResizableSplitter.Pane
                    id="graph"
                    defaultSize={DEFAULT_SIZES[0]}
                    min={15}
                    className={styles.graphPane}
                >
                    {graphAside === null ? (
                        graph
                    ) : (
                        <Box className={styles.graphWithAside}>
                            <Box className={styles.graphAside}>
                                {graphAside}
                            </Box>
                            <Box className={styles.graphBeside}>{graph}</Box>
                        </Box>
                    )}
                </ResizableSplitter.Pane>
                <ResizableSplitter.Pane
                    id="steps"
                    defaultSize={DEFAULT_SIZES[1]}
                    min={20}
                >
                    <Box
                        className={styles.steps}
                        data-tour="composer-lineage-steps"
                    >
                        <PipelineNotebook
                            ref={notebookRef}
                            nodes={layers.flatMap((layer) => layer.nodes)}
                            nodeStatuses={nodeStatuses}
                            onSelectNode={setSelectedNodeId}
                            onLineageChange={setNotebookLineage}
                            {...notebookProps}
                        />
                    </Box>
                </ResizableSplitter.Pane>
            </ResizableSplitter>
        </Box>
    );
};
