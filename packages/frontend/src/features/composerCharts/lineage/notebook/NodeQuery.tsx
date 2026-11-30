import {
    assertUnreachable,
    formatSql,
    friendlyName,
    getItemMap,
    getMergeCompiledSqlText,
    getMergeNodeMergeQuery,
    getMergeNodeParameters,
    metricQueryOfSemanticNode,
    QuerySourceType,
    WarehouseTypes,
    type MergeSourceQuery,
    type SemanticLayerSourceQuery,
    type SourceQuery,
} from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Collapse,
    Group,
    HoverCard,
    Loader,
    ScrollArea,
    Text,
    Tooltip,
    UnstyledButton,
} from '@mantine/core';
import {
    createReactComponent,
    IconChevronRight,
    IconCode,
    type Icon,
} from '@tabler/icons-react';
import { clsx } from 'clsx';
import { useId, useMemo, useState, type FC } from 'react';
import CodeBlock from '../../../../components/common/CodeBlock/CodeBlock';
import { TableIcon } from '../../../../components/common/ContentIcons';
import InlineErrorState from '../../../../components/common/InlineErrorState';
import MantineIcon from '../../../../components/common/MantineIcon';
import { ItemDetailMarkdown } from '../../../../components/Explorer/ExploreTree/TableTree/ItemDetailPreview';
import { useUiStrings } from '../../../../ee/providers/Embed/useUiStrings';
import { useCompiledSqlFromMetricQuery } from '../../../../hooks/useCompiledSql';
import { useExploreByProjectUuid } from '../../../../hooks/useExplore';
import { useExploreWarehouseConnection } from '../../../../hooks/useExploreWarehouseConnection';
import { useCompiledMergeQuery } from '../../hooks/useAiMergeCompiledSql';
import { useComposerRunParameters } from '../composerRunParametersContext';
import { SemanticNodeDetails } from '../SemanticNodeDetails';
import { isLongCode } from './codeCollapse';
import styles from './PipelineNotebook.module.css';
import { hasQueryDetails, type QueryPanel } from './semanticQueryOf';

type CellCode = { code: string; language: 'sql' | 'python' };

const codeOf = (
    query: Exclude<SourceQuery, SemanticLayerSourceQuery | MergeSourceQuery>,
): CellCode => {
    switch (query.sourceType) {
        case QuerySourceType.SQL:
            return { code: formatSql(query.sql), language: 'sql' };
        case QuerySourceType.DUCKDB:
        case QuerySourceType.EXTERNAL:
            return {
                code: formatSql(query.sql, WarehouseTypes.DUCKDB),
                language: 'sql',
            };
        case QuerySourceType.PYTHON:
            return { code: query.code, language: 'python' };
        case QuerySourceType.API:
            return { code: query.payload.query, language: 'sql' };
        default:
            return assertUnreachable(query, 'Unknown source type');
    }
};

// Long code opens as a short preview; copy still copies all of it.
const NotebookCode: FC<CellCode> = ({ code, language }) => {
    const getUiString = useUiStrings();
    const codeId = useId();
    const [expanded, setExpanded] = useState(false);
    if (!isLongCode(code)) {
        return <CodeBlock code={code} language={language} />;
    }
    return (
        <>
            <Box
                id={codeId}
                className={styles.collapsibleCode}
                data-collapsed={!expanded}
            >
                <CodeBlock
                    code={code}
                    language={language}
                    expanded={expanded}
                    classNames={{ showCodeButton: styles.nativeExpandButton }}
                />
            </Box>
            <UnstyledButton
                className={styles.codeToggle}
                aria-expanded={expanded}
                aria-controls={codeId}
                onClick={() => setExpanded((open) => !open)}
            >
                <MantineIcon
                    icon={IconChevronRight}
                    size={14}
                    className={clsx(
                        styles.chevron,
                        expanded && styles.chevronOpen,
                    )}
                />
                <Text component="span" fz="xs" c="dimmed">
                    {getUiString(
                        expanded
                            ? 'aiAgent.composer.node.showLessCode'
                            : language === 'sql'
                              ? 'aiAgent.composer.node.showFullSql'
                              : 'aiAgent.composer.node.showFullCode',
                    )}
                </Text>
            </UnstyledButton>
        </>
    );
};

// Semantic nodes carry no SQL; mount only once shown, compiling is a fetch.
const CompiledSql: FC<{
    query: SemanticLayerSourceQuery;
    projectUuid: string;
}> = ({ query, projectUuid }) => {
    const getUiString = useUiStrings();
    const runParameters = useComposerRunParameters();
    const metricQuery = useMemo(
        () => metricQueryOfSemanticNode(query),
        [query],
    );
    const { data, error, refetch } = useCompiledSqlFromMetricQuery({
        tableName: query.exploreName,
        projectUuid,
        metricQuery,
        pivotConfiguration: query.pivotConfiguration,
        parameters: query.nodeId ? runParameters?.[query.nodeId] : undefined,
    });
    if (data) {
        return <NotebookCode code={formatSql(data.query)} language="sql" />;
    }
    return error ? (
        <InlineErrorState
            message={getUiString('aiAgent.composer.semanticNode.compileError')}
            onRetry={() => void refetch()}
        />
    ) : (
        <Compiling />
    );
};

