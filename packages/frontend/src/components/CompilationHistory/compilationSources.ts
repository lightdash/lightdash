import {
    type CompilationHistoryReport,
    type ProjectCompileLog,
    type CompilationKeptExplore,
    type CompiledSourceReport,
    type CompiledSourceStatus,
} from '@lightdash/common';

export const getReportSources = (
    report: CompilationHistoryReport,
): CompiledSourceReport[] | undefined =>
    report.sources && report.sources.length > 0 ? report.sources : undefined;

export const hasReportSources = (report: CompilationHistoryReport) =>
    getReportSources(report) !== undefined;

export const getSourcesPanelId = (log: ProjectCompileLog) =>
    `compilation-sources-${log.projectCompileLogId}`;

export const getExploreTotals = (sources: CompiledSourceReport[]) =>
    sources.reduce(
        (totals, source) => ({
            updated: totals.updated + source.exploreCount,
            kept:
                totals.kept +
                (source.status === 'not_read' ? 0 : source.keptExploreCount),
        }),
        { updated: 0, kept: 0 },
    );

const SOURCE_RESULT_LABELS: Record<CompiledSourceStatus, string> = {
    compiled: 'Updated',
    skipped: 'Skipped',
    not_read: 'Not read',
};

const isOnlyKept = (source: CompiledSourceReport) =>
    source.status === 'compiled' &&
    source.exploreCount === 0 &&
    source.keptExploreCount > 0;

export const getSourceResultLabel = (source: CompiledSourceReport) =>
    isOnlyKept(source) ? 'Kept' : SOURCE_RESULT_LABELS[source.status];

export const NOT_READ_REASON =
    'A refresh does not read this source. The CLI deploys its explores.';

export const getSourceExploresLabel = (source: CompiledSourceReport) => {
    if (source.status === 'not_read') {
        return String(source.exploreCount + source.keptExploreCount);
    }
    const parts = [
        ...((source.status === 'compiled' && !isOnlyKept(source)) ||
        source.exploreCount > 0
            ? [`${source.exploreCount} updated`]
            : []),
        ...(source.keptExploreCount > 0
            ? [`${source.keptExploreCount} kept`]
            : []),
    ];
    return parts.length > 0 ? parts.join(' · ') : 'None';
};

export const getSkippedReason = (
    report: CompilationHistoryReport,
    sourceName: string,
) => {
    const matches = (report.skippedSources ?? []).filter(
        (skipped) => skipped.name === sourceName,
    );
    return (matches.find((skipped) => skipped.kind === 'source') ?? matches[0])
        ?.message;
};

const joinWords = (words: string[]) =>
    words.length > 1
        ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
        : (words[0] ?? '');

export const getKeptExploreLine = (explore: CompilationKeptExplore) => {
    const sourceNames = [
        ...new Set(explore.joins.map((join) => join.sourceName)),
    ];
    const exploreLabel = explore.sourceName
        ? `${explore.name} (${explore.sourceName})`
        : explore.name;
    return `${exploreLabel} is kept: it joins ${joinWords(sourceNames)}`;
};

export const getMoreKeptExploresCount = (report: CompilationHistoryReport) =>
    Math.max(
        0,
        (report.keptJoiningExploresCount ?? 0) -
            (report.keptExplores?.length ?? 0),
    );

export const getKeptForJoinSentence = (count: number) =>
    `${count} kept: ${count === 1 ? 'it joins' : 'they join'} a skipped source`;

export const getKeptExploreOwner = (sources: CompiledSourceReport[]) => {
    const owners = sources.filter(
        (source) => source.status === 'compiled' && source.keptExploreCount > 0,
    );
    return owners.length === 1 ? owners[0].sourceUuid : undefined;
};

export const WARNING_EXPLORES_SHOWN = 3;

export const getWarningCountLabel = (count: number) =>
    `${count} ${count === 1 ? 'explore has' : 'explores have'} warnings`;
