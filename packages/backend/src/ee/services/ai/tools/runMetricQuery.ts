import {
    convertAiTableCalcsSchemaToTableCalcs,
    Explore,
    filterAggregationCustomMetrics,
    getItemLabelWithoutTableName,
    getTotalFilterRules,
    metricQueryTableViz,
    runMetricQueryToolDefinition,
    toolRunMetricQueryArgsSchema,
    toolRunMetricQueryArgsSchemaTransformed,
    ToolRunMetricQueryArgsTransformed,
    toolRunMetricQueryOutputSchema,
} from '@lightdash/common';
import { tool } from 'ai';
import { stringify } from 'csv-stringify/sync';
import { CsvService } from '../../../../services/CsvService/CsvService';
import { getAgentQuestion } from '../decisions/agentQuestion';
import type { AiDecisionClient } from '../decisions/AiDecisionClient';
import { diagnoseEmptyResult } from '../decisions/emptyResults';
import { createQueryReviewer } from '../decisions/queryReview';
import { NO_RESULTS_RETRY_PROMPT } from '../prompts/noResultsRetry';
import type {
    GetExploreFn,
    RunAsyncQueryFn,
} from '../types/aiAgentDependencies';
import { AgentContext } from '../utils/AgentContext';
import { anchorStructuredFilterDates } from '../utils/anchorStructuredFilterDates';
import { populateCustomMetricsSQL } from '../utils/populateCustomMetricsSQL';
import {
    getContextTruncationNote,
    getLiveResultNoticesNote,
} from '../utils/queryResultSummary';
import { serializeData } from '../utils/serializeData';
import { toModelOutput } from '../utils/toModelOutput';
import { toolErrorOutput } from '../utils/toolErrorHandler';
import {
    validateCustomMetricsDefinition,
    validateFieldEntityType,
    validateFilterRules,
    validateMetricDimensionFilterPlacement,
    validateSelectedFieldsExistence,
    validateSortFieldsAreSelected,
} from '../utils/validators';

const toolDefinition = runMetricQueryToolDefinition.for('agent');

type Dependencies = {
    decisions?: AiDecisionClient;
    getExplore: GetExploreFn;
    runAsyncQuery: RunAsyncQueryFn;
    agentContext: AgentContext;
    maxLimit: number;
    maxContextRows: number;
    // Zone for bare dates on timestamp fields; null reads them in UTC.
    filterTimezone: string | null;
};

export const getRunMetricQuery = ({
    decisions,
    getExplore,
    runAsyncQuery,
    agentContext: ctx,
    maxLimit,
    maxContextRows,
    filterTimezone,
}: Dependencies) => {
    const validateVizTool = (
        vizTool: ToolRunMetricQueryArgsTransformed,
        explore: Explore,
    ) => {
        const filterRules = getTotalFilterRules(vizTool.filters);
        const aggregations = filterAggregationCustomMetrics(
            vizTool.customMetrics,
        );
        validateFieldEntityType(
            explore,
            vizTool.vizConfig.dimensions,
            'dimension',
        );
        validateFieldEntityType(
            explore,
            vizTool.vizConfig.metrics,
            'metric',
            aggregations,
        );
        validateCustomMetricsDefinition(explore, aggregations);
        validateFilterRules(
            explore,
            filterRules,
            aggregations,
            vizTool.tableCalculations,
        );
        validateMetricDimensionFilterPlacement(
            explore,
            aggregations,
            vizTool.tableCalculations,
            vizTool.filters,
        );
        validateSelectedFieldsExistence(
            explore,
            vizTool.vizConfig.sorts.map((sort) => sort.fieldId),
            aggregations,
            vizTool.tableCalculations,
        );
        validateSortFieldsAreSelected(
            vizTool.vizConfig.sorts,
            vizTool.vizConfig.dimensions,
            vizTool.vizConfig.metrics,
            aggregations,
            vizTool.tableCalculations,
        );
    };

    return tool({
        ...toolDefinition,
        execute: async (toolArgs, { abortSignal, messages }) => {
            try {
                abortSignal?.throwIfAborted();
                const explore = await getExplore({
                    table: toolArgs.vizConfig.exploreName,
                });
                const vizTool = toolRunMetricQueryArgsSchemaTransformed.parse(
                    anchorStructuredFilterDates(
                        toolArgs,
                        explore,
                        filterTimezone,
                    ),
                );

                validateVizTool(vizTool, explore);

                const query = metricQueryTableViz({
                    vizConfig: vizTool.vizConfig,
                    filters: vizTool.filters,
                    maxLimit,
                    customMetrics: vizTool.customMetrics,
                    tableCalculations: convertAiTableCalcsSchemaToTableCalcs(
                        vizTool.tableCalculations,
                    ),
                });

                const additionalMetrics = populateCustomMetricsSQL(
                    filterAggregationCustomMetrics(vizTool.customMetrics),
                    explore,
                );
                const reviewedQuery = { ...query, additionalMetrics };
                const [results, review] = await Promise.all([
                    runAsyncQuery(
                        query,
                        additionalMetrics,
                        undefined,
                        abortSignal,
                    ),
                    decisions
                        ? createQueryReviewer({
                              decisions,
                              question: getAgentQuestion({
                                  messageHistory: messages,
                              }),
                              explores: ctx.getAvailableExplores(),
                          })({
                              kind: 'semantic',
                              query: reviewedQuery,
                          })
                        : '',
                ]);

                if (results.rows.length === 0) {
                    const result = decisions
                        ? await diagnoseEmptyResult({
                              decisions,
                              question: getAgentQuestion({
                                  messageHistory: messages,
                              }),
                              explores: ctx.getAvailableExplores(),
                              plan: {
                                  kind: 'semantic',
                                  query: reviewedQuery,
                              },
                              review,
                          })
                        : NO_RESULTS_RETRY_PROMPT;
                    return {
                        result: `${result}${getLiveResultNoticesNote(
                            results.liveResultNotices,
                        )}`,
                        metadata: {
                            status: 'success',
                            queryCacheHit:
                                results.cacheMetadata?.cacheHit === true,
                        },
                        structuredContent: {
                            columns: [],
                            rows: [],
                            rowCount: 0,
                            review: decisions ? result : null,
                        },
                    };
                }

                const fieldIds = results.rows[0]
                    ? Object.keys(results.rows[0])
                    : [];

                const columns = fieldIds.map((fieldId) => {
                    const item = results.fields[fieldId];
                    return {
                        label: item
                            ? getItemLabelWithoutTableName(item)
                            : fieldId,
                    };
                });

                const csvRows = results.rows
                    .slice(0, maxContextRows)
                    .map((row) =>
                        CsvService.convertRowToCsv(
                            row,
                            results.fields,
                            true,
                            fieldIds,
                        ),
                    );

                const csv = stringify(csvRows, {
                    header: true,
                    columns: columns.map((column) => column.label),
                });

                return {
                    result: `${getContextTruncationNote({
                        rowCount: results.rows.length,
                        maxContextRows,
                    })}${serializeData(csv, 'csv')}${review}${getLiveResultNoticesNote(
                        results.liveResultNotices,
                    )}`,
                    metadata: {
                        status: 'success',
                        queryCacheHit: results.cacheMetadata?.cacheHit === true,
                    },
                    structuredContent: {
                        columns,
                        rows: csvRows,
                        rowCount: results.rows.length,
                        review: review === '' ? null : review,
                    },
                };
            } catch (e) {
                return toolErrorOutput(e, 'Error running metric query.');
            }
        },
        toModelOutput: ({ output }) => toModelOutput(output),
    });
};
