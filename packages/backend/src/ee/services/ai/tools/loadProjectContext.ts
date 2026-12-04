import {
    formatAiProjectContextObjectRef,
    loadProjectContextToolDefinition,
    serializeAiProjectContextObjectRef,
    type ProjectContextEntry,
    type ToolLoadProjectContextOutput,
    type ToolLoadProjectContextStructuredContent,
} from '@lightdash/common';
import { tool } from 'ai';
import Logger from '../../../../logging/logger';
import type {
    ExecuteStructuredToolResult,
    ExecuteToolErrorResult,
} from '../utils/structuredToolResult';
import { toModelOutput } from '../utils/toModelOutput';
import { toolErrorOutput } from '../utils/toolErrorHandler';
import { filterProjectContext } from './filterProjectContext';

type LoadedStructuredContent = Extract<
    ToolLoadProjectContextStructuredContent,
    { outcome: 'loaded' }
>;
type NoMatchStructuredContent = Extract<
    ToolLoadProjectContextStructuredContent,
    { outcome: 'no_match' }
>;
type SuccessMetadata = ToolLoadProjectContextOutput['metadata'] & {
    status: 'success';
    entryIds: string[];
    approxTokens: number;
};
type LoadProjectContextResult =
    | ExecuteStructuredToolResult<
          ToolLoadProjectContextStructuredContent,
          SuccessMetadata
      >
    | ExecuteToolErrorResult;

export const renderProjectContextEntries = (
    entries: ProjectContextEntry[],
): string => {
    if (entries.length === 0) {
        return 'No project context is configured for this project.';
    }
    return entries
        .map((entry) => {
            const terms =
                entry.terms.length > 0
                    ? ` terms: ${entry.terms.join(', ')};`
                    : '';
            const refs =
                entry.objects.length > 0
                    ? ` refs: ${entry.objects.map(formatAiProjectContextObjectRef).join(', ')};`
                    : '';
            const prefix = `- id: ${entry.id}; kind: ${entry.kind};${terms}${refs}`;
            return `${prefix} content: ${entry.content}`;
        })
        .join('\n');
};

const toLoadedEntry = (
    entry: ProjectContextEntry,
): LoadedStructuredContent['entries'][number] => ({
    id: entry.id,
    source: 'context',
    kind: entry.kind,
    terms: entry.terms,
    objects: entry.objects,
    content: entry.content,
});

// When patterns match nothing, list the available entries (id/kind/terms) so
// the agent can retry with broader patterns or load everything — cheaper than
// silently dumping the whole context.
const renderNoMatch = (all: ProjectContextEntry[]) => {
    const inventory = all
        .map((entry) => {
            const terms =
                entry.terms.length > 0
                    ? ` terms: ${entry.terms.join(', ')};`
                    : '';
            return `- id: ${entry.id}; kind: ${entry.kind};${terms}`;
        })
        .join('\n');
    return `No context entry matched your patterns. Retry with broader patterns, or call again without patterns to load all ${all.length} entries:\n${inventory}`;
};

const toAvailableEntry = (
    entry: ProjectContextEntry,
): NoMatchStructuredContent['available'][number] => ({
    id: entry.id,
    source: 'context',
    kind: entry.kind,
    terms: entry.terms,
});

export const getLoadProjectContext = ({
    getDocument,
}: {
    getDocument: () => Promise<ProjectContextEntry[]>;
}) =>
    tool({
        ...loadProjectContextToolDefinition.for('agent'),
        execute: async ({ patterns }): Promise<LoadProjectContextResult> => {
            try {
                const entries = await getDocument();
                const selected = patterns?.length
                    ? filterProjectContext(entries, patterns)
                    : entries;

                // Patterns given but nothing matched: surface the available
                // entries instead of an empty result.
                if (patterns?.length && selected.length === 0) {
                    return {
                        result: renderNoMatch(entries),
                        metadata: {
                            status: 'success',
                            entryIds: [],
                            approxTokens: 0,
                        },
                        structuredContent: {
                            outcome: 'no_match',
                            totalEntries: entries.length,
                            available: entries.map(toAvailableEntry),
                            truncationNote: null,
                        },
                    };
                }

                const approxTokens = Math.ceil(
                    selected.reduce(
                        (sum, e) =>
                            sum +
                            e.content.length +
                            e.id.length +
                            e.terms.join(' ').length +
                            e.objects
                                .map(serializeAiProjectContextObjectRef)
                                .join(' ').length +
                            32,
                        0,
                    ) / 4,
                );
                const entryIds = selected.map((e) => e.id);
                // Budget metric: what the agent actually loads per turn.
                Logger.info(
                    `[ProjectContext] loaded=${selected.length}/${
                        entries.length
                    } approxTokens=${approxTokens} patterns=${
                        patterns?.join('|') ?? '(all)'
                    } ids=${entryIds.join(',')}`,
                );

                return {
                    result: renderProjectContextEntries(selected),
                    metadata: {
                        status: 'success',
                        entryIds,
                        approxTokens,
                    },
                    structuredContent: {
                        outcome: 'loaded',
                        entries: selected.map(toLoadedEntry),
                        truncationNote: null,
                    },
                };
            } catch (error) {
                return toolErrorOutput(error, 'Error loading project context');
            }
        },
        toModelOutput: ({ output }) => toModelOutput(output),
    });
