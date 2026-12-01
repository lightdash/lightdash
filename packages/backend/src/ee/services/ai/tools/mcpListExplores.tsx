import {
    ApiSourceExplore,
    Explore,
    listExploresToolDefinition,
    LIVE_INTEGRATION_CATALOG,
    mcpToolListExploresOutputSchema,
} from '@lightdash/common';
import { tool } from 'ai';
import { getLiveQueryRules } from '../../../../services/QuerySourceService/live/queryRules';
import {
    UNAVAILABLE_LIVE_SOURCE_REASONS,
    UNAVAILABLE_LIVE_SOURCE_RULES,
} from '../prompts/liveSourceAvailability';
import type { AgentUnavailableLiveSource } from '../types/aiAgent';
import { getExploreRequiredFilters } from '../utils/requiredFilters';
import { toModelOutput } from '../utils/toModelOutput';
import { toolErrorHandler } from '../utils/toolErrorHandler';
import { xmlBuilder } from '../xmlBuilder';

type Dependencies = {
    listExplores: () => Promise<Explore[]>;
    /** Connected live data sources the caller can't query, so the client can explain them. */
    listUnavailableLiveSources?: () => Promise<AgentUnavailableLiveSource[]>;
};

const toolDefinition = listExploresToolDefinition.for('mcp');

/**
 * A live data source explore reads its integration's API at query time, so
 * external agents need its rules to build a query the API accepts.
 */
const renderLiveDataSource = (apiSource: ApiSourceExplore) => {
    const rules = getLiveQueryRules(apiSource);
    return (
        <liveDataSource
            integration={rules.integration}
            maxRows={rules.maxRows}
            maxDimensions={apiSource.maxDimensions ?? undefined}
            maxMetrics={apiSource.maxMetrics ?? undefined}
            orFilters={apiSource.filterGroups.or}
            nestedFilters={apiSource.filterGroups.nested}
        >
            <rule>
                Each query calls the integration live and returns aggregated
                rows: metrics broken down by dimensions. Funnels, retention,
                user paths, table calculations, custom metrics, pivots, date
                zoom and underlying data are not available.
            </rule>
            {apiSource.dateRange && (
                <dateRange
                    fieldId={apiSource.dateRange.fieldId}
                    defaultDays={apiSource.dateRange.defaultDays}
                >
                    {`Filter on this field for the period asked about. Without a filter, the query reads the last ${apiSource.dateRange.defaultDays} days.`}
                </dateRange>
            )}
            <filterableFields>
                {Object.entries(rules.filterOperators)
                    .filter(([, operators]) => operators.length > 0)
                    .map(([fieldId, operators]) => (
                        <field
                            fieldId={fieldId}
                            operators={operators.join(',')}
                        />
                    ))}
            </filterableFields>
            {rules.incompatible.length > 0 && (
                <incompatibleFields>
                    {rules.incompatible.map((incompatibility) => (
                        <incompatible
                            fields={incompatibility.fields.join(',')}
                            with={incompatibility.with.join(',')}
                            selectedOnly={incompatibility.selectedOnly}
                        >
                            {incompatibility.reason}
                        </incompatible>
                    ))}
                </incompatibleFields>
            )}
        </liveDataSource>
    );
};

const renderExplore = (explore: Explore) => {
    const requiredFilters = getExploreRequiredFilters(explore);

    return (
        <explore
            name={explore.name}
            label={explore.label}
            baseTable={explore.baseTable}
            type={explore.apiSource ? 'liveDataSource' : undefined}
        >
            {explore.apiSource && renderLiveDataSource(explore.apiSource)}
            {explore.apiSource &&
                [explore.aiHint ?? []]
                    .flat()
                    .map((hint) => <aiHint>{hint}</aiHint>)}
            {explore.tags && explore.tags.length > 0 && (
                <tags>
                    {explore.tags.map((tag) => (
                        <tag>{tag}</tag>
                    ))}
                </tags>
            )}
            <joinedTables count={explore.joinedTables.length}>
                {explore.joinedTables.map((joinedTable) => (
                    <table>{joinedTable.table}</table>
                ))}
            </joinedTables>
            {requiredFilters.length > 0 && (
                <requiredFilters count={requiredFilters.length}>
                    {requiredFilters.map((filter) => (
                        <filter
                            fieldId={filter.fieldId}
                            fieldRef={filter.fieldRef}
                            tableName={filter.tableName}
                            operator={filter.operator}
                            values={JSON.stringify(filter.values ?? [])}
                            settings={
                                filter.settings
                                    ? JSON.stringify(filter.settings)
                                    : undefined
                            }
                            required={filter.required}
                        />
                    ))}
                </requiredFilters>
            )}
        </explore>
    );
};

const renderUnavailableLiveSources = (
    unavailable: AgentUnavailableLiveSource[],
) => (
    <unavailableLiveDataSources count={unavailable.length}>
        {UNAVAILABLE_LIVE_SOURCE_RULES.map((rule) => (
            <rule>{rule}</rule>
        ))}
        {unavailable.map(({ name, connector, reason }) => (
            <liveDataSource
                name={name}
                integration={LIVE_INTEGRATION_CATALOG[connector].agentLabel}
            >
                {UNAVAILABLE_LIVE_SOURCE_REASONS[reason]}
            </liveDataSource>
        ))}
    </unavailableLiveDataSources>
);

export const getMcpListExplores = ({
    listExplores,
    listUnavailableLiveSources = async () => [],
}: Dependencies) =>
    tool({
        description: toolDefinition.description,
        inputSchema: toolDefinition.inputSchema,
        execute: async () => {
            try {
                const [explores, unavailable] = await Promise.all([
                    listExplores(),
                    listUnavailableLiveSources(),
                ]);

                return {
                    result: [
                        (
                            <explores count={explores.length}>
                                {explores.map((explore) =>
                                    renderExplore(explore),
                                )}
                            </explores>
                        ).toString(),
                        ...(unavailable.length > 0
                            ? [
                                  renderUnavailableLiveSources(
                                      unavailable,
                                  ).toString(),
                              ]
                            : []),
                    ].join('\n'),
                    metadata: {
                        status: 'success',
                    },
                };
            } catch (error) {
                return {
                    result: toolErrorHandler(error, 'Error listing explores'),
                    metadata: {
                        status: 'error',
                    },
                };
            }
        },
        toModelOutput: ({ output }) => toModelOutput(output),
    });
