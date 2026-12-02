import {
    ActionIcon,
    Anchor,
    Box,
    Group,
    Text,
    TextInput,
    Title,
    Tooltip,
} from '@mantine/core';
import {
    IconChevronRight,
    IconCode,
    IconFileCode,
    IconListDetails,
    IconSearch,
    IconX,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import { uniqBy } from 'es-toolkit/compat';
import {
    Fragment,
    useContext,
    useEffect,
    useRef,
    useState,
    type FC,
    type ReactNode,
} from 'react';
import { useSearchParams } from 'react-router';
import { AiMarkdown } from '../../components/common/AiMarkdown';
import { CopyActionIcon } from '../../components/common/CopyActionIcon';
import MantineIcon from '../../components/common/MantineIcon';
import TruncatedText from '../../components/common/TruncatedText';
import useHealth from '../../hooks/health/useHealth';
import { useExploreByProjectUuid } from '../../hooks/useExplore';
import { useTableFields } from '../sqlRunner/hooks/useTableFields';
import { AddSourceButton } from './AddSourceButton';
import { CodeSnippet } from './CodeSnippet';
import { DraftMarksContext } from './draftMarks';
import { JoinDiagram } from './JoinDiagram';
import { KindTypeIcon } from './KindTypeIcon';
import { LineCounts } from './LineCounts';
import { getExplore, getSource, type Explore, type Field } from './model';
import { CHANGE_KIND_LABELS, VIEW_PARAM } from './modelCode';
import { ModelPreAggregates } from './ModelPreAggregates';
import { HistoryPane } from './ModelTabs';
import { MOD_KEY } from './pierreEditor';
import { ProtoFieldCode, type DbtEdit, type FieldWord } from './ProtoFieldCode';
import { findModelField, useModelFiles } from './protoFiles';
import { ProtoFileSearchContext, protoPlace } from './protoFlag';
import { useUnsavedFields } from './protoUnsaved';
import { FieldTypeIcon, NodeIcon } from './shared';
import { useAddToStudioChat } from './studioChatRefs';
import classes from './StudioProto.module.css';
import { tableReference, useCatalogTables } from './useCatalogTables';
import { useExploreFields } from './useExploreFields';
import {
    useAppliesAsPullRequest,
    useKeepsSemanticLayerDraft,
    useSemanticLayerModel,
} from './useSemanticLayerModel';
import { type ViewModel } from './useSemanticStudio';
import { findCheckedOutModel, useStudioCheckout } from './useStudioCheckout';
import { fileNameOf, SOURCE_PARAM, useStudioSources } from './useStudioSources';
import railClasses from './WorkbenchRail.module.css';

const selectedExploreId = (view: ViewModel) =>
    view.selected?.type === 'explore' || view.selected?.type === 'field'
        ? view.selected.exploreId
        : null;

/** Where a model's code is: the model, and its file's path where the project is a repository. */
export type FilesTarget = {
    model: string;
    path: string | null;
    /** The field to land on in the file; null for the file's top. */
    field: string | null;
};

const ROWS_AT_ONCE = 200;

// The rest of a long list, one page nearer each time; search is the faster way to one row
const MoreRows: FC<{
    depth: 1 | 2;
    shown: number;
    total: number;
    onMore: () => void;
}> = ({ depth, shown, total, onMore }) =>
    shown < total ? (
        <button
            type="button"
            className={classes.row}
            data-depth={depth}
            data-quiet
            onClick={onMore}
        >
            <Text fz={12} c="dimmed" inherit>
                Show {Math.min(ROWS_AT_ONCE, total - shown)} more of{' '}
                {(total - shown).toLocaleString()}
            </Text>
        </button>
    ) : null;

/** A group's heading. Headings stack at the top once scrolled past and at the bottom until reached, so every group is one click away. */
const SectionHeader: FC<{
    label: string;
    count: number;
    isOpen: boolean;
    /** How many headings sit above and below this one in the list. */
    above: 0 | 1;
    below: 0 | 1;
    onToggle: () => void;
}> = ({ label, count, isOpen, above, below, onToggle }) => (
    <>
        <span className={classes.sectionAnchor} data-above={above} />
        <button
            type="button"
            className={classes.row}
            data-section
            data-above={above}
            data-below={below}
            aria-expanded={isOpen}
            onClick={(event) => {
                const anchor = event.currentTarget.previousElementSibling;
                onToggle();
                // Opened from the bottom of the list, its contents come up to meet you
                if (!isOpen) {
                    requestAnimationFrame(() =>
                        anchor?.scrollIntoView({
                            block: 'start',
                            behavior: window.matchMedia(
                                '(prefers-reduced-motion: reduce)',
                            ).matches
                                ? 'auto'
                                : 'smooth',
                        }),
                    );
                }
            }}
        >
            <MantineIcon
                icon={IconChevronRight}
                size={12}
                color="dimmed"
                className={classes.chevron}
            />
            <Text truncate inherit fw={500} flex={1}>
                {label}
            </Text>
            <Text fz={11} c="dimmed">
                {count}
            </Text>
        </button>
    </>
);

/** Prototype: the warehouse is the tree; its models come first, then the tables nothing models yet. */
type RailProps = {
    view: ViewModel;
    openTable: string | null;
    onOpenTable: (reference: string) => void;
    /** Opens a file beside the list; null where the project has no files to show. */
    onOpenFiles: ((target: FilesTarget) => void) | null;
    openFile: string | null;
    /** Where the bar's status and actions render, now that the bar is gone. */
    onStatusSlot: (element: HTMLElement | null) => void;
    onActionsSlot: (element: HTMLElement | null) => void;
    /** Lines the draft adds and removes, by model. */
    counts: Map<string, { additions: number; deletions: number }>;
    /** In the code view: the project's file tree, shown under the models, which then open as files. */
    codeFiles: ReactNode | null;
    /** On a project that keeps its YAML in the app: the models that have a file there. Ones deployed from outside have none. */
    appFiles: string[];
    /** The model whose code is open, when the code view is. */
    codeModel: string | null;
};

const Rail: FC<
    RailProps & {
        repoFiles: string[] | null;
        /** The open model's files in a repository, found by its real paths. */
        openFiles: string[];
    }
> = ({
    view,
    openTable,
    onOpenTable,
    onOpenFiles,
    openFile,
    onStatusSlot,
    onActionsSlot,
    counts,
    codeFiles,
    appFiles,
    codeModel,
    repoFiles,
    openFiles,
}) => {
    const drafted = useContext(DraftMarksContext).kinds;
    const {
        schemas: catalog,
        modelsOf,
        hasSeveralDatabases,
    } = useCatalogTables(view.project.id);
    const [search, setSearch] = useState('');
    const [toggled, setToggled] = useState<Record<string, boolean>>({});
    const query = search.trim().toLowerCase();
    // The model whose page or file is open; its files show under it
    const openExplore =
        openTable !== null
            ? null
            : openFile
              ? (view.project.explores.find(({ name }) => name === codeModel)
                    ?.id ?? null)
              : selectedExploreId(view);
    const models = view.project.explores
        .filter(
            ({ sourceId }) =>
                getSource(view.project, sourceId).kind === 'modelled',
        )
        .filter(({ label, name }) =>
            `${label} ${name}`.toLowerCase().includes(query),
        )
        .sort((a, b) => a.label.localeCompare(b.label));
    const warehouse = view.tree.nodes.find(
        ({ ref }) => ref.type === 'kind' && ref.kind === 'modelled',
    );
    // Every table the connection sees, as SQL Runner lists them; the ones with a model say so
    const schemas = catalog
        .map((entry) => ({
            database: entry.database,
            schema: String(entry.schema),
            // A schema or database name finds its tables too
            tables: Object.keys(entry.tables).filter((name) =>
                `${entry.database}.${entry.schema}.${name}`
                    .toLowerCase()
                    .includes(query),
            ),
        }))
        .filter(({ tables }) => tables.length > 0);
    const tableCount = schemas.reduce(
        (sum, { tables }) => sum + tables.length,
        0,
    );
    // A lone schema has nothing to choose between, so it starts open; several stay closed until asked for or searched
    const hasOneSchema = catalog.length === 1;
    // With nothing modelled yet, the tables are what there is to look at
    const isRestOpen =
        toggled.rest ??
        (query !== '' || hasOneSchema || view.project.explores.length === 0);
    const areModelsOpen = toggled.models ?? true;
    // A long list is drawn a page at a time: thousands of rows at once make every keystroke wait
    const [limits, setLimits] = useState<Record<string, number>>({});
    const limitOf = (key: string) => limits[key] ?? ROWS_AT_ONCE;
    const showMore = (key: string) =>
        setLimits({ ...limits, [key]: limitOf(key) + ROWS_AT_ONCE });
    const listedModels = areModelsOpen || query !== '' ? models : [];
    const firstModels = listedModels.slice(0, limitOf('models'));
    // The open model is always in the list, however far down it sorts
    const openModelRow = listedModels.find(({ id }) => id === openExplore);
    const shownModels =
        openModelRow && !firstModels.includes(openModelRow)
            ? [...firstModels, openModelRow]
            : firstModels;
    const inCode = codeFiles !== null && onOpenFiles !== null;
    // A model's files: its YAML and SQL in a repository, or the one YAML the app keeps
    const filesOf = (explore: Explore) => {
        if (repoFiles === null)
            return appFiles.includes(explore.name)
                ? [{ name: `${explore.name}.yml`, path: null, isOpen: true }]
                : [];
        return (explore.id === openExplore ? openFiles : []).map((path) => ({
            name: fileNameOf(path),
            path,
            // A pair opens together, so both are open
            isOpen: path === openFile || openFiles.length === 2,
        }));
    };
    // Code stays code: there a model opens as its file, YAML first; one with no file opens as itself
    const openModel = (explore: Explore) => {
        const staysInCode = inCode && explore.id !== openExplore;
        if (
            staysInCode &&
            repoFiles === null &&
            appFiles.includes(explore.name)
        )
            onOpenFiles({ model: explore.name, path: null, field: null });
        else {
            // A repository model's files are known once its page loads, which then hands over to them
            protoPlace.wantsCode = staysInCode && repoFiles !== null;
            view.select({ type: 'explore', exploreId: explore.id });
        }
    };
    const chevron = (isOpen: boolean) => (
        <MantineIcon
            icon={IconChevronRight}
            size={12}
            color="dimmed"
            className={classes.chevron}
            data-open={isOpen || undefined}
        />
    );
    return (
        <Box className={railClasses.rail}>
            {/* A draft tints its line: its name to switch, then what to do with it; Published is only the name */}
            <Box className={classes.draftBlock}>
                <Box className={classes.railTop}>
                    <Box ref={onStatusSlot} className={classes.railStatus} />
                    <Box ref={onActionsSlot} className={classes.railActions} />
                </Box>
            </Box>
            <Box className={classes.railSearch}>
                <TextInput
                    size="xs"
                    variant="filled"
                    flex={1}
                    placeholder="Search"
                    aria-label={
                        inCode
                            ? 'Search models and files'
                            : 'Search models and tables'
                    }
                    leftSection={<MantineIcon icon={IconSearch} size={14} />}
                    rightSection={<AddSourceButton view={view} />}
                    rightSectionPointerEvents="all"
                    value={search}
                    onChange={(event) => setSearch(event.currentTarget.value)}
                />
            </Box>
            <Box
                className={`${railClasses.treeScroll} ${classes.railScroll}`}
                data-shares={(inCode && repoFiles !== null) || undefined}
                data-closed={(inCode && !areModelsOpen) || undefined}
            >
                <>
                    {warehouse && !inCode ? (
                        <button
                            type="button"
                            className={classes.row}
                            data-selected={
                                openTable === null &&
                                view.selectedKey === warehouse.key
                            }
                            onClick={() => view.select(warehouse.ref)}
                        >
                            <NodeIcon
                                project={view.project}
                                nodeRef={warehouse.ref}
                                size={14}
                            />
                            <Text truncate inherit fw={500}>
                                {warehouse.label}
                            </Text>
                        </button>
                    ) : null}
                    {/* No heading for a list with nothing in it */}
                    {view.project.explores.length > 0 ? (
                        <SectionHeader
                            label="Models"
                            count={models.length}
                            isOpen={areModelsOpen}
                            above={0}
                            below={!inCode && tableCount > 0 ? 1 : 0}
                            onToggle={() =>
                                setToggled({
                                    ...toggled,
                                    models: !areModelsOpen,
                                })
                            }
                        />
                    ) : null}
                    {shownModels.map((explore) => (
                        <Box key={explore.id}>
                            <button
                                type="button"
                                className={classes.row}
                                data-depth={1}
                                data-selected={
                                    explore.id === openExplore && !inCode
                                }
                                onClick={() => openModel(explore)}
                            >
                                <NodeIcon
                                    project={view.project}
                                    nodeRef={{
                                        type: 'explore',
                                        exploreId: explore.id,
                                    }}
                                    size={14}
                                />
                                <TruncatedText
                                    fz={13}
                                    maxWidth="100%"
                                    inherit
                                    miw={0}
                                    tooltipPosition="right"
                                    tooltipOpenDelay={400}
                                >
                                    {explore.label}
                                </TruncatedText>
                                {/* What the draft does to a model is said on its own row */}
                                {drafted.has(explore.id) ? (
                                    <Box
                                        ml="auto"
                                        className={classes.rowChange}
                                    >
                                        {drafted.get(explore.id) ===
                                        'changed' ? (
                                            <LineCounts
                                                counts={
                                                    counts.get(explore.name) ??
                                                    null
                                                }
                                            />
                                        ) : (
                                            <Text fz={11} c="dimmed">
                                                {
                                                    CHANGE_KIND_LABELS[
                                                        drafted.get(
                                                            explore.id,
                                                        ) ?? 'changed'
                                                    ]
                                                }
                                            </Text>
                                        )}
                                    </Box>
                                ) : null}
                            </button>
                            {/* The open model shows the files that make it; in the code view they are what is open */}
                            {explore.id === openExplore && onOpenFiles
                                ? filesOf(explore).map((file) => (
                                      <button
                                          key={file.name}
                                          type="button"
                                          className={classes.row}
                                          data-depth={2}
                                          data-quiet
                                          data-selected={
                                              inCode &&
                                              (file.path === null ||
                                                  file.isOpen)
                                          }
                                          onClick={() =>
                                              onOpenFiles({
                                                  model: explore.name,
                                                  path: file.path,
                                                  field: null,
                                              })
                                          }
                                      >
                                          <MantineIcon
                                              icon={IconFileCode}
                                              size={13}
                                              color="dimmed"
                                          />
                                          <TruncatedText
                                              fz={13}
                                              maxWidth="100%"
                                              inherit
                                              ff="monospace"
                                              miw={0}
                                              tooltipOpenDelay={400}
                                          >
                                              {file.name}
                                          </TruncatedText>
                                      </button>
                                  ))
                                : null}
                        </Box>
                    ))}
                    <MoreRows
                        depth={1}
                        shown={shownModels.length}
                        total={listedModels.length}
                        onMore={() => showMore('models')}
                    />
                    {tableCount > 0 && !inCode ? (
                        <SectionHeader
                            label="Tables"
                            count={tableCount}
                            isOpen={isRestOpen}
                            above={view.project.explores.length > 0 ? 1 : 0}
                            below={0}
                            onToggle={() =>
                                setToggled({ ...toggled, rest: !isRestOpen })
                            }
                        />
                    ) : null}
                    {isRestOpen && !inCode
                        ? schemas.map(({ database, schema, tables }) => {
                              const key = `schema:${database}/${schema}`;
                              const isOpen =
                                  toggled[key] ??
                                  (query !== '' || hasOneSchema);
                              return (
                                  <Box key={key}>
                                      <button
                                          type="button"
                                          className={classes.row}
                                          data-depth={1}
                                          data-quiet
                                          aria-expanded={isOpen}
                                          data-pinned={2}
                                          onClick={() =>
                                              setToggled({
                                                  ...toggled,
                                                  [key]: !isOpen,
                                              })
                                          }
                                      >
                                          {chevron(isOpen)}
                                          <TruncatedText
                                              fz={13}
                                              maxWidth="100%"
                                              inherit
                                              flex={1}
                                              miw={0}
                                              tooltipPosition="right"
                                              tooltipOpenDelay={400}
                                          >
                                              {hasSeveralDatabases
                                                  ? `${database}.${schema}`
                                                  : schema}
                                          </TruncatedText>
                                          <Text fz={11} c="dimmed">
                                              {tables.length}
                                          </Text>
                                      </button>
                                      {isOpen
                                          ? tables
                                                .slice(0, limitOf(key))
                                                .map((name) => {
                                                    const reference =
                                                        tableReference({
                                                            database,
                                                            schema,
                                                            table: name,
                                                        });
                                                    const readers = modelsOf(
                                                        database,
                                                        schema,
                                                        name,
                                                    );
                                                    return (
                                                        <button
                                                            key={name}
                                                            type="button"
                                                            className={
                                                                classes.row
                                                            }
                                                            data-depth={2}
                                                            data-quiet
                                                            data-selected={
                                                                reference ===
                                                                openTable
                                                            }
                                                            onClick={() =>
                                                                onOpenTable(
                                                                    reference,
                                                                )
                                                            }
                                                        >
                                                            <TruncatedText
                                                                fz={13}
                                                                maxWidth="100%"
                                                                inherit
                                                                flex={1}
                                                                miw={0}
                                                                tooltipPosition="right"
                                                                tooltipOpenDelay={
                                                                    400
                                                                }
                                                            >
                                                                {name}
                                                            </TruncatedText>
                                                            {readers.length >
                                                            0 ? (
                                                                <Tooltip
                                                                    label={`Base table of ${readers.join(', ')}`}
                                                                >
                                                                    <Box
                                                                        className={
                                                                            classes.modelledMark
                                                                        }
                                                                    />
                                                                </Tooltip>
                                                            ) : null}
                                                        </button>
                                                    );
                                                })
                                          : null}
                                      {isOpen ? (
                                          <MoreRows
                                              depth={2}
                                              shown={Math.min(
                                                  tables.length,
                                                  limitOf(key),
                                              )}
                                              total={tables.length}
                                              onMore={() => showMore(key)}
                                          />
                                      ) : null}
                                  </Box>
                              );
                          })
                        : null}
                </>
                {view.tree.nodes
                    .filter((node) => node !== warehouse && !inCode)
                    .map((node) => (
                        <Box key={node.key}>
                            <button
                                type="button"
                                className={classes.row}
                                data-selected={
                                    openTable === null &&
                                    view.selectedKey === node.key
                                }
                                onClick={() => view.select(node.ref)}
                            >
                                <NodeIcon
                                    project={view.project}
                                    nodeRef={node.ref}
                                    size={14}
                                />
                                <Text truncate inherit fw={500} flex={1}>
                                    {node.label}
                                </Text>
                                <Text fz={11} c="dimmed">
                                    {node.exploreCount}
                                </Text>
                            </button>
                        </Box>
                    ))}
            </Box>
            {inCode && repoFiles !== null ? (
                <>
                    <Box className={classes.filesHead}>All files</Box>
                    <Box className={classes.filesRailBody}>
                        <ProtoFileSearchContext.Provider value={search}>
                            {codeFiles}
                        </ProtoFileSearchContext.Provider>
                    </Box>
                </>
            ) : null}
        </Box>
    );
};

// A dbt model's files are found in the repository by its name
const DbtRail: FC<RailProps> = (props) => {
    const { view, openFile, openTable, codeModel } = props;
    const { data } = useStudioSources(view.project.id, null, null);
    const selected = selectedExploreId(view);
    const openName =
        openTable !== null
            ? null
            : openFile
              ? codeModel
              : (view.project.explores.find(({ id }) => id === selected)
                    ?.name ?? null);
    const openFiles = useModelFiles(view.project.id, openName);
    return (
        <Rail {...props} repoFiles={data?.files ?? []} openFiles={openFiles} />
    );
};

/** Prototype: one sidebar for both views. Models lead; in the code view they open as files and the project's file tree sits under them. */
export const ProtoRail: FC<RailProps> = (props) =>
    // A project with no code view has no repository to read files from
    useKeepsSemanticLayerDraft(props.view.project.id) ||
    props.onOpenFiles === null ? (
        <Rail {...props} repoFiles={null} openFiles={[]} />
    ) : (
        <DbtRail {...props} />
    );

type Column = { name: string; type: string };

// Columns no model uses yet sit in the same list, quieter, saying so where a description would be
const UnusedColumns: FC<{ note: string; columns: Column[] }> = ({
    note,
    columns,
}) => (
    <>
        {columns.map((column) => (
            <Box key={column.name} className={classes.line} data-unused>
                <Box className={classes.name}>
                    <KindTypeIcon
                        fieldKind="dimension"
                        type={column.type}
                        name={column.name}
                    />
                    <TruncatedText
                        fz={13}
                        maxWidth="100%"
                        inherit
                        ff="monospace"
                        fw={400}
                        tooltipOpenDelay={400}
                    >
                        {column.name}
                    </TruncatedText>
                </Box>
                <Text truncate inherit>
                    {note}
                </Text>
                <span className={classes.origin}>{column.type}</span>
            </Box>
        ))}
    </>
);

// The copy button sits after everything on the line, so nothing is spaced around it while it is hidden
const TableTitle: FC<{ reference: string; children?: ReactNode }> = ({
    reference,
    children,
}) => (
    <Group gap={6} wrap="nowrap" className={classes.reference}>
        <Text fz="xs" c="dimmed" ff="monospace">
            {reference}
        </Text>
        {children}
        <Box className={classes.referenceCopy}>
            <CopyActionIcon
                value={reference}
                copyLabel={`Copy ${reference}`}
                copiedLabel="Copied to clipboard"
                size="xs"
            />
        </Box>
    </Group>
);

const ProtoTable: FC<{ view: ViewModel; reference: string }> = ({
    view,
    reference,
}) => {
    const projectUuid = view.project.id;
    const { modelsOf, hasSeveralDatabases, resolve, isLoading } =
        useCatalogTables(projectUuid);
    const place = resolve(reference);
    const { data: columns, isError } = useTableFields({
        projectUuid,
        tableName: place?.table,
        schema: place?.schema,
        database: hasSeveralDatabases ? place?.database : undefined,
        search: undefined,
    });
    if (place === null) {
        return isLoading ? null : (
            <Box className={classes.pane}>
                <Box className={classes.header}>
                    <Title order={3}>Table not found</Title>
                    <Text fz="sm" c="dimmed">
                        This address does not name a table the connection can
                        see. Pick one from Tables in the sidebar.
                    </Text>
                </Box>
            </Box>
        );
    }
    const name = [
        ...(hasSeveralDatabases ? [place.database] : []),
        place.schema,
        place.table,
    ].join('.');
    // Only the models that name this table as their base table; one built on a query or a join names none
    const readers = modelsOf(place.database, place.schema, place.table)
        .map((model) =>
            view.project.explores.find((explore) => explore.name === model),
        )
        .filter((explore) => explore !== undefined);
    return (
        <Box className={classes.pane}>
            <Box className={classes.header}>
                <Title
                    order={3}
                    ff="monospace"
                    fw={500}
                    className={classes.title}
                >
                    {place.table}
                </Title>
                <TableTitle reference={name} />
                <Text fz="sm" c="dimmed">
                    {columns
                        ? `${columns.length} ${columns.length === 1 ? 'column' : 'columns'}. `
                        : isError
                          ? 'The columns could not be read. '
                          : 'Reading columns… '}
                    {readers.length > 0 ? 'Base table of ' : null}
                    {readers.map((model, index) => (
                        <Fragment key={model.id}>
                            {index > 0 ? ', ' : null}
                            <Anchor
                                component="button"
                                inherit
                                onClick={() =>
                                    view.select({
                                        type: 'explore',
                                        exploreId: model.id,
                                    })
                                }
                            >
                                {model.label}
                            </Anchor>
                        </Fragment>
                    ))}
                </Text>
            </Box>
            <Box className={classes.listHead}>
                <span>Column</span>
                <span />
                <span>Type</span>
            </Box>
            <UnusedColumns note="" columns={columns ?? []} />
        </Box>
    );
};

// A field's words and code are one text: typing in either changes the same YAML, saved once
const FieldForm: FC<{
    field: Field;
    explore: Explore;
    /** The field's words and its own lines of code, both editing the same YAML. */
    code: (words: FieldWord[], actions: ReactNode) => ReactNode;
    /** The model a joined field is defined in; null for the model's own field, or one with no model here. */
    owner: { label: string; open: () => void } | null;
}> = ({ field, explore, code, owner }) => {
    const addToChat = useAddToStudioChat();
    // What the old field window said under its properties: how it is defined, who sees it, how it is used
    const facts = [
        field.table !== explore.name ? `from ${field.tableLabel}` : null,
        field.visibleTo ? `visible to people with ${field.visibleTo}` : null,
        field.chartUsage === null
            ? null
            : field.chartUsage
              ? `used in ${field.chartUsage} ${field.chartUsage === 1 ? 'chart' : 'charts'}`
              : 'not used in any chart',
        field.lastEdit
            ? `changed by ${field.lastEdit.by} ${dayjs(field.lastEdit.at).fromNow()}`
            : null,
    ].filter((fact) => fact !== null);
    // The row already says the field's type; this line is only for what it does not say
    const about = [...facts, field.group ? `in ${field.group}` : null].filter(
        (fact) => fact !== null,
    );
    const words: FieldWord[] = [
        {
            name: 'Label',
            key: 'label',
            placeholder: field.name,
            fallback: field.label,
        },
        {
            name: 'Description',
            key: 'description',
            placeholder: 'Say what this field means',
            fallback: field.description,
        },
        {
            name: 'AI hint',
            key: 'ai_hint',
            placeholder: 'Tell the agent when to use it',
            fallback: field.aiHint,
        },
    ];
    const actions = (
        <>
            {owner ? (
                <Anchor component="button" c="dimmed" onClick={owner.open}>
                    Open in {owner.label}
                </Anchor>
            ) : null}
            {addToChat ? (
                <Anchor
                    component="button"
                    c="dimmed"
                    onClick={() =>
                        addToChat({
                            modelName: explore.id,
                            fieldName: field.id,
                            modelLabel: explore.label,
                            fieldLabel: field.label,
                            fieldKind: field.fieldKind,
                            fieldType: field.type,
                            code: null,
                        })
                    }
                >
                    Ask in chat
                </Anchor>
            ) : null}
        </>
    );
    return (
        <Box className={classes.detail}>
            {code(words, actions)}
            {/* Without the YAML to show, the compiled definition stands in for it */}
            <span className={classes.term} data-fallback>
                {field.definition.label}
            </span>
            <Box className={classes.definition} data-fallback>
                <CodeSnippet code={field.definition.value} language="sql" />
            </Box>
            <span data-fallback />
            <Box className={classes.detailActions} data-fallback>
                {actions}
            </Box>
            {about.length > 0 ? (
                <>
                    <span data-last />
                    <span className={classes.facts} data-last>
                        {about.join(' · ')}
                    </span>
                </>
            ) : null}
        </Box>
    );
};

// A long description opens on its first lines; markdown in it is drawn, not shown raw
const Description: FC<{ text: string }> = ({ text }) => {
    const [showsAll, setShowsAll] = useState(false);
    if (!text) return null;
    const isLong = text.length > 110 || text.includes('\n');
    const isClamped = isLong && !showsAll;
    const toggle = isLong ? (
        <Anchor
            component="button"
            fz="xs"
            c="dimmed"
            flex="none"
            onClick={() => setShowsAll(!showsAll)}
        >
            {showsAll ? 'Show less' : 'More'}
        </Anchor>
    ) : null;
    // Closed, it is one line with its way to the rest at the end of it
    return (
        <Box className={classes.describe} data-clamped={isClamped || undefined}>
            <Box
                className={classes.description}
                data-clamped={isClamped || undefined}
            >
                <AiMarkdown>{text}</AiMarkdown>
            </Box>
            {toggle}
        </Box>
    );
};

/** The code beside a model: which kind of file is open, kept while you move between models. */
export type CodeBeside = {
    /** `sql` or `yml`; null when no code is open. */
    extension: string | null;
    onChange: (extension: string | null) => void;
    /** Draws the real editor for a file; null where the project has no files to show. */
    render: ((target: FilesTarget) => ReactNode) | null;
    /** The code takes the whole workspace, list and sidebar included, as its own view. */
    isWide: boolean;
    /** Goes to the code view on a file; null where the project has no files to show. */
    open: ((target: FilesTarget) => void) | null;
    /** Reads and saves a repository file from the model page; null on a project that keeps its YAML in the app. */
    dbt: DbtEdit | null;
    readOnlyReason: string | null;
};

type DockProps = {
    view: 'model' | 'code';
    projectUuid: string;
    /** The model open in the model view, whose file the code view lands on; null when none is. */
    modelName: string | null;
    onOpenFiles: ((target: FilesTarget) => void) | null;
    onModel: () => void;
    /** Where the draft's actions render: beside the views, in reach from anywhere. */
    onActionsSlot: (element: HTMLElement | null) => void;
};

const DockButtons: FC<
    Pick<DockProps, 'view' | 'onModel' | 'onActionsSlot'> & {
        onCode: (() => void) | null;
    }
> = ({ view, onModel, onCode, onActionsSlot }) => {
    // One key flips between the two views, wherever the focus is
    const flip = useRef(() => {});
    flip.current = view === 'model' ? () => onCode?.() : onModel;
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (!(event.metaKey || event.ctrlKey) || event.key !== '.') return;
            event.preventDefault();
            flip.current();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, []);
    return (
        <Box className={classes.dock} role="group" aria-label="View">
            {/* Only where there is code to flip to; a raw table has none */}
            {onCode ? (
                <>
                    <button
                        type="button"
                        className={classes.dockButton}
                        aria-pressed={view === 'model'}
                        title={`Model (${MOD_KEY}.)`}
                        onClick={onModel}
                    >
                        <MantineIcon icon={IconListDetails} size={15} />
                        Model
                    </button>
                    <button
                        type="button"
                        className={classes.dockButton}
                        aria-pressed={view === 'code'}
                        title={`Code (${MOD_KEY}.)`}
                        onClick={onCode}
                    >
                        <MantineIcon icon={IconCode} size={15} />
                        Code
                    </button>
                </>
            ) : null}
            <Box ref={onActionsSlot} className={classes.dockActions} />
        </Box>
    );
};

