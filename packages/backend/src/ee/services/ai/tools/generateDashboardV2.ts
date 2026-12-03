import {
    AI_AGENT_MERGE_REFUSAL,
    AiAgentValidatorError,
    generateDashboardFilterExpressionToolDefinition,
    generateDashboardToolDefinition,
    toolDashboardV2ArgsSchemaPersisted,
    toolDashboardV2ArgsSchemaTransformed,
    toolDashboardV2ExpressionArgsSchema,
    type DashboardV2Visualization,
    type toolDashboardV2ArgsSchema,
    type ToolDashboardV2ExpressionArgs,
    type ToolDashboardV2StructuredContent,
    type ToolRunQueryArgsTransformed,
} from '@lightdash/common';
import { tool, type Schema } from 'ai';
import type { z } from 'zod';
import type { AiDecisionClient } from '../decisions/AiDecisionClient';
import { chooseDashboardLayout } from '../decisions/dashboardLayout';
import type {
    CreateOrUpdateArtifactFn,
    GetPromptFn,
} from '../types/aiAgentDependencies';
import { AgentContext } from '../utils/AgentContext';
import {
    formatFilterExpressionError,
    resolveFilterExpressionArgs,
} from '../utils/filterExpressions';
import type {
    ExecuteStructuredToolResult,
    ExecuteToolErrorResult,
} from '../utils/structuredToolResult';
import { toModelOutput } from '../utils/toModelOutput';
import { toolErrorHandler, toolErrorOutput } from '../utils/toolErrorHandler';
import { validateRunQueryTool } from './runQuery';

type Dependencies = {
    decisions?: AiDecisionClient;
    userQuestion?: string;
    getPrompt: GetPromptFn;
    createOrUpdateArtifact: CreateOrUpdateArtifactFn;
    agentContext: AgentContext;
    enableFilterExpressions: boolean;
};

type DashboardToolInput =
    | z.infer<typeof toolDashboardV2ArgsSchema>
    | ToolDashboardV2ExpressionArgs;

/** A visualization as the tool was given it, and how to turn it into the query to validate and the config to store. */
type DashboardVisualizationCandidate = {
    title: string;
    resolve: () => Promise<{
        queryTool: ToolRunQueryArgsTransformed;
        persisted: DashboardV2Visualization;
    }>;
};

