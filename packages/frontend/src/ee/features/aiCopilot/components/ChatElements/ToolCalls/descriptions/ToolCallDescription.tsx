import type {
    DiscoverFieldsInput,
    ReadContentType,
    ToolGrepFieldsArgs,
    ToolGetMetadataArgs,
} from '@lightdash/common';
import {
    assertUnreachable,
    getPatchedSql,
    getSqlApprovalSql,
    isRunQueryArgsV1,
    migrateRunQueryArgsV1ToV2,
    type AiAgentToolResult,
    type ToolAnalyzeFieldImpactArgs,
    type ToolComposerQueriesArgs,
    type ToolCreateScheduledDeliveryOutput,
    type ToolLoadSkillArgs,
    type ToolLoadSkillOutput,
    type ToolDashboardV2Args,
    type ToolDescribeWarehouseTableArgs,
    type ToolFindChartsArgs,
    type ToolFindContentArgs,
    type ToolFindDashboardsArgs,
    type ToolFindExploresArgsV1,
    type ToolFindExploresArgsV2,
    type ToolFindExploresArgsV3,
    type ToolFindFieldsArgs,
    type ToolGetDashboardChartsArgs,
    type ToolGetKnowledgeDocumentContentArgs,
    type ToolGetKnowledgeDocumentContentOutput,
    type ToolListContentArgs,
    type ToolListWarehouseTablesArgs,
    type ToolName,
    type ToolRunContentQueryArgs,
    type ToolRunQueryArgsV1,
    type ToolRunQueryArgsV2,
    type ToolRunSqlArgs,
    type ToolSearchFieldValuesArgs,
    type ToolSearchSemanticLayerArgs,
} from '@lightdash/common';
import type { FC } from 'react';
import { type ComposerQueryNodeStatus } from '../../../../../../../features/composerCharts/lineage/composerNodeStatus';
import { useUiStrings } from '../../../../../../providers/Embed/useUiStrings';
import { type SqlApprovalTarget } from '../SqlApprovalActions';
import { isToolWithoutDescription } from '../utils/toolsWithoutDescription';
import type { ToolCallSummary } from '../utils/types';
import { ComposerQueriesToolCallDescription } from './ComposerQueriesToolCallDescription';
import { ContentEditorToolCallDescription } from './ContentEditorToolCallDescription';
import { ContentSearchToolCallDescription } from './ContentSearchToolCallDescription';
import { DashboardChartsToolCallDescription } from './DashboardChartsToolCallDescription';
import { DashboardToolCallDescription } from './DashboardToolCallDescription';
import { DescribeWarehouseTableToolCallDescription } from './DescribeWarehouseTableToolCallDescription';
import { DiscoverFieldsToolCallDescription } from './DiscoverFieldsToolCallDescription';
import { ExploreToolCallDescription } from './ExploreToolCallDescription';
import { FieldImpactToolCallDescription } from './FieldImpactToolCallDescription';
import { FieldSearchToolCallDescription } from './FieldSearchToolCallDescription';
import { FieldValuesSearchToolCallDescription } from './FieldValuesSearchToolCallDescription';
import { GetMetadataToolCallDescription } from './GetMetadataToolCallDescription';
import { GrepFieldsToolCallDescription } from './GrepFieldsToolCallDescription';
import { KnowledgeDocumentToolCallDescription } from './KnowledgeDocumentToolCallDescription';
import { ListContentToolCallDescription } from './ListContentToolCallDescription';
import { ListWarehouseTablesToolCallDescription } from './ListWarehouseTablesToolCallDescription';
import { LoadSkillToolCallDescription } from './LoadSkillToolCallDescription';
import { QueryResultToolCallDescription } from './QueryResultToolCallDescription';
import { RepoShellToolCallDescription } from './RepoShellToolCallDescription';
import { RunContentQueryToolCallDescription } from './RunContentQueryToolCallDescription';
import { ScheduledDeliveryToolCallDescription } from './ScheduledDeliveryToolCallDescription';
import { SemanticLayerSearchToolCallDescription } from './SemanticLayerSearchToolCallDescription';
import {
    SqlChartToolCallDescription,
    type SqlChartToolArgs,
} from './SqlChartToolCallDescription';
import { SqlRunToolCallDescription } from './SqlRunToolCallDescription';

type ToolReadContentArgs = {
    slug?: string;
    documentUuid?: string;
    type?: ReadContentType | 'document';
};