const RepositoryDock: FC<DockProps> = ({
    projectUuid,
    modelName,
    onOpenFiles,
    ...props
}) => {
    // The YAML is where a model's words are, so the code view opens there first
    const path = useModelFiles(projectUuid, modelName)[0] ?? null;
    return (
        <DockButtons
            {...props}
            onCode={
                onOpenFiles
                    ? () =>
                          onOpenFiles({
                              model: modelName ?? '',
                              path,
                              field: protoPlace.openField,
                          })
                    : null
            }
        />
    );
};

/** Prototype: a model is two files, so opening either shows both, YAML first; any other file opens alone. */
export const ProtoCodePair: FC<{
    projectUuid: string;
    /** The model the open file belongs to; null for a file that is no model's. */
    model: string | null;
    /** The open file; null leaves the code view as it is. */
    path: string | null;
    render: (file: string | null) => ReactNode;
}> = ({ projectUuid, model, path, render }) => {
    const mine = useModelFiles(projectUuid, model);
    const pair = path !== null && mine.includes(path) ? mine : [];
    // One wrapper either way, so the code clears the dock and a narrow window stacks the pair
    return (
        <Box className={classes.codeArea}>
            {pair.length === 2 ? (
                <Box className={classes.codePair}>
                    {pair.map((file) => (
                        <Box
                            key={file}
                            className={classes.codePairSide}
                            data-open={file === path || undefined}
                        >
                            {render(file)}
                        </Box>
                    ))}
                </Box>
            ) : (
                render(null)
            )}
        </Box>
    );
};

