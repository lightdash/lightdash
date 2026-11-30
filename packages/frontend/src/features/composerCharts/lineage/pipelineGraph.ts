import Dagre from '@dagrejs/dagre';
import { type SourceQuery } from '@lightdash/common';
import type { Edge, Node } from '@xyflow/react';
import {
    type NodeLineage,
    type PipelineLayer,
    type PipelineNode,
} from './groupPipeline';
import { type ComposerRunNodeStatus } from './useComposerRunNodeStatuses';

type PipelineFlowNodeData = {
    title: string;
    query: SourceQuery;
    isTerminal: boolean;
    /** Another node is focused and this one is outside its lineage. */
    isDimmed: boolean;
    /** Its place in the lineage the notebook draws. */
    lineageRole: 'hovered' | 'related' | null;
    status: ComposerRunNodeStatus | null;
};

export type PipelineFlowNode = Node<PipelineFlowNodeData, 'pipeline'>;

/** Left to right beside a chart or above the steps; top to bottom in a column beside them. */
export type PipelineFlowDirection = 'LR' | 'TB';

/** Global so the flow's stylesheet can target it; edges take no CSS module class. */
const EDGE_ACTIVE_CLASS = 'lineage-edge-active';

const RANK_GAP = 36;
const NODE_GAP = 16;

const walk = (
    startId: string,
    next: (nodeId: string) => readonly string[],
): Set<string> => {
    const seen = new Set<string>();
    const stack = [...next(startId)];
    while (stack.length > 0) {
        const id = stack.pop()!;
        if (seen.has(id)) continue;
        seen.add(id);
        stack.push(...next(id));
    }
    return seen;
};

/** Every node the given one reads, directly or through other nodes. */
const getUpstreamNodeIds = (
    pipelineNodes: readonly PipelineNode[],
    nodeId: string,
): Set<string> => {
    const readsById = new Map(
        pipelineNodes.map((node) => [node.nodeId, node.readNodeIds]),
    );
    return walk(nodeId, (id) => readsById.get(id) ?? []);
};

/** The focused node plus every node upstream and downstream of it. */
const getLineageNodeIds = (
    pipelineNodes: readonly PipelineNode[],
    focusedNodeId: string,
): Set<string> => {
    const ancestors = getUpstreamNodeIds(pipelineNodes, focusedNodeId);
    const descendants = walk(focusedNodeId, (id) =>
        pipelineNodes
            .filter((node) => node.readNodeIds.includes(id))
            .map((node) => node.nodeId),
    );
    return new Set([focusedNodeId, ...ancestors, ...descendants]);
};

/** One flow node per pipeline node, one edge per read (read node -> reader). */
export const toPipelineFlow = (
    layers: PipelineLayer[],
    display: {
        /** Hovered, else selected; everything outside its lineage dims. */
        focusedNodeId: string | null;
        /** Mirrored from the notebook; its nodes never dim. */
        notebookLineage: NodeLineage | null;
        nodeStatuses: Readonly<Record<string, ComposerRunNodeStatus>>;
    },
): { nodes: PipelineFlowNode[]; edges: Edge[] } => {
    const pipelineNodes = layers.flatMap((layer) => layer.nodes);
    const { focusedNodeId, notebookLineage } = display;
    const lineageRoleOf = (nodeId: string) => {
        if (notebookLineage?.nodeId === nodeId) return 'hovered';
        return notebookLineage?.relatedIds.has(nodeId) ? 'related' : null;
    };
    const focusedLineage =
        focusedNodeId === null
            ? null
            : getLineageNodeIds(pipelineNodes, focusedNodeId);
    const isLinked = (nodeId: string) => focusedLineage?.has(nodeId) ?? true;
    const nodes = pipelineNodes.map<PipelineFlowNode>((node) => ({
        id: node.nodeId,
        type: 'pipeline',
        position: { x: 0, y: 0 },
        data: {
            title: node.title,
            query: node.query,
            isTerminal: node.isTerminal,
            isDimmed:
                !isLinked(node.nodeId) && lineageRoleOf(node.nodeId) === null,
            lineageRole: lineageRoleOf(node.nodeId),
            status: display.nodeStatuses[node.nodeId] ?? null,
        },
    }));
    const edges = pipelineNodes.flatMap<Edge>((node) =>
        node.readNodeIds.map((readId) => ({
            id: `${readId}->${node.nodeId}`,
            source: readId,
            target: node.nodeId,
            type: 'pipeline',
            className:
                (focusedLineage !== null &&
                    focusedLineage.has(readId) &&
                    focusedLineage.has(node.nodeId)) ||
                lineageRoleOf(readId) === 'hovered' ||
                lineageRoleOf(node.nodeId) === 'hovered'
                    ? EDGE_ACTIVE_CLASS
                    : undefined,
        })),
    );
    return { nodes, edges };
};

/**
 * Dagre layout over measured nodes. Edges out of the terminal are reversed and
 * every other sink is wired into it, so it is always last.
 */
export const layoutPipelineFlow = (
    nodes: PipelineFlowNode[],
    edges: Edge[],
    direction: PipelineFlowDirection,
): PipelineFlowNode[] => {
    const terminal = nodes.find((node) => node.data.isTerminal);
    const graph = new Dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
    graph.setGraph({
        rankdir: direction,
        ranksep: RANK_GAP,
        nodesep: NODE_GAP,
    });
    nodes.forEach((node) =>
        graph.setNode(node.id, {
            width: node.measured?.width ?? 0,
            height: node.measured?.height ?? 0,
        }),
    );
    edges.forEach((edge) =>
        edge.source === terminal?.id
            ? graph.setEdge(edge.target, edge.source)
            : graph.setEdge(edge.source, edge.target),
    );
    if (terminal) {
        nodes
            .filter(
                (node) =>
                    node.id !== terminal.id &&
                    graph.outEdges(node.id)?.length === 0,
            )
            .forEach((sink) => graph.setEdge(sink.id, terminal.id));
    }
    Dagre.layout(graph);
    return nodes.map((node) => {
        const { x, y } = graph.node(node.id);
        return {
            ...node,
            position: {
                x: x - (node.measured?.width ?? 0) / 2,
                y: y - (node.measured?.height ?? 0) / 2,
            },
        };
    });
};

export const GRAPH_FIT_PADDING = 0.08;
// Room for the expand toggle; fitView centres, so it is kept above and below.
const GRAPH_CHROME_HEIGHT = 72;

/** Size of the laid-out nodes, in flow units (px at 100% zoom). */
export const getPipelineFlowSize = (
    nodes: PipelineFlowNode[],
): { width: number; height: number } => {
    if (nodes.length === 0) return { width: 0, height: 0 };
    const left = Math.min(...nodes.map((node) => node.position.x));
    const right = Math.max(
        ...nodes.map((node) => node.position.x + (node.measured?.width ?? 0)),
    );
    const top = Math.min(...nodes.map((node) => node.position.y));
    const bottom = Math.max(
        ...nodes.map((node) => node.position.y + (node.measured?.height ?? 0)),
    );
    return { width: right - left, height: bottom - top };
};

/** Graph pane share (%) that shows the nodes at 100% zoom along the split, within the bounds. */
export const getFittedGraphShare = (
    contentSize: number,
    containerSize: number,
    { min, max }: { min: number; max: number },
): number => {
    if (contentSize <= 0 || containerSize <= 0) return max;
    const needed = contentSize * (1 + GRAPH_FIT_PADDING) + GRAPH_CHROME_HEIGHT;
    return Math.min(
        max,
        Math.max(min, Math.ceil((needed / containerSize) * 100)),
    );
};
