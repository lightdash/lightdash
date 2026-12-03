import { z } from 'zod';
import type { ChartAsCode } from '../../../../types/coder';
import { type ToolDescriptionContext } from '../defineTool';
import { toolErrorStructuredContentSchema } from '../outputMetadata';
import { composerChartVizConfigSchema } from './composerChartVizConfigSchema';
import { toolNameFor } from './discoveryToolNames';

export const SQL_CHART_CREATE_GUIDANCE =
    'A SQL chart (type sql_chart) saves raw warehouse SQL: it needs the SQL chart save permission and, in agent threads, SQL mode and user approval of its SQL. Create SQL charts before the dashboard that references them.';

export const COMPOSER_CHART_CREATE_GUIDANCE =
    'A composer chart (type composer_chart) is saved into a space or onto an existing dashboard, from a query node (from: "node") or from full pipeline and chart JSON (from: "json"); the composer-chart-reference skill resource has both shapes and when each needs SQL approval.';

export const TOOL_CREATE_CONTENT_DESCRIPTION = ({
    runtime,
}: ToolDescriptionContext): string =>
    `Create a dashboard, chart, SQL chart or composer chart from its JSON; the developing-in-lightdash skill has the shapes. Save into a space whose canEdit is true in ${toolNameFor(
        'findContent',
        runtime,
    )} or ${toolNameFor(
        'listContent',
        runtime,
    )} results; a write to any other space is refused. ${SQL_CHART_CREATE_GUIDANCE} ${COMPOSER_CHART_CREATE_GUIDANCE}`;

type RequiredMetricQueryKeys = keyof Omit<
    ChartAsCode['metricQuery'],
    | 'additionalMetrics'
    | 'customDimensions'
    | 'metricOverrides'
    | 'dimensionOverrides'
    | 'timezone'
    | 'pivotDimensions'
    | 'metadata'
>;

const TOOL_CHART_AS_CODE_METRIC_QUERY_DESCRIPTION =
    'Chart-as-code metricQuery object. Required fields: exploreName, dimensions, metrics, filters, sorts, limit, tableCalculations. Optional passthrough fields: additionalMetrics, customDimensions, metricOverrides, dimensionOverrides, timezone, pivotDimensions, metadata. filters is {} when there are none, not null or an array. Every dimension in dimensions must appear in exactly one of: layout.xField, layout.yField, or pivotConfig.columns.';

const chartAsCodeMetricQueryShape = {
    exploreName: z.unknown().optional(),
    dimensions: z.array(z.unknown()),
    metrics: z.array(z.unknown()),
    filters: z.unknown().optional(),
    sorts: z.array(z.unknown()),
    limit: z.unknown().optional(),
    tableCalculations: z.array(z.unknown()),
} satisfies Record<RequiredMetricQueryKeys, z.ZodType>;

export const toolChartAsCodeMetricQuerySchema = z
    .object(chartAsCodeMetricQueryShape)
    // Strict OpenAI schemas cannot use optional fields; passthrough preserves optional chart-as-code fields when present.
    .passthrough()
    .describe(TOOL_CHART_AS_CODE_METRIC_QUERY_DESCRIPTION);

const baseContentSchema = z.object({
    slug: z
        .string()
        .min(1)
        .describe(
            'Requested slug. A taken slug gets a suffix, so reference the slug the result returns.',
        ),
    name: z.string().min(1),
    description: z.string().nullable(),
    spaceSlug: z.string().min(1),
    version: z.coerce.number(),
    contentType: z.string(),
    updatedAt: z.unknown().optional(),
    downloadedAt: z.unknown().optional(),
    verified: z.boolean(),
    verification: z.unknown().optional(),
});

export const SQL_CHART_KINDS = [
    'vertical_bar',
    'line',
    'pie',
    'big_number',
    'table',
] as const;

export type SqlChartKind = (typeof SQL_CHART_KINDS)[number];

export const toolSqlChartAsCodeSchema = baseContentSchema
    .omit({ verified: true, verification: true })
    .extend({
        sql: z
            .string()
            .min(1)
            .describe(
                'Read-only warehouse SQL (SELECT or WITH) run on the primary connection.',
            ),
        limit: z.number().int().positive(),
        chartKind: z.enum(SQL_CHART_KINDS).describe('Must equal config.type.'),
        config: z
            .object({ type: z.enum(SQL_CHART_KINDS) })
            .passthrough()
            .describe(
                'SQL chart config: { metadata: { version: 1 }, type, fieldConfig, display } for charts, or { metadata, type: "table", columns, display } for tables. See sql-chart-reference.',
            ),
    })
    .passthrough()
    .describe('Full SQL chart JSON to create.');

const composerChartOwnerShape = {
    dashboardSlug: z
        .string()
        .min(1)
        .nullable()
        .optional()
        .describe(
            'The existing dashboard that owns the chart and gets its tile. Null or left out saves the chart into spaceSlug.',
        ),
    spaceSlug: z
        .string()
        .min(1)
        .nullable()
        .optional()
        .describe(
            'The space that owns the chart when there is no dashboardSlug.',
        ),
    name: z.string().min(1),
    description: z.string().nullable(),
};