/** Prototype: two views of the same thing, one click apart. Model is what people query; Code is the files that make it, and every other file in the project. */
export const ProtoViewDock: FC<DockProps> = (props) => {
    const keepsDraft = useKeepsSemanticLayerDraft(props.projectUuid);
    const { onOpenFiles, modelName } = props;
    return keepsDraft ? (
        <DockButtons
            view={props.view}
            onModel={props.onModel}
            onActionsSlot={props.onActionsSlot}
            onCode={
                onOpenFiles
                    ? () =>
                          onOpenFiles({
                              model: modelName ?? '',
                              path: null,
                              field: protoPlace.openField,
                          })
                    : null
            }
        />
    ) : (
        <RepositoryDock {...props} />
    );
};

type ModelProps = {
    view: ViewModel;
    explore: Explore;
    code: CodeBeside;
};

const extensionOf = (name: string) => name.split('.').pop() ?? '';

// The repository's editor opens the file the address names, so the address follows the button
const PathParam: FC<{ path: string | null }> = ({ path }) => {
    const [searchParams, setSearchParams] = useSearchParams();
    const current = searchParams.get(SOURCE_PARAM);
    useEffect(() => {
        if (current === path) return;
        setSearchParams(
            (previous) => {
                const next = new URLSearchParams(previous);
                if (path) next.set(SOURCE_PARAM, path);
                else next.delete(SOURCE_PARAM);
                return next;
            },
            { replace: true },
        );
    }, [current, path, setSearchParams]);
    return null;
};

