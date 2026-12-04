import { z } from 'zod';
import { composerBuiltinChartVizConfigSchemaV1 } from './composerChartVizConfigSchema';
import { MCP_ARTIFACT_INTEGRATION_NOTE } from './toolMcpQueryResultDescription';
import {
    createMcpStructuredOutputSchema,
    mcpRenderChartResultSchema,
    mcpRenderChartRunningResultSchema,
} from './toolQueryResultSchemas';
import {
    toolRenderChartArgsSchema,
    toolRenderChartArgsSchemaTransformed,
    type ToolRenderChartArgsTransformed,
} from './toolRunQueryArgs';

export const TOOL_RENDER_CHART_COMPOSER_DESCRIPTION = `Render a completed query node or run_metric_query result in Lightdash's built-in chart app in MCP App-capable clients. Use when the user wants a visual.

For a query result, pass node: { sessionId, nodeId, vizConfig }. Use the sessionId from that result, the node to chart (usually its terminal node), and a vizConfig over that node's result columns as the query result lists them.

For a run_metric_query result, pass its exact queryUuid and chartConfig instead. If the query is running, call get_query_result first. Never invent a queryUuid. run_sql results are not supported. For a custom chart type, set chartConfig to { customChartTypeSlug, fieldMapping, options } from find_custom_chart_types or list_custom_chart_types.

Status "running" is not an error. For a grouped chartConfig query, wait nextPollAfterMs, then call render_chart again with the same arguments; for a node, follow the response text.

Use line for time series and bar for categories. Always give axis labels.

The full chart payload is app metadata, drawn only by MCP App-capable clients. In structuredContent, \`echartsOption: {}\` is a placeholder, not a failed render. If your client cannot display MCP Apps, the user has not seen the chart: build the visual from the query rows.

${MCP_ARTIFACT_INTEGRATION_NOTE}`;

export const toolRenderChartNodeSchema = z
    .object({
        sessionId: z
            .string()
            .describe('The sessionId returned by the query call.'),
        nodeId: z
            .string()
            .describe(
                'The node to chart, by node id; usually the terminal node.',
            ),
        vizConfig: composerBuiltinChartVizConfigSchemaV1.describe(
            "How to draw the node's result, using its result column references. Not supported for a node: big_number (give the figure in your answer) and custom chart types.",
        ),
    })
    .describe(
        'A node of a query result to chart. Use instead of queryUuid and chartConfig.',
    );

export type ToolRenderChartNode = z.infer<typeof toolRenderChartNodeSchema>;

export const toolRenderChartComposerArgsSchema =
    toolRenderChartArgsSchema.extend({
        queryUuid: toolRenderChartArgsSchema.shape.queryUuid.optional(),
        node: toolRenderChartNodeSchema.optional(),
    });

const { shape: runningShape } = mcpRenderChartRunningResultSchema;

/** The classic output, with a running node's next step described too. */
export const mcpRenderChartComposerStructuredOutputSchema =
    createMcpStructuredOutputSchema(
        z.union([
            mcpRenderChartResultSchema,
            mcpRenderChartRunningResultSchema
                .extend({
                    status: runningShape.status.describe(
                        'The chart is not drawn yet. For a queryUuid call, call render_chart again with the same arguments. For a node, poll get_query_result with the queryUuid below.',
                    ),
                    queryUuid: runningShape.queryUuid.describe(
                        "The queryUuid render_chart was called with, or the node's running query.",
                    ),
                    nextPollAfterMs: runningShape.nextPollAfterMs.describe(
                        'Suggested delay before that next call.',
                    ),
                })
                .describe('The chart is not drawn yet: its query is running.'),
        ]),
    );

/** What one composer-path render_chart call draws: a run_metric_query result or a query node. */
export type ToolRenderChartTarget =
    | { source: 'query'; args: ToolRenderChartArgsTransformed }
    | {
          source: 'node';
          node: ToolRenderChartNode;
          /** Null: the node's own title. */
          title: string | null;
          description: string;
      };

export const toolRenderChartComposerArgsSchemaTransformed =
    toolRenderChartComposerArgsSchema
        .extend({
            chartConfig:
                toolRenderChartArgsSchema.shape.chartConfig.default(null),
        })
        .superRefine((args, ctx) => {
            if (args.node && args.queryUuid !== undefined) {
                ctx.addIssue({
                    code: 'custom',
                    message:
                        'Pass either queryUuid (a run_metric_query result) or node (a query node), not both.',
                });
            }
            if (!args.node && args.queryUuid === undefined) {
                ctx.addIssue({
                    code: 'custom',
                    message:
                        'Pass node { sessionId, nodeId, vizConfig } for a query result, or queryUuid for a run_metric_query result.',
                });
            }
            if (args.node && args.chartConfig) {
                ctx.addIssue({
                    code: 'custom',
                    message:
                        'chartConfig applies to queryUuid only. For a node, describe the chart in node.vizConfig.',
                });
            }
        })
        .transform(({ node, ...args }): ToolRenderChartTarget =>
            node
                ? {
                      source: 'node',
                      node,
                      title: args.title ?? null,
                      description: args.description ?? '',
                  }
                : {
                      source: 'query',
                      args: toolRenderChartArgsSchemaTransformed.parse(args),
                  },
        );
