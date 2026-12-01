import { QuerySourceType, type SourceQuery } from '@lightdash/common';
import { useLiveSourceExplore } from '../../externalConnections/liveSources/apiSourceExplore';
import { LIVE_SOURCE_LABEL, nodeTypeLabelOf } from './groupPipeline';

/** The live source a semantic node's explore reads, or null for any other node. */
export const useComposerNodeLiveSource = (query: SourceQuery) =>
    useLiveSourceExplore(
        query.sourceType === QuerySourceType.SEMANTIC_LAYER
            ? query.exploreName
            : null,
    );

/** A node's type label; a node on a live source's explore reads as one. */
export const useComposerNodeTypeLabel = (query: SourceQuery): string =>
    useComposerNodeLiveSource(query)
        ? LIVE_SOURCE_LABEL
        : nodeTypeLabelOf(query);