// A live source's settings keep the page they had
const OTHER_MODEL_VIEWS = ['settings'];

type ModelView = 'lineage' | 'pre-aggregates' | 'history';

/** The views a model has besides its fields, and the one the address asks for when the model has it. */
const useModelViews = (projectUuid: string, modelName: string) => {
    const [searchParams, setSearchParams] = useSearchParams();
    const { data: model } = useSemanticLayerModel(projectUuid, modelName);
    // A repository keeps its own history
    const asPullRequest = useAppliesAsPullRequest(projectUuid);
    const { data: compiled } = useExploreByProjectUuid(modelName, projectUuid);
    // Only a model that defines pre-aggregates has any to show
    const hasPreAggregates =
        useHealth().data?.preAggregates.enabled === true &&
        (compiled?.preAggregates?.length ?? 0) > 0;
    const views: { view: ModelView; label: string }[] = [
        { view: 'lineage', label: 'Lineage' },
        ...(hasPreAggregates
            ? [{ view: 'pre-aggregates' as const, label: 'Pre-aggregates' }]
            : []),
        ...(model && !asPullRequest
            ? [{ view: 'history' as const, label: 'History' }]
            : []),
    ];
    const asked = searchParams.get(VIEW_PARAM);
    return {
        views,
        shown: views.find(({ view }) => view === asked)?.view ?? null,
        model,
        show: (view: ModelView | null) =>
            setSearchParams(view ? { [VIEW_PARAM]: view } : {}),
    };
};