export const toolComposerChartFromNodeSchema = z
    .strictObject({
        from: z.literal('node'),
        ...composerChartOwnerShape,
        nodeId: z.string().describe('A node from a successful query call.'),
        sessionId: z
            .string()
            .nullable()
            .describe(
                "The query result's sessionId; null in an agent conversation.",
            ),
        vizConfig: composerChartVizConfigSchema,
    })
    .describe('Composer chart built from a query node.');

export type ToolComposerChartFromNode = z.infer<
    typeof toolComposerChartFromNodeSchema
>;

export const toolComposerChartAsCodeContentSchema = z
    .object({
        from: z.literal('json'),
        ...composerChartOwnerShape,
        pipeline: z.record(z.string(), z.unknown()),
        chart: z.record(z.string(), z.unknown()),
    })
    // Accepts a readContent composer_chart result as it is; its slug is not kept.
    .passthrough()
    .describe('Composer chart from full pipeline and chart JSON.');

export type ToolComposerChartAsCodeContent = z.infer<
    typeof toolComposerChartAsCodeContentSchema
>;

/** Reports the option declaring most of the sent keys; a plain union error names no key. */
export const contentUnion = <const T extends readonly z.ZodObject[]>(
    options: T,
) =>
    z.union(options, {
        error: ({ input, errors }) => {
            const sentKeys = Object.keys(Object(input));
            const matches = options.map(
                ({ shape }) => sentKeys.filter((key) => key in shape).length,
            );
            return errors[matches.indexOf(Math.max(...matches))]
                ?.map(({ path, message }) =>
                    path.length > 0 ? `${path.join('.')}: ${message}` : message,
                )
                .join('; ');
        },
    });

export const toolCreateContentArgsSchema = z.object({
    type: z
        .enum(['dashboard', 'chart', 'sql_chart', 'composer_chart'])
        .describe('Type of Lightdash content to create.'),
    content: contentUnion([
        baseContentSchema
            .extend({
                tiles: z.array(z.unknown()),
                tabs: z.array(z.unknown()),
                config: z.unknown().optional(),
                filters: z.unknown().optional(),
                parameters: z.unknown().optional(),
            })
            .passthrough()
            .describe('Full Dashboard JSON to create.'),
        baseContentSchema
            .extend({
                tableName: z.string().min(1),
                metricQuery: toolChartAsCodeMetricQuerySchema,
                chartConfig: z.unknown().optional(),
                pivotConfig: z.unknown().optional(),
                tableConfig: z.unknown().optional(),
                dashboardSlug: z
                    .string()
                    .nullable()
                    .optional()
                    .describe(
                        'The dashboard that owns the chart. Null or left out saves the chart into spaceSlug.',
                    ),
                parameters: z.unknown().optional(),
            })
            .passthrough()
            .describe('Full Chart JSON to create.'),
        toolSqlChartAsCodeSchema,
        toolComposerChartFromNodeSchema,
        toolComposerChartAsCodeContentSchema,
    ]),
});

export type ToolCreateContentArgs = z.infer<typeof toolCreateContentArgsSchema>;

const toolCreateContentMetadataSchema = z.discriminatedUnion('status', [
    z.object({ status: z.literal('error') }),
    // The user rejected, or never answered, the SQL chart's approval.
    z.object({ status: z.enum(['rejected', 'timeout']) }),
    z.object({
        status: z.literal('success'),
        slug: z.string(),
        name: z.string(),
        uuid: z.string(),
        href: z.string(),
        warnings: z.array(z.string()),
    }),
]);

const createdContentShape = {
    href: z.string().describe('Canonical link to the created content.'),
    uuid: z.string().describe('UUID of the created content.'),
    slug: z
        .string()
        .describe(
            'Final persisted slug; may differ from the requested slug when it was already taken.',
        ),
    name: z.string(),
    content: z
        .record(z.string(), z.unknown())
        .describe('The persisted content as code, as shown in `result`.'),
    warnings: z
        .array(z.string())
        .describe(
            'Non-fatal problems with the created content, e.g. metricQuery dimensions the chart does not use.',
        ),
};

export const toolCreateContentStructuredContentSchema = z.discriminatedUnion(
    'type',
    [
        z.object({ type: z.literal('dashboard'), ...createdContentShape }),
        z.object({ type: z.literal('chart'), ...createdContentShape }),
        z.object({ type: z.literal('sql_chart'), ...createdContentShape }),
        z.object({ type: z.literal('composer_chart'), ...createdContentShape }),
        z.object({
            type: z.literal('document'),
            ...createdContentShape,
            versionUuid: z
                .string()
                .describe(
                    'Latest Document version UUID, required for content edits.',
                ),
        }),
    ],
);

export type ToolCreateContentStructuredContent = z.infer<
    typeof toolCreateContentStructuredContentSchema
>;

// Mirrors structuredToolOutputSchema, whose metadata parameter only accepts a
// z.object; consumers narrow on this discriminated-union metadata.
export const toolCreateContentOutputSchema = z.object({
    result: z.string(),
    metadata: toolCreateContentMetadataSchema,
    structuredContent: z.union([
        toolCreateContentStructuredContentSchema,
        toolErrorStructuredContentSchema,
    ]),
});

export type ToolCreateContentOutput = z.infer<
    typeof toolCreateContentOutputSchema
>;