const Compiling: FC = () => {
    const getUiString = useUiStrings();
    return (
        <Group gap="xs" p="sm">
            <Loader size="xs" color="ldGray.6" />
            <Text fz="xs" c="dimmed">
                {getUiString('aiAgent.composer.semanticNode.compiling')}
            </Text>
        </Group>
    );
};

const getMergeCompileRequest = (
    query: MergeSourceQuery,
    reads: SourceQuery[],
) => {
    const mergeQuery = getMergeNodeMergeQuery(query, reads);
    if (!mergeQuery) return null;
    try {
        return {
            mergeQuery,
            parameters: getMergeNodeParameters(query, reads),
        };
    } catch {
        // Sources that set a parameter differently cannot compile
        return null;
    }
};

// Each step's SQL, then the join, as the Explorer's SQL view shows a merge.
const MergeCompiledSql: FC<{
    query: MergeSourceQuery;
    reads: SourceQuery[];
    projectUuid: string;
}> = ({ query, reads, projectUuid }) => {
    const getUiString = useUiStrings();
    const request = getMergeCompileRequest(query, reads);
    const { warehouseType } = useExploreWarehouseConnection(
        request?.mergeQuery.sources[0]?.metricQuery.exploreName ?? null,
        projectUuid,
    );
    const { data, error, refetch } = useCompiledMergeQuery(
        projectUuid,
        request?.mergeQuery ?? null,
        request?.parameters,
    );
    const compileError = getUiString('aiAgent.composer.mergeNode.compileError');
    if (!request) return <InlineErrorState message={compileError} />;
    if (error) {
        return (
            <InlineErrorState
                message={compileError}
                onRetry={() => void refetch()}
            />
        );
    }
    if (!data) return <Compiling />;
    const sql = getMergeCompiledSqlText(data, warehouseType ?? undefined);
    // A merge that would give wrong numbers compiles to its reasons, as in the Explorer
    return sql ? (
        <NotebookCode code={sql} language="sql" />
    ) : (
        <InlineErrorState
            message={
                data.errors.map(({ message }) => message).join(' ') ||
                compileError
            }
        />
    );
};

const ToolbarToggle: FC<{
    label: string;
    icon: Icon;
    open: boolean;
    onToggle: () => void;
}> = ({ label, icon, open, onToggle }) => (
    <Tooltip label={label}>
        <ActionIcon
            size="sm"
            aria-label={label}
            aria-expanded={open}
            onClick={onToggle}
        >
            <MantineIcon icon={icon} />
        </ActionIcon>
    </Tooltip>
);

// Tabler has no filter-lines icon: three lines narrowing to a point.
const IconFilterLines = createReactComponent(
    'outline',
    'filter-lines',
    'IconFilterLines',
    [
        ['path', { d: 'M4 6h16', key: 'svg-0' }],
        ['path', { d: 'M7 12h10', key: 'svg-1' }],
        ['path', { d: 'M10 18h4', key: 'svg-2' }],
    ],
);

type CellQueryProps = {
    query: SourceQuery;
    /** The queries of the steps it reads. */
    reads: SourceQuery[];
    projectUuid: string;
    canViewSql: boolean;
    /** Outside a thread the SQL compiles from the saved step, not the run, so it says so. */
    labelsSavedSql: boolean;
    openPanels: ReadonlySet<QueryPanel>;
};

const SavedSqlNote: FC = () => {
    const getUiString = useUiStrings();
    // The chart page has no dashboard, and its semantic SQL compiles with the run's values
    if (useComposerRunParameters()) return null;
    return (
        <Text fz="xs" c="dimmed" px="sm" pt="xs">
            {getUiString('tile.composerChart.lineageSavedSql')}
        </Text>
    );
};

// Labels fall back to field ids, so a failed explore load stays silent.
const useNodeExplore = (query: SemanticLayerSourceQuery, projectUuid: string) =>
    useExploreByProjectUuid(query.exploreName, projectUuid, {
        onError: () => {},
    }).data;