type ToolEditContentArgs = {
    slug?: string;
    type?: 'dashboard' | 'chart' | 'sql_chart' | 'composer_chart' | 'document';
    patch?: unknown;
};

type ToolCreateContentArgs = {
    content?: { slug?: string; name?: string } & SqlChartToolArgs;
    type?: 'dashboard' | 'chart' | 'sql_chart' | 'composer_chart' | 'document';
};

export const ToolCallDescription: FC<{
    toolName: ToolName;
    toolCall: ToolCallSummary;
    toolResult?: AiAgentToolResult;
    /**
     * Live per-node execution statuses for a running composer pipeline,
     * keyed by nodeId. Only meaningful for the composer query tool; omitted for
     * persisted views, which render the pipeline without indicators.
     */
    composerNodeStatuses?: Record<string, ComposerQueryNodeStatus>;
    /** Approval target while this call's SQL awaits the user's decision. */
    approval?: SqlApprovalTarget;
}> = ({ toolName, toolCall, toolResult, composerNodeStatuses, approval }) => {
    const getUiString = useUiStrings();
    // Mid-stream the toolArgs payload can arrive before any input chunks have
    // been parsed. Casting an undefined value and reading fields throws, so
    // bail until args exist.
    if (!toolCall.toolArgs || typeof toolCall.toolArgs !== 'object') {
        return <> </>;
    }
    if (isToolWithoutDescription(toolName)) {
        return <> </>;
    }
    switch (toolName) {
        case 'findExplores':
            const toolArgsFindExplores = toolCall.toolArgs as
                | ToolFindExploresArgsV3
                | ToolFindExploresArgsV2
                | ToolFindExploresArgsV1;
            return (
                <ExploreToolCallDescription
                    exploreName={
                        'exploreName' in toolArgsFindExplores
                            ? toolArgsFindExplores.exploreName
                            : null
                    }
                    searchQuery={
                        'searchQuery' in toolArgsFindExplores
                            ? toolArgsFindExplores.searchQuery
                            : null
                    }
                />
            );
        case 'findFields':
            const toolArgsFindFields = toolCall.toolArgs as ToolFindFieldsArgs;
            return (
                <FieldSearchToolCallDescription
                    searchQueries={toolArgsFindFields.fieldSearchQueries}
                />
            );
        case 'discoverFields':
            const discoverFieldsArgs = toolCall.toolArgs as DiscoverFieldsInput;
            return (
                <DiscoverFieldsToolCallDescription
                    userQuery={discoverFieldsArgs.userQuery}
                />
            );
        case 'grepFields':
            const grepFieldsArgs = toolCall.toolArgs as ToolGrepFieldsArgs;
            return (
                <GrepFieldsToolCallDescription
                    patterns={grepFieldsArgs.patterns ?? []}
                    exploreName={grepFieldsArgs.exploreName}
                />
            );
        case 'getMetadata':
            const getMetadataArgs = toolCall.toolArgs as ToolGetMetadataArgs;
            return (
                <GetMetadataToolCallDescription
                    requests={getMetadataArgs.requests ?? []}
                />
            );
        case 'searchFieldValues':
            const searchFieldValuesArgs =
                toolCall.toolArgs as ToolSearchFieldValuesArgs;
            return (
                <FieldValuesSearchToolCallDescription
                    fieldId={searchFieldValuesArgs.fieldId}
                    query={searchFieldValuesArgs.query}
                />
            );
        case 'findContent':
            const findContentToolArgs =
                toolCall.toolArgs as ToolFindContentArgs;
            return (
                <ContentSearchToolCallDescription
                    searchType="content"
                    searchQueries={findContentToolArgs.searchQueries}
                />
            );
        case 'findDashboards':
            const findDashboardsToolArgs =
                toolCall.toolArgs as ToolFindDashboardsArgs;
            return (
                <ContentSearchToolCallDescription
                    searchType="dashboards"
                    searchQueries={
                        findDashboardsToolArgs.dashboardSearchQueries
                    }
                />
            );
        case 'findCharts':
            const findChartsToolArgs = toolCall.toolArgs as ToolFindChartsArgs;
            return (
                <ContentSearchToolCallDescription
                    searchType="charts"
                    searchQueries={findChartsToolArgs.chartSearchQueries}
                />
            );
        case 'getDashboardCharts':
            const getDashboardChartsArgs =
                toolCall.toolArgs as ToolGetDashboardChartsArgs;
            return (
                <DashboardChartsToolCallDescription
                    dashboardName={
                        getDashboardChartsArgs.dashboardName ??
                        getDashboardChartsArgs.dashboardUuid
                    }
                    page={getDashboardChartsArgs.page ?? null}
                />
            );
        case 'generateDashboard':
            const dashboardToolArgs = toolCall.toolArgs as ToolDashboardV2Args;
            return (
                <DashboardToolCallDescription
                    title={dashboardToolArgs.title}
                    description={dashboardToolArgs.description}
                />
            );
        case 'generateVisualization':
        case 'runQuery':
            // Persisted args may be V1 or V2; normalize to V2 so the
            // description reads everything from queryConfig.
            const rawQueryToolArgs = toolCall.toolArgs as
                | ToolRunQueryArgsV1
                | ToolRunQueryArgsV2;
            const queryToolArgs = isRunQueryArgsV1(rawQueryToolArgs)
                ? migrateRunQueryArgsV1ToV2(rawQueryToolArgs)
                : rawQueryToolArgs;
            return (
                <QueryResultToolCallDescription
                    title={queryToolArgs.title}
                    queryConfig={queryToolArgs.queryConfig}
                    chartConfig={queryToolArgs.chartConfig}
                />
            );
        case 'runSql':
            const sqlToolArgs = toolCall.toolArgs as ToolRunSqlArgs;
            return (
                <SqlRunToolCallDescription
                    sql={sqlToolArgs.sql}
                    limit={sqlToolArgs.limit}
                    approval={approval}
                />
            );
        case 'query':
        case 'runComposerQueries':
            const composerToolArgs =
                toolCall.toolArgs as ToolComposerQueriesArgs;
            return (
                <ComposerQueriesToolCallDescription
                    queries={composerToolArgs.queries ?? []}
                    nodeStatuses={composerNodeStatuses}
                    approval={approval}
                />
            );
        case 'readContent':
            const readContentToolArgs =
                toolCall.toolArgs as ToolReadContentArgs;
            const readContentIdentifier =
                readContentToolArgs.slug ?? readContentToolArgs.documentUuid;
            return readContentIdentifier && readContentToolArgs.type ? (
                <ContentEditorToolCallDescription
                    action="read"
                    slug={readContentIdentifier}
                    type={readContentToolArgs.type}
                />
            ) : (
                <> </>
            );
        case 'editContent':
            const editContentToolArgs =
                toolCall.toolArgs as ToolEditContentArgs;
            if (
                editContentToolArgs.type === 'sql_chart' &&
                editContentToolArgs.slug
            ) {
                return (
                    <SqlChartToolCallDescription
                        action="edit"
                        slug={editContentToolArgs.slug}
                        chart={{
                            sql:
                                getPatchedSql(editContentToolArgs.patch) ??
                                undefined,
                        }}
                        approval={approval ?? null}
                    />
                );
            }
            if (
                editContentToolArgs.type === 'composer_chart' &&
                editContentToolArgs.slug &&
                approval
            ) {
                return (
                    <SqlChartToolCallDescription
                        action="edit"
                        slug={editContentToolArgs.slug}
                        title={getUiString('aiAgent.composer.updateChart')}
                        chart={{
                            sql:
                                getSqlApprovalSql(editContentToolArgs) ??
                                undefined,
                        }}
                        approval={approval}
                    />
                );
            }
            return editContentToolArgs.slug && editContentToolArgs.type ? (
                <ContentEditorToolCallDescription
                    action="edit"
                    slug={editContentToolArgs.slug}
                    type={editContentToolArgs.type}
                />
            ) : (
                <> </>
            );
        case 'createContent':
            const createContentToolArgs =
                toolCall.toolArgs as ToolCreateContentArgs;
            if (
                createContentToolArgs.type === 'sql_chart' &&
                createContentToolArgs.content?.slug
            ) {
                return (
                    <SqlChartToolCallDescription
                        action="create"
                        slug={createContentToolArgs.content.slug}
                        chart={createContentToolArgs.content}
                        approval={approval ?? null}
                    />
                );
            }
            // A composer chart from a node has no slug until it is saved.
            const createdMetadata =
                toolResult && 'metadata' in toolResult
                    ? toolResult.metadata
                    : null;
            const createdSlug =
                createContentToolArgs.content?.slug ??
                (createdMetadata?.status === 'success' &&
                'slug' in createdMetadata &&
                typeof createdMetadata.slug === 'string'
                    ? createdMetadata.slug
                    : createContentToolArgs.content?.name);
            if (createContentToolArgs.type === 'composer_chart' && approval) {
                return (
                    <SqlChartToolCallDescription
                        action="create"
                        slug={createdSlug ?? ''}
                        title={getUiString('aiAgent.composer.saveChart')}
                        chart={{
                            sql:
                                getSqlApprovalSql(createContentToolArgs) ??
                                undefined,
                        }}
                        approval={approval}
                    />
                );
            }
            return createdSlug && createContentToolArgs.type ? (
                <ContentEditorToolCallDescription
                    action="create"
                    slug={createdSlug}
                    type={createContentToolArgs.type}
                />
            ) : (
                <> </>
            );
        case 'listWarehouseTables':
            const listWarehouseTablesArgs =
                toolCall.toolArgs as ToolListWarehouseTablesArgs;
            return (
                <ListWarehouseTablesToolCallDescription
                    schema={listWarehouseTablesArgs.schema ?? null}
                    search={listWarehouseTablesArgs.search ?? null}
                />
            );
        case 'listContent':
            const listContentArgs = toolCall.toolArgs as ToolListContentArgs;
            return (
                <ListContentToolCallDescription
                    page={listContentArgs.page}
                    spaceSlug={listContentArgs.spaceSlug}
                />
            );
        case 'runContentQuery':
            const runContentQueryArgs =
                toolCall.toolArgs as ToolRunContentQueryArgs;
            return (
                <RunContentQueryToolCallDescription
                    source={runContentQueryArgs.source}
                    approval={approval}
                />
            );
        case 'describeWarehouseTable':
            const describeWarehouseTableArgs =
                toolCall.toolArgs as ToolDescribeWarehouseTableArgs;
            return (
                <DescribeWarehouseTableToolCallDescription
                    table={describeWarehouseTableArgs.table}
                    schema={describeWarehouseTableArgs.schema ?? null}
                />
            );
        case 'getKnowledgeDocumentContent':
            const getKnowledgeDocumentContentArgs =
                toolCall.toolArgs as ToolGetKnowledgeDocumentContentArgs;
            const knowledgeDocumentOutput = toolCall.toolOutput as
                | ToolGetKnowledgeDocumentContentOutput
                | undefined;
            return (
                <KnowledgeDocumentToolCallDescription
                    documentUuid={getKnowledgeDocumentContentArgs.documentUuid}
                    toolOutput={knowledgeDocumentOutput}
                />
            );
        case 'searchSemanticLayer':
            const searchSemanticLayerArgs =
                toolCall.toolArgs as ToolSearchSemanticLayerArgs;
            return (
                <SemanticLayerSearchToolCallDescription
                    page={searchSemanticLayerArgs.page}
                    searchQuery={searchSemanticLayerArgs.searchQuery}
                    type={searchSemanticLayerArgs.type}
                />
            );
        case 'analyzeFieldImpact':
            const analyzeFieldImpactArgs =
                toolCall.toolArgs as ToolAnalyzeFieldImpactArgs;
            return (
                <FieldImpactToolCallDescription
                    fieldId={analyzeFieldImpactArgs.fieldId}
                />
            );
        case 'exploreRepo':
            const toolArgsExploreRepo = toolCall.toolArgs as {
                command?: string;
            };
            return (
                <RepoShellToolCallDescription
                    command={toolArgsExploreRepo.command ?? null}
                />
            );
        case 'loadSkill': {
            const args = toolCall.toolArgs as Partial<ToolLoadSkillArgs>;
            const servedSkill =
                toolResult &&
                toolResult.toolName === 'loadSkill' &&
                'metadata' in toolResult
                    ? (toolResult.metadata as ToolLoadSkillOutput['metadata'])
                          .skill
                    : undefined;
            return (
                <LoadSkillToolCallDescription
                    name={args.name ?? null}
                    resourceName={args.resourceName ?? null}
                    servedSkill={servedSkill ?? null}
                />
            );
        }
        case 'createScheduledDelivery': {
            const args = toolCall.toolArgs as { name?: string };
            const metadata =
                toolResult &&
                toolResult.toolName === 'createScheduledDelivery' &&
                'metadata' in toolResult
                    ? (toolResult.metadata as ToolCreateScheduledDeliveryOutput['metadata'])
                    : undefined;
            return (
                <ScheduledDeliveryToolCallDescription
                    name={args.name ?? null}
                    href={metadata?.status === 'success' ? metadata.href : null}
                />
            );
        }
        default:
            return assertUnreachable(toolName, `Unknown tool name ${toolName}`);
    }
};
