import {
    AiAgentValidatorError,
    generateDashboardToolDefinition,
    toolDashboardV2ExpressionArgsSchema,
    type ToolDashboardV2StructuredContent,
} from '@lightdash/common';
import { tool } from 'ai';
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
};

const toolDefinition = generateDashboardToolDefinition.for('agent');

export const getGenerateDashboardV2 = ({
    decisions,
    userQuestion,
    getPrompt,
    createOrUpdateArtifact,
    agentContext: ctx,
}: Dependencies) =>
    tool({
        ...toolDefinition,
        execute: async (
            toolArgs,
        ): Promise<
            | ExecuteStructuredToolResult<ToolDashboardV2StructuredContent>
            | ExecuteToolErrorResult
        > => {
            try {
                const excludedVisualizations: ToolDashboardV2StructuredContent['excludedVisualizations'] =
                    [];

                // Each visualization is parsed on its own, so one the agent
                // authors as a merge is excluded without failing the rest.
                const visualizationSchema =
                    toolDashboardV2ExpressionArgsSchema.shape.visualizations
                        .element;
                const vizPromises = toolArgs.visualizations.map(
                    async (rawVisualization, index) => {
                        const { title } = rawVisualization;
                        try {
                            const visualization =
                                visualizationSchema.parse(rawVisualization);
                            const resolution =
                                await resolveFilterExpressionArgs({
                                    toolArgs: {
                                        ...visualization,
                                        mergeConfig: null,
                                    },
                                    getExplore: (exploreName) =>
                                        ctx.getExplore(exploreName),
                                });
                            if (!resolution.success) {
                                throw new AiAgentValidatorError(
                                    formatFilterExpressionError(
                                        resolution.error,
                                    ),
                                );
                            }
                            const { transformed, persistedArgs } =
                                resolution.data;
                            const explore = ctx.getExplore(
                                transformed.queryConfig.exploreName,
                            );

                            validateRunQueryTool(transformed, explore);
                            // Store the resolved filters, so reading the
                            // dashboard back needs no explore.
                            return persistedArgs;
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