/** The explore a semantic cell reads, with its description on hover. */
export const ExploreSource: FC<{
    query: SemanticLayerSourceQuery;
    projectUuid: string;
}> = ({ query, projectUuid }) => {
    const explore = useNodeExplore(query, projectUuid);
    const label = explore?.label ?? friendlyName(query.exploreName);
    const description = explore?.tables[explore.baseTable]?.description;
    return (
        <HoverCard
            openDelay={300}
            keepMounted={false}
            withArrow
            disabled={!description}
            position="top"
        >
            <HoverCard.Target>
                <Group gap={4} wrap="nowrap" miw={0} className={styles.source}>
                    <MantineIcon icon={TableIcon} size={14} stroke={1.5} />
                    <Text fz="xs" fw={500} truncate>
                        {label}
                    </Text>
                </Group>
            </HoverCard.Target>
            <HoverCard.Dropdown p="xs" miw={300} maw={400}>
                <ScrollArea.Autosize mah={300}>
                    {description && <ItemDetailMarkdown source={description} />}
                </ScrollArea.Autosize>
            </HoverCard.Dropdown>
        </HoverCard>
    );
};

export const MergeCellToggles: FC<{
    canViewSql: boolean;
    openPanels: ReadonlySet<QueryPanel>;
    onTogglePanel: (panel: QueryPanel) => void;
}> = ({ canViewSql, openPanels, onTogglePanel }) => {
    const getUiString = useUiStrings();
    return (
        <Group gap="xxs" wrap="nowrap">
            <ToolbarToggle
                label={getUiString('aiAgent.composer.mergeNode.setup')}
                icon={IconFilterLines}
                open={openPanels.has('details')}
                onToggle={() => onTogglePanel('details')}
            />
            {canViewSql && (
                <ToolbarToggle
                    label={getUiString('aiAgent.composer.node.sqlQuery')}
                    icon={IconCode}
                    open={openPanels.has('sql')}
                    onToggle={() => onTogglePanel('sql')}
                />
            )}
        </Group>
    );
};

/** Toggles for a semantic cell's query views. */
export const CellQueryToggles: FC<{
    query: SemanticLayerSourceQuery;
    canViewSql: boolean;
    openPanels: ReadonlySet<QueryPanel>;
    onTogglePanel: (panel: QueryPanel) => void;
}> = ({ query, canViewSql, openPanels, onTogglePanel }) => {
    const getUiString = useUiStrings();
    return (
        <Group gap="xxs" wrap="nowrap">
            {hasQueryDetails(query) && (
                <ToolbarToggle
                    label={getUiString(
                        'aiAgent.composer.semanticNode.metricQuery',
                    )}
                    icon={IconFilterLines}
                    open={openPanels.has('details')}
                    onToggle={() => onTogglePanel('details')}
                />
            )}
            {canViewSql && (
                <ToolbarToggle
                    label={getUiString('aiAgent.composer.node.sqlQuery')}
                    icon={IconCode}
                    open={openPanels.has('sql')}
                    onToggle={() => onTogglePanel('sql')}
                />
            )}
        </Group>
    );
};

const SemanticPanels: FC<
    Omit<CellQueryProps, 'query' | 'reads'> & {
        query: SemanticLayerSourceQuery;
    }
> = ({ query, projectUuid, canViewSql, labelsSavedSql, openPanels }) => {
    const explore = useNodeExplore(query, projectUuid);
    const fieldsMap = useMemo(
        () =>
            explore
                ? getItemMap(
                      explore,
                      query.additionalMetrics,
                      query.tableCalculations,
                      query.customDimensions,
                  )
                : {},
        [explore, query],
    );
    const metricQuery = useMemo(
        () => metricQueryOfSemanticNode(query),
        [query],
    );
    return (
        <>
            <Collapse expanded={openPanels.has('details')}>
                <Box className={styles.panel}>
                    <SemanticNodeDetails
                        metricQuery={metricQuery}
                        fieldsMap={fieldsMap}
                        parameters={query.parameters ?? {}}
                    />
                </Box>
            </Collapse>
            {canViewSql && openPanels.has('sql') && (
                <Box className={styles.codePanel}>
                    {labelsSavedSql && <SavedSqlNote />}
                    <CompiledSql query={query} projectUuid={projectUuid} />
                </Box>
            )}
        </>
    );
};

/** Semantic query views when toggled open; a code cell's code, always. */
export const CellQueryPanels: FC<CellQueryProps> = ({
    query,
    reads,
    ...props
}) => (
    <Box className={styles.panels}>
        {query.sourceType === QuerySourceType.SEMANTIC_LAYER ? (
            <SemanticPanels query={query} {...props} />
        ) : query.sourceType === QuerySourceType.MERGE ? (
            props.canViewSql &&
            props.openPanels.has('sql') && (
                <Box className={styles.codePanel}>
                    {props.labelsSavedSql && <SavedSqlNote />}
                    <MergeCompiledSql
                        query={query}
                        reads={reads}
                        projectUuid={props.projectUuid}
                    />
                </Box>
            )
        ) : (
            props.canViewSql && (
                <Box className={styles.codePanel}>
                    <NotebookCode {...codeOf(query)} />
                </Box>
            )
        )}
    </Box>
);