// A model's views sit beside its name: its fields first, then the rest, on the same page
const ModelViews: FC<{
    views: { view: ModelView; label: string }[];
    shown: ModelView | null;
    onShow: (view: ModelView | null) => void;
}> = ({ views, shown, onShow }) => (
    <Group gap={14} wrap="nowrap" flex="none">
        {[{ view: null, label: 'Fields' }, ...views].map(({ view, label }) => (
            <Anchor
                key={label}
                component="button"
                fz={12}
                c={view === shown ? 'var(--mantine-color-text)' : 'dimmed'}
                fw={view === shown ? 500 : undefined}
                aria-current={view === shown ? 'page' : undefined}
                onClick={() => onShow(view)}
            >
                {label}
            </Anchor>
        ))}
    </Group>
);

/** A dbt model's files are in the repository, found by the model's name. */
const DbtModel: FC<ModelProps> = (props) => {
    const files = useModelFiles(props.view.project.id, props.explore.name);
    const [first] = files;
    const { open: openCode } = props.code;
    const modelName = props.explore.name;
    // Picked from the sidebar while in the code view: straight on to its file
    useEffect(() => {
        if (!protoPlace.wantsCode || first === undefined || !openCode) return;
        protoPlace.wantsCode = false;
        openCode({ model: modelName, path: first, field: null });
    }, [first, openCode, modelName]);
    const open =
        files.find((path) => extensionOf(path) === props.code.extension) ??
        null;
    return (
        <>
            {props.code.render ? <PathParam path={open} /> : null}
            <ProtoModel
                {...props}
                files={files.map((path) => ({
                    model: props.explore.name,
                    path,
                    field: null,
                }))}
            />
        </>
    );
};

