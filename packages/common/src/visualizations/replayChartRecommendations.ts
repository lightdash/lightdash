import { DimensionType } from '../types/field';
import {
    ChartType,
    getChartKind,
    type ChartConfig,
} from '../types/savedCharts';
import {
    chartRecommendationNeedsResultRows,
    recommendChartTypes,
    type ChartRecommendationInput,
    type RecommendationDimension,
} from './recommendChartType';

/**
 * One saved chart version from the app database export.
 * `dimension_type` is stored for custom SQL dimensions only. A null type is
 * replayed as a string. Table calculations are exported as metrics.
 */
export type ReplayChartVersion = {
    saved_query_uuid: string;
    created_at: string;
    chart_type: string;
    chart_config: ChartConfig['config'] | null;
    fields: ReplayChartField[];
};

export type ReplayChartField = {
    name: string;
    field_type: 'dimension' | 'metric';
    dimension_type?: string | null;
    label?: string | null;
};

export type ReplayChartResult = {
    savedQueryUuid: string;
    createdAt: string;
    recommendedType: string | null;
    savedType: string | null;
    match: boolean;
    dependsOnResultRows: boolean;
};

export type ReplayChartSummary = {
    charts: number;
    matches: number;
    matchRate: number;
    unflaggedCharts: number;
    unflaggedMatches: number;
    unflaggedMatchRate: number;
    savedAsTable: number;
    savedAsTableShare: number;
};

const DIMENSION_TYPES = new Set<string>(Object.values(DimensionType));

const isChartType = (value: string): value is ChartType =>
    Object.values(ChartType).some((chartType) => chartType === value);

const dimensionTypeOf = (
    field: ReplayChartField,
): RecommendationDimension['type'] => {
    if (field.dimension_type === 'custom') return 'custom';
    if (
        typeof field.dimension_type === 'string' &&
        DIMENSION_TYPES.has(field.dimension_type)
    ) {
        return field.dimension_type as DimensionType;
    }
    return DimensionType.STRING;
};

const recommendationInput = (
    fields: ReplayChartField[],
): ChartRecommendationInput => {
    const dimensions: RecommendationDimension[] = [];
    const metrics: ChartRecommendationInput['metrics'] = [];
    for (const field of fields) {
        if (field.field_type === 'metric') {
            metrics.push({ fieldId: field.name });
        } else {
            dimensions.push({
                fieldId: field.name,
                type: dimensionTypeOf(field),
                name: field.name,
                label: field.label ?? field.name,
            });
        }
    }
    return { dimensions, metrics };
};

const rate = (matches: number, total: number) =>
    total === 0 ? 0 : matches / total;

const firstVersions = (rows: ReplayChartVersion[]): ReplayChartVersion[] => {
    const byChart = new Map<string, ReplayChartVersion>();
    for (const row of rows) {
        const current = byChart.get(row.saved_query_uuid);
        if (!current || row.created_at < current.created_at) {
            byChart.set(row.saved_query_uuid, row);
        }
    }
    return [...byChart.values()];
};

export const replaySavedCharts = (
    rows: ReplayChartVersion[],
): { results: ReplayChartResult[]; summary: ReplayChartSummary } => {
    const results = firstVersions(rows).map((row) => {
        const input = recommendationInput(row.fields);
        const [top] = recommendChartTypes(input);
        const recommendedType = top?.kind ?? null;
        const savedKind =
            isChartType(row.chart_type) && row.chart_config !== null
                ? getChartKind(row.chart_type, row.chart_config)
                : undefined;
        const savedType = savedKind ?? row.chart_type;
        return {
            savedQueryUuid: row.saved_query_uuid,
            createdAt: row.created_at,
            recommendedType,
            savedType,
            match: recommendedType !== null && recommendedType === savedType,
            dependsOnResultRows: chartRecommendationNeedsResultRows(input),
        };
    });
    const matches = results.filter((result) => result.match).length;
    const unflagged = results.filter((result) => !result.dependsOnResultRows);
    const unflaggedMatches = unflagged.filter((result) => result.match).length;
    const savedAsTable = results.filter(
        (result) => result.savedType === 'table',
    ).length;
    return {
        results,
        summary: {
            charts: results.length,
            matches,
            matchRate: rate(matches, results.length),
            unflaggedCharts: unflagged.length,
            unflaggedMatches,
            unflaggedMatchRate: rate(unflaggedMatches, unflagged.length),
            savedAsTable,
            savedAsTableShare: rate(savedAsTable, results.length),
        },
    };
};

export const parseReplayExport = (text: string): ReplayChartVersion[] => {
    const trimmed = text.trim();
    if (trimmed === '') return [];
    const parsed: unknown = trimmed.startsWith('[')
        ? JSON.parse(trimmed)
        : trimmed
              .split('\n')
              .filter((line) => line.trim() !== '')
              .map((line) => JSON.parse(line) as unknown);
    if (!Array.isArray(parsed)) {
        throw new Error('Replay export must be a JSON array or NDJSON');
    }
    return parsed as ReplayChartVersion[];
};