export const getGenerateDashboardV2 = ({
    decisions,
    userQuestion,
    getPrompt,
    createOrUpdateArtifact,
    agentContext: ctx,
    enableFilterExpressions,
}: Dependencies) => {
    const toolView = enableFilterExpressions
        ? generateDashboardFilterExpressionToolDefinition.for('agent')
        : generateDashboardToolDefinition.for('agent');
    const inputSchema: Schema<DashboardToolInput> = toolView.inputSchema;

    const getStructuredCandidates = (
        toolArgs: DashboardToolInput,
    ): DashboardVisualizationCandidate[] => {
        // Store the original (untransformed) visualizations: reading them
        // back from the DB parses them with the base schema.
        const originals =
            toolDashboardV2ArgsSchemaPersisted.parse(toolArgs).visualizations;
        return toolDashboardV2ArgsSchemaTransformed
            .parse(toolArgs)
            .visualizations.flatMap((queryTool, index) => {
                const original = originals[index];
                if (!original) return [];
                return [
                    {
                        title: queryTool.title,
                        resolve: async () => {
                            if (queryTool.mergeConfig) {
                                throw new AiAgentValidatorError(
                                    AI_AGENT_MERGE_REFUSAL,
                                );
                            }
                            return {
                                queryTool,
                                persisted: { ...original, mergeConfig: null },
                            };
                        },
                    },
                ];
            });
    };

    const getExpressionCandidates = (
        toolArgs: DashboardToolInput,
    ): DashboardVisualizationCandidate[] =>
        toolDashboardV2ExpressionArgsSchema
            .parse(toolArgs)
            .visualizations.map((visualization) => ({
                title: visualization.title,
                resolve: async () => {
                    const resolution = await resolveFilterExpressionArgs({
                        toolArgs: { ...visualization, mergeConfig: null },
                        getExplore: (exploreName) =>
                            ctx.getExplore(exploreName),
                    });
                    if (!resolution.success) {
                        throw new AiAgentValidatorError(
                            formatFilterExpressionError(resolution.error),
                        );
                    }
                    // Store the resolved filters, so reading the dashboard
                    // back needs no explore.
                    return {
                        queryTool: resolution.data.transformed,
                        persisted: resolution.data.persistedArgs,
                    };
                },
            }));

    return tool({
        ...toolView,
        inputSchema,
        execute: async (
            toolArgs,
        ): Promise<
            | ExecuteStructuredToolResult<ToolDashboardV2StructuredContent>
            | ExecuteToolErrorResult
        > => {
            try {
                const candidates = enableFilterExpressions
                    ? getExpressionCandidates(toolArgs)
                    : getStructuredCandidates(toolArgs);

                const excludedVisualizations: ToolDashboardV2StructuredContent['excludedVisualizations'] =
                    [];

                const vizPromises = candidates.map(
                    async ({ title, resolve }, index) => {
                        try {
                            const { queryTool, persisted } = await resolve();
                            const explore = ctx.getExplore(
                                queryTool.queryConfig.exploreName,
                            );

                            validateRunQueryTool(queryTool, explore);
                            return persisted;
                        } catch (error) {
                            const errorMessage = toolErrorHandler(
                                error,
                                `Validation failed for visualization ${
                                    index + 1
                                } (${title})`,
                            );
                            excludedVisualizations.push({
                                title,
                                error: errorMessage,
                            });
                            return null;
                        }
                    },
                );

                const validatedVisualizations = await Promise.all(vizPromises);
                const errors = excludedVisualizations.map(({ error }) => error);

                // Filter out null values (failed validations)
                const visualizations = validatedVisualizations.filter(
                    (viz) => viz !== null,
                );

                // Check if we have at least one valid visualization
                if (visualizations.length === 0) {
                    const result = `Dashboard generation failed - all visualizations had validation errors:\n${errors.join(
                        '\n',
                    )}
                    Please fix these issues and try again.
                    `;
                    return {
                        result,
                        metadata: {
                            status: 'error',
                        },
                        structuredContent: { error: result },
                    };
                }

                // Layout selection adds no warehouse query and overlaps prompt loading.
                const [prompt, layout] = await Promise.all([
                    getPrompt(),
                    decisions && userQuestion
                        ? chooseDashboardLayout({
                              decisions,
                              question: userQuestion,
                              visualizations,
                          })
                        : undefined,
                ]);

                await createOrUpdateArtifact({
                    threadUuid: prompt.threadUuid,
                    promptUuid: prompt.promptUuid,
                    artifactType: 'dashboard',
                    title: toolArgs.title,
                    description: toolArgs.description,
                    vizConfig: {
                        title: toolArgs.title,
                        description: toolArgs.description,
                        visualizations,
                        ...(layout ? { layout } : {}),
                    },
                });

                let layoutResult: string | undefined;
                if (decisions) {
                    layoutResult = layout
                        ? `Dashboard layout: ${layout.template}. Tile positions, in original visualization order: ${JSON.stringify(layout.positions)}. Narrow previews stack tiles in reading order.`
                        : 'Dashboard uses the default layout. No requested custom arrangement was applied.';
                }

                const structuredContent: ToolDashboardV2StructuredContent = {
                    visualizationCount:
                        errors.length > 0 ? visualizations.length : null,
                    excludedVisualizations,
                    layout: layout ?? null,
                    defaultLayoutNote: layout ? null : (layoutResult ?? null),
                };

                // Return appropriate message based on whether some visualizations failed
                if (errors.length > 0) {
                    return {
                        result: `Dashboard created with ${
                            visualizations.length
                        } visualization${
                            visualizations.length > 1 ? 's' : ''
                        }.\n\nThe following visualizations were excluded due to validation errors:\n${excludedVisualizations
                            .map(({ title }) => `- ${title}`)
                            .join(
                                '\n',
                            )}\n\nErrors:\n${errors.join('\n')}${layoutResult ? `\n\n${layoutResult}` : ''}`,
                        metadata: {
                            status: 'success',
                        },
                        structuredContent,
                    };
                }

                return {
                    result: layoutResult ?? 'Success',
                    metadata: {
                        status: 'success',
                    },
                    structuredContent,
                };
            } catch (e) {
                return toolErrorOutput(e, 'Error generating dashboard.');
            }
        },
        toModelOutput: ({ output }) => toModelOutput(output),
    });
};