const ProtoModel: FC<ModelProps & { files: FilesTarget[] }> = ({
    view,
    explore,
    code,
    files,
}) => {
    const nameOf = (file: FilesTarget) =>
        file.path ? fileNameOf(file.path) : `${file.model}.yml`;
    const openFile =
        code.render === null
            ? null
            : (files.find(
                  (file) => extensionOf(nameOf(file)) === code.extension,
              ) ?? null);
    const projectUuid = view.project.id;
    const [open, setOpenId] = useState<string | null>(null);
    const { tableOf, hasSeveralDatabases } = useCatalogTables(projectUuid);
    // The table the model names as its base; a model over a query or a join has none to read columns from
    const source = tableOf(explore.name);
    const { data: columns } = useTableFields({
        projectUuid,
        tableName: source?.table,
        schema: source?.schema,
        database: hasSeveralDatabases ? source?.database : undefined,
        search: undefined,
    });
    const checkout = useStudioCheckout().shown;
    const draft = findCheckedOutModel(checkout, explore.id);
    const { fields } = useExploreFields({
        projectUuid,
        explore,
        source: getSource(view.project, explore.sourceId),
        canManageLive: view.permissions.live,
        draft,
    });
    const all = fields ?? [];
    const setOpen = (id: string | null) => {
        protoPlace.openField =
            all.find((field) => field.id === id)?.name ?? null;
        setOpenId(id);
    };
    // Back from the code, the field the caret was in opens; a new model starts with none open
    const list = useRef<HTMLDivElement>(null);
    const isLoaded = fields !== undefined;
    useEffect(() => {
        if (!isLoaded) return;
        const { arrive, caret } = protoPlace;
        protoPlace.arrive = null;
        protoPlace.caret = null;
        protoPlace.openField = null;
        const mine = all.filter((field) => field.table === explore.name);
        const inCaret =
            caret &&
            files.some(
                (file) => (file.path ?? `${file.model}.yml`) === caret.path,
            )
                ? mine
                      .map((field) => ({
                          field,
                          block: findModelField(
                              caret.text,
                              explore.name,
                              field.name,
                          ),
                      }))
                      .filter(
                          ({ block }) =>
                              block &&
                              block.start <= caret.line &&
                              caret.line <= block.end,
                      )
                      .sort(
                          (a, b) =>
                              (a.block?.end ?? 0) -
                              (a.block?.start ?? 0) -
                              ((b.block?.end ?? 0) - (b.block?.start ?? 0)),
                      )[0]?.field
                : undefined;
        const target =
            inCaret ?? mine.find((field) => field.name === arrive) ?? null;
        if (!target) return;
        protoPlace.openField = target.name;
        setOpenId(target.id);
        requestAnimationFrame(() =>
            list.current
                ?.querySelector(`[data-field="${target.id}"]`)
                ?.scrollIntoView({ block: 'center' }),
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isLoaded]);
    // Unsaved typing belongs to one draft: the same field in another draft is other text
    const draftScope = `${projectUuid}:${code.dbt?.target.prUrl ?? checkout?.workspace?.workspaceUuid ?? 'published'}:${explore.name}`;
    const unsavedFields = useUnsavedFields(draftScope);
    const [filter, setFilter] = useState('');
    const needle = filter.trim().toLowerCase();
    // The model's own fields first, then each joined table's; dimensions before metrics
    const own = all
        .filter(({ label, name }) =>
            `${label} ${name}`.toLowerCase().includes(needle),
        )
        .sort(
            (a, b) =>
                Number(a.table !== explore.name) -
                    Number(b.table !== explore.name) ||
                a.table.localeCompare(b.table) ||
                Number(a.fieldKind === 'metric') -
                    Number(b.fieldKind === 'metric'),
        );
    const typeOf = new Map(
        (columns ?? []).map(({ name, type }) => [name, type]),
    );
    const modelOf = (table: string) =>
        view.project.explores.find(({ name }) => name === table) ?? null;
    // The tables this model brings in, each opening as its own model where it is one
    const joined = uniqBy(
        all.filter((field) => field.table !== explore.name),
        'table',
    ).map(({ table, tableLabel }) => ({
        table,
        label: tableLabel,
        model: modelOf(table),
    }));
    const modelViews = useModelViews(projectUuid, explore.name);
    const joinsLine = (
        <Text fz="xs" c="dimmed" truncate miw={0}>
            {source ? '· ' : null}Joins{' '}
            {joined.map(({ table, label, model }, index) => (
                <Fragment key={table}>
                    {index > 0 ? ', ' : null}
                    {model ? (
                        <Anchor
                            component="button"
                            inherit
                            onClick={() =>
                                view.select({
                                    type: 'explore',
                                    exploreId: model.id,
                                })
                            }
                        >
                            {label}
                        </Anchor>
                    ) : (
                        label
                    )}
                </Fragment>
            ))}
        </Text>
    );
    return (
        <Box className={classes.object}>
            <Box className={classes.pane} ref={list}>
                <Box className={classes.header}>
                    <Group
                        justify="space-between"
                        wrap="wrap"
                        gap="md"
                        className={classes.titleRow}
                    >
                        <Title order={3} className={classes.title}>
                            {explore.label}
                        </Title>
                        <ModelViews
                            views={modelViews.views}
                            shown={modelViews.shown}
                            onShow={modelViews.show}
                        />
                    </Group>
                    {source ? (
                        <TableTitle
                            reference={`${source.schema}.${source.table}`}
                        >
                            {joined.length > 0 ? joinsLine : null}
                        </TableTitle>
                    ) : joined.length > 0 ? (
                        joinsLine
                    ) : null}
                    <Description text={explore.description} />
                </Box>
                {modelViews.shown === null ? (
                    <>
                        <Box className={classes.listHead}>
                            <TextInput
                                variant="unstyled"
                                size="xs"
                                className={classes.listFilter}
                                placeholder={`Filter ${all.length} fields`}
                                aria-label="Filter fields"
                                leftSection={
                                    <MantineIcon icon={IconSearch} size={13} />
                                }
                                value={filter}
                                onChange={(event) =>
                                    setFilter(event.currentTarget.value)
                                }
                            />
                            <span>Description</span>
                            <span>Source</span>
                        </Box>
                        {own.map((field) => {
                            const isOpen = open === field.id;
                            const yml = files.find((file) =>
                                /^ya?ml$/.test(extensionOf(nameOf(file))),
                            );
                            const columnType = typeOf.get(field.name);
                            const owner =
                                field.table === explore.name
                                    ? null
                                    : modelOf(field.table);
                            const renameNote =
                                field.chartUsage === null
                                    ? 'Renaming breaks the charts and dashboards that use this field.'
                                    : field.chartUsage === 0
                                      ? 'Renaming changes the field ID. No chart uses it yet.'
                                      : `Renaming breaks the ${field.chartUsage === 1 ? 'chart that uses' : `${field.chartUsage} charts that use`} this field.`;
                            return (
                                <Box key={field.id} data-field={field.id}>
                                    <button
                                        type="button"
                                        className={classes.line}
                                        aria-expanded={isOpen}
                                        onClick={() =>
                                            setOpen(isOpen ? null : field.id)
                                        }
                                    >
                                        <Box className={classes.name}>
                                            <FieldTypeIcon field={field} />
                                            <Text
                                                truncate
                                                inherit
                                                td={
                                                    field.draftState ===
                                                    'removed'
                                                        ? 'line-through'
                                                        : undefined
                                                }
                                            >
                                                {field.label}
                                            </Text>
                                            {unsavedFields.has(field.name) ? (
                                                <span
                                                    className={
                                                        classes.changeTag
                                                    }
                                                >
                                                    Not saved
                                                </span>
                                            ) : null}
                                            {field.draftState ? (
                                                <span
                                                    className={
                                                        classes.changeTag
                                                    }
                                                    data-change={
                                                        field.draftState
                                                    }
                                                >
                                                    {
                                                        CHANGE_KIND_LABELS[
                                                            field.draftState
                                                        ]
                                                    }
                                                </span>
                                            ) : null}
                                        </Box>
                                        <TruncatedText
                                            fz={13}
                                            maxWidth="100%"
                                            inherit
                                            c="dimmed"
                                            tooltipMaxWidth={420}
                                            tooltipOpenDelay={400}
                                        >
                                            {field.description}
                                        </TruncatedText>
                                        <span className={classes.origin}>
                                            {field.table !== explore.name
                                                ? `${field.table}.${field.name}`
                                                : field.fieldKind ===
                                                        'dimension' &&
                                                    columnType
                                                  ? `${field.name} · ${columnType}`
                                                  : field.definition.value}
                                        </span>
                                    </button>
                                    {isOpen ? (
                                        <FieldForm
                                            field={field}
                                            explore={explore}
                                            owner={
                                                owner
                                                    ? {
                                                          label: owner.label,
                                                          open: () => {
                                                              protoPlace.arrive =
                                                                  field.name;
                                                              view.select({
                                                                  type: 'explore',
                                                                  exploreId:
                                                                      owner.id,
                                                              });
                                                          },
                                                      }
                                                    : null
                                            }
                                            code={(words, actions) => (
                                                <ProtoFieldCode
                                                    fieldName={field.name}
                                                    projectUuid={projectUuid}
                                                    modelName={explore.name}
                                                    path={yml?.path ?? null}
                                                    dbt={yml ? code.dbt : null}
                                                    readOnlyReason={
                                                        code.readOnlyReason
                                                    }
                                                    words={words}
                                                    actions={actions}
                                                    renameNote={renameNote}
                                                    draftScope={draftScope}
                                                    // A joined field is defined in its own model's file, not this one
                                                    hasFile={
                                                        yml !== undefined &&
                                                        field.table ===
                                                            explore.name
                                                    }
                                                />
                                            )}
                                        />
                                    ) : null}
                                </Box>
                            );
                        })}
                    </>
                ) : (
                    <Box
                        className={classes.viewBody}
                        data-view={modelViews.shown}
                    >
                        {modelViews.shown === 'lineage' ? (
                            <JoinDiagram
                                projectUuid={projectUuid}
                                exploreName={explore.name}
                                isFrameless
                            />
                        ) : modelViews.shown === 'pre-aggregates' ? (
                            <ModelPreAggregates
                                projectUuid={projectUuid}
                                exploreName={explore.name}
                            />
                        ) : modelViews.model ? (
                            <HistoryPane
                                projectUuid={projectUuid}
                                modelName={modelViews.model.name}
                                history={modelViews.model.history}
                                layout="rows"
                            />
                        ) : null}
                    </Box>
                )}
            </Box>
            {openFile && code.render ? (
                <Box
                    className={classes.codeSheet}
                    data-wide={code.isWide || undefined}
                    role="complementary"
                    aria-label={`${explore.label} code`}
                    onKeyDown={(event) => {
                        // Escape closes the sheet from its own bar; inside the editor it belongs to the editor
                        if (
                            event.key === 'Escape' &&
                            event.target instanceof HTMLElement &&
                            event.target.closest('[data-sheet-bar]')
                        ) {
                            code.onChange(null);
                        }
                    }}
                >
                    <Box className={classes.codeSheetBar} data-sheet-bar>
                        {code.isWide ? (
                            <Text fz="sm" fw={600} mr={8}>
                                {explore.label}
                            </Text>
                        ) : null}
                        {files.map((file) => {
                            const name = nameOf(file);
                            return (
                                <button
                                    key={name}
                                    type="button"
                                    className={classes.codeSheetTab}
                                    aria-pressed={file === openFile}
                                    onClick={() =>
                                        code.onChange(extensionOf(name))
                                    }
                                >
                                    {name}
                                </button>
                            );
                        })}
                        <ActionIcon
                            ml="auto"
                            size="sm"
                            variant="subtle"
                            color="gray"
                            aria-label="Close code"
                            onClick={() => code.onChange(null)}
                        >
                            <MantineIcon icon={IconX} size={14} />
                        </ActionIcon>
                    </Box>
                    <Box className={classes.codeSheetBody}>
                        {code.render(openFile)}
                    </Box>
                </Box>
            ) : null}
        </Box>
    );
};

/** Prototype: with nothing open, the page says where the semantic layer stands and what is worth doing next. */
const ProtoHome: FC<{ view: ViewModel; canBuild: boolean }> = ({
    view,
    canBuild,
}) => {
    const models = view.project.explores;
    const open = (exploreId: string) =>
        view.select({ type: 'explore', exploreId });
    const drafted = useContext(DraftMarksContext).kinds;
    const inDraft = models.filter(({ id }) => drafted.has(id));
    const groups = [
        {
            title: 'In your draft',
            models: inDraft,
            note: (model: Explore) =>
                drafted.get(model.id) === 'new'
                    ? 'New, not published yet'
                    : 'Changed, not published yet',
        },
        {
            title: 'With warnings',
            models: models.filter(({ warnings }) => warnings.length > 0),
            note: (model: Explore) => model.warnings[0],
        },
        {
            title: 'No description',
            models: models.filter(
                ({ description }) => description.trim() === '',
            ),
            note: () => 'People and the agent only have its name to go on',
        },
    ].filter((group) => group.models.length > 0);
    return (
        <Box className={classes.object}>
            <Box className={classes.pane}>
                <Box className={classes.header}>
                    <Title order={3}>{view.project.name}</Title>
                    {models.length === 0 ? (
                        <Text fz="sm" c="dimmed">
                            {canBuild
                                ? 'No models yet. Look through the tables in the sidebar, then ask for the first model in the chat.'
                                : 'No models yet.'}
                        </Text>
                    ) : null}
                </Box>
                <Box mb="md">
                    {view.tree.nodes.length > 0 ? (
                        <Text fz="sm" fw={500} px={24} py={8}>
                            Sources
                        </Text>
                    ) : null}
                    {view.tree.nodes.map((node) => (
                        <button
                            key={node.key}
                            type="button"
                            className={classes.line}
                            onClick={() => view.select(node.ref)}
                        >
                            <Box className={classes.name}>
                                <NodeIcon
                                    project={view.project}
                                    nodeRef={node.ref}
                                    size={14}
                                />
                                <Text truncate inherit>
                                    {node.label}
                                </Text>
                            </Box>
                            <Text truncate inherit c="dimmed">
                                {node.exploreCount}{' '}
                                {node.exploreCount === 1 ? 'model' : 'models'}
                            </Text>
                            <span />
                        </button>
                    ))}
                </Box>
                {groups.map((group) => (
                    <Box key={group.title} mb="md">
                        <Text fz="sm" fw={500} px={24} py={8}>
                            {group.title}
                            <Text span c="dimmed" inherit fw={400}>
                                {' '}
                                {group.models.length}
                            </Text>
                        </Text>
                        {group.models.map((model) => (
                            <button
                                key={model.id}
                                type="button"
                                className={classes.line}
                                onClick={() => open(model.id)}
                            >
                                <Box className={classes.name}>
                                    <NodeIcon
                                        project={view.project}
                                        nodeRef={{
                                            type: 'explore',
                                            exploreId: model.id,
                                        }}
                                        size={14}
                                    />
                                    <Text truncate inherit>
                                        {model.label}
                                    </Text>
                                </Box>
                                <Text truncate inherit c="dimmed">
                                    {group.note(model)}
                                </Text>
                                <span className={classes.origin}>
                                    {model.name}
                                </span>
                            </button>
                        ))}
                    </Box>
                ))}
            </Box>
        </Box>
    );
};

/** Prototype: the open thing on one page; a model lists what it calls each column, what it means and where it comes from. */
export const ProtoMain: FC<{
    view: ViewModel;
    openTable: string | null;
    fallback: ReactNode;
    code: CodeBeside;
    canBuild: boolean;
}> = ({ view, openTable, fallback, code, canBuild }) => {
    const keepsDraft = useKeepsSemanticLayerDraft(view.project.id);
    const shownView = useSearchParams()[0].get(VIEW_PARAM);
    if (openTable !== null) {
        return (
            <Box className={classes.object}>
                <ProtoTable view={view} reference={openTable} />
            </Box>
        );
    }
    const exploreId = selectedExploreId(view);
    // Lineage, pre-aggregates, history and settings are the views a model already had
    if (exploreId !== null && OTHER_MODEL_VIEWS.includes(shownView ?? '')) {
        return <>{fallback}</>;
    }
    if (exploreId === null) {
        return view.selected === null ? (
            <ProtoHome view={view} canBuild={canBuild} />
        ) : (
            <>{fallback}</>
        );
    }
    const explore = getExplore(view.project, exploreId);
    // Only the warehouse's models are files; a live source or an upload keeps its own page
    if (getSource(view.project, explore.sourceId).kind !== 'modelled') {
        return <>{fallback}</>;
    }
    const props = { view, explore, code };
    // With no code view there are no files to look for
    return keepsDraft || code.open === null ? (
        <ProtoModel
            key={exploreId}
            {...props}
            files={
                keepsDraft
                    ? [{ model: explore.name, path: null, field: null }]
                    : []
            }
        />
    ) : (
        <DbtModel key={exploreId} {...props} />
    );
};
