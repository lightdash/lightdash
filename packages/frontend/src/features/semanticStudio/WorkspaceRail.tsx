import {
    ActionIcon,
    Box,
    Indicator,
    Menu,
    Text,
    TextInput,
    Tooltip,
} from '@mantine/core';
import {
    IconCheck,
    IconChevronRight,
    IconEyeOff,
    IconFileCode,
    IconFilter,
    IconSearch,
    IconX,
} from '@tabler/icons-react';
import { useContext, useState, type FC, type ReactNode } from 'react';
import { LightdashUserAvatar } from '../../components/Avatar';
import MantineIcon from '../../components/common/MantineIcon';
import TruncatedText from '../../components/common/TruncatedText';
import { AddSourceButton } from './AddSourceButton';
import { DraftMarksContext } from './draftMarks';
import { agentScopeText, isUsableBy, useAgentLens } from './exposure';
import { LineCounts } from './LineCounts';
import { LiveSourcesAddEntry, LiveSourcesRail } from './LiveSourcesRail';
import {
    getExplore,
    getSource,
    type Explore,
    type StudioAgent,
    type TreeNode,
} from './model';
import { CHANGE_KIND_LABELS } from './modelCode';
import { useModelFiles } from './modelFiles';
import { NodeIcon } from './shared';
import { placeActions, railActions } from './store';
import { useStudioDispatch, useStudioSelector } from './store/hooks';
import { tableReference, useCatalogTables } from './useCatalogTables';
import { useKeepsSemanticLayerDraft } from './useSemanticLayerModel';
import { type ViewModel } from './useSemanticStudio';
import { fileNameOf, useStudioSources } from './useStudioSources';
import railClasses from './WorkbenchRail.module.css';
import classes from './Workspace.module.css';
import { type FilesTarget, selectedExploreId } from './workspaceShared';
import { WorkspaceFileSearchContext } from './workspaceState';

const ROWS_AT_ONCE = 200;
// Past a handful of agents, finding one by name beats scrolling
const AGENTS_BEFORE_SEARCH = 8;

// Viewing as an agent is a filter, so it sits beside the search like other filters
const AgentFilterMenu: FC<{
    agents: StudioAgent[];
    selectedUuid: string | null;
    onSelect: (agentUuid: string | null) => void;
}> = ({ agents, selectedUuid, onSelect }) => {
    const [query, setQuery] = useState('');
    const needle = query.trim().toLowerCase();
    const listed = agents.filter(({ name }) =>
        name.toLowerCase().includes(needle),
    );
    return (
        <Menu position="bottom-end" width={240} onClose={() => setQuery('')}>
            <Menu.Target>
                <Indicator
                    disabled={selectedUuid === null}
                    size={6}
                    offset={4}
                    color="blue"
                >
                    <Tooltip label="View as an AI agent">
                        <ActionIcon
                            variant="subtle"
                            color="gray"
                            size={28}
                            ml={4}
                            aria-label="View as an AI agent"
                        >
                            <MantineIcon icon={IconFilter} size={14} />
                        </ActionIcon>
                    </Tooltip>
                </Indicator>
            </Menu.Target>
            <Menu.Dropdown className={classes.agentMenu}>
                <Menu.Label>View as an AI agent</Menu.Label>
                {agents.length > AGENTS_BEFORE_SEARCH ? (
                    <TextInput
                        size="xs"
                        variant="unstyled"
                        className={classes.agentSearch}
                        placeholder="Find an agent"
                        aria-label="Find an agent"
                        leftSection={
                            <MantineIcon icon={IconSearch} size={12} />
                        }
                        value={query}
                        onChange={(event) =>
                            setQuery(event.currentTarget.value)
                        }
                        data-autofocus
                    />
                ) : null}
                {listed.map((agent) => (
                    <Menu.Item
                        key={agent.uuid}
                        onClick={() => onSelect(agent.uuid)}
                        leftSection={
                            <LightdashUserAvatar
                                size={18}
                                name={agent.name}
                                src={agent.imageUrl}
                            />
                        }
                        rightSection={
                            agent.uuid === selectedUuid ? (
                                <MantineIcon icon={IconCheck} size={14} />
                            ) : null
                        }
                    >
                        <Text truncate inherit>
                            {agent.name}
                        </Text>
                        <Text truncate fz={11} c="dimmed">
                            {agent.tags && agent.tags.length > 0
                                ? `Tagged ${agent.tags.join(', ')}`
                                : 'No tags, sees everything'}
                        </Text>
                    </Menu.Item>
                ))}
                {selectedUuid !== null ? (
                    <>
                        <Menu.Divider />
                        <Menu.Item
                            leftSection={<MantineIcon icon={IconX} size={14} />}
                            onClick={() => onSelect(null)}
                        >
                            Stop viewing as an agent
                        </Menu.Item>
                    </>
                ) : null}
            </Menu.Dropdown>
        </Menu>
    );
};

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
    above: 0 | 1 | 2;
    below: 0 | 1 | 2;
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

/** The warehouse is the tree; its models come first, then the tables nothing models yet. */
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
    const dispatch = useStudioDispatch();
    const { search, toggled, limits } = useStudioSelector(
        (state) => state.rail,
    );
    const setSearch = (next: string) =>
        dispatch(railActions.changed({ search: next }));
    const setToggled = (next: Record<string, boolean>) =>
        dispatch(railActions.changed({ toggled: next }));
    const { agent: lensAgent, setAgentUuid: setLensAgentUuid } = useAgentLens(
        view.project.agents,
    );
    // Viewed as an agent, every list keeps only what it can use
    const inLens = (explore: Explore) =>
        isUsableBy(explore, lensAgent?.uuid ?? null);
    const inCode = codeFiles !== null && onOpenFiles !== null;
    const query = search.trim().toLowerCase();
    // The model whose page or file is open; its files show under it
    const openExplore =
        openTable !== null
            ? null
            : openFile
              ? (view.project.explores.find(({ name }) => name === codeModel)
                    ?.id ?? null)
              : selectedExploreId(view);
    // The open model stays listed while filtered, dimmed, so the filter never loses your place
    const isListed = (explore: Explore) =>
        inLens(explore) || explore.id === openExplore;
    const isMatch = (explore: Explore) =>
        `${explore.label} ${explore.name}`.toLowerCase().includes(query) &&
        isListed(explore);
    const models = view.project.explores
        .filter(
            ({ sourceId }) =>
                getSource(view.project, sourceId).kind === 'modelled',
        )
        .filter(isMatch)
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
    const limitOf = (key: string) => limits[key] ?? ROWS_AT_ONCE;
    const showMore = (key: string) =>
        dispatch(
            railActions.changed({
                limits: { ...limits, [key]: limitOf(key) + ROWS_AT_ONCE },
            }),
        );
    const listedModels = areModelsOpen || query !== '' ? models : [];
    const firstModels = listedModels.slice(0, limitOf('models'));
    // The open model is always in the list, however far down it sorts
    const openModelRow = listedModels.find(({ id }) => id === openExplore);
    const shownModels =
        openModelRow && !firstModels.includes(openModelRow)
            ? [...firstModels, openModelRow]
            : firstModels;
    // Live and file sources are taggable models too, so they stay when the agent reaches one
    const reachesLens = ({ ref, children }: TreeNode): boolean => {
        if (ref.type === 'explore')
            return isListed(getExplore(view.project, ref.exploreId));
        if (ref.type !== 'source') return children.some(reachesLens);
        const { sourceId } = ref;
        return view.project.explores.some(
            (explore) => explore.sourceId === sourceId && isListed(explore),
        );
    };
    const otherSources = inCode
        ? []
        : view.tree.nodes
              .filter((node) => !lensAgent || reachesLens(node))
              .filter(
                  ({ ref }) =>
                      ref.type !== 'kind' ||
                      (ref.kind !== 'modelled' && ref.kind !== 'sqlViews'),
              );
    // Virtual views run on the warehouse, so they list under it
    const allViews = view.project.explores.filter(
        ({ sourceId }) => getSource(view.project, sourceId).kind === 'sqlViews',
    );
    const views = allViews
        .filter(isMatch)
        .sort((a, b) => a.label.localeCompare(b.label));
    const areViewsOpen = toggled.views ?? true;
    const hasModelsSection = view.project.explores.some(
        ({ sourceId }) => getSource(view.project, sourceId).kind === 'modelled',
    );
    const hasViewsSection = !inCode && allViews.length > 0;
    // Agents read models, never raw tables, so a filtered view leaves the tables out
    const hasTablesSection = !inCode && tableCount > 0 && !lensAgent;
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
            dispatch(
                placeActions.moved({
                    wantsCode: staysInCode && repoFiles !== null,
                }),
            );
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
                {view.project.agents.length > 0 && !inCode ? (
                    <AgentFilterMenu
                        agents={view.project.agents}
                        selectedUuid={lensAgent?.uuid ?? null}
                        onSelect={setLensAgentUuid}
                    />
                ) : null}
            </Box>
            {lensAgent ? (
                <Box className={classes.lensSection}>
                    <Text fz={11} fw={500} className={classes.lensHeading}>
                        Filters
                    </Text>
                    <Box className={classes.lensPill}>
                        <Tooltip
                            multiline
                            maw={240}
                            position="right"
                            withinPortal
                            label={`${agentScopeText(lensAgent)} Editing is off while you view as an agent.`}
                        >
                            <Box className={classes.lensName}>
                                <LightdashUserAvatar
                                    size={20}
                                    name={lensAgent.name}
                                    src={lensAgent.imageUrl}
                                />
                                <Text fz={13} fw={500} truncate flex={1}>
                                    {lensAgent.name}
                                </Text>
                                <Text fz={11} c="dimmed" truncate maw="30%">
                                    {lensAgent.tags?.[0] ?? 'all'}
                                </Text>
                                {lensAgent.tags && lensAgent.tags.length > 1 ? (
                                    <Text fz={11} c="dimmed" flex="none">
                                        +{lensAgent.tags.length - 1}
                                    </Text>
                                ) : null}
                            </Box>
                        </Tooltip>
                        <button
                            type="button"
                            className={classes.lensClear}
                            aria-label="Stop viewing as this agent"
                            onClick={() => setLensAgentUuid(null)}
                        >
                            <MantineIcon icon={IconX} size={12} />
                        </button>
                    </Box>
                </Box>
            ) : null}
            <Box
                className={`${railClasses.treeScroll} ${classes.railScroll}`}
                data-shares={(inCode && repoFiles !== null) || undefined}
                data-closed={(inCode && !areModelsOpen) || undefined}
            >
                <>
                    {/* Sources apart from the warehouse come first; the rail scrolls as one list */}
                    {!inCode &&
                    !lensAgent &&
                    !otherSources.some(
                        ({ ref }) => ref.type === 'kind' && ref.kind === 'live',
                    ) ? (
                        <LiveSourcesAddEntry view={view} />
                    ) : null}
                    {otherSources.length > 0 ? (
                        <Box className={classes.railOthers}>
                            {otherSources.map((node) =>
                                node.ref.type === 'kind' &&
                                node.ref.kind === 'live' ? (
                                    <LiveSourcesRail
                                        key={node.key}
                                        node={node}
                                        view={view}
                                        openExplore={openExplore}
                                        isOpen={(key, byDefault) =>
                                            toggled[key] ??
                                            (byDefault || query !== '')
                                        }
                                        onToggle={(key, isOpen) =>
                                            setToggled({
                                                ...toggled,
                                                [key]: isOpen,
                                            })
                                        }
                                        onOpenExplore={openModel}
                                    />
                                ) : (
                                    <Box key={node.key}>
                                        <button
                                            type="button"
                                            className={classes.row}
                                            data-selected={
                                                openTable === null &&
                                                view.selectedKey === node.key
                                            }
                                            onClick={() =>
                                                view.select(node.ref)
                                            }
                                        >
                                            <NodeIcon
                                                project={view.project}
                                                nodeRef={node.ref}
                                                size={14}
                                            />
                                            <Text
                                                truncate
                                                inherit
                                                fw={500}
                                                flex={1}
                                            >
                                                {node.label}
                                            </Text>
                                            <Text fz={11} c="dimmed">
                                                {node.exploreCount}
                                            </Text>
                                        </button>
                                    </Box>
                                ),
                            )}
                        </Box>
                    ) : null}
                    {/* The warehouse heads its own models and tables */}
                    {warehouse && !inCode ? (
                        <Box className={classes.railPinned}>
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
                        </Box>
                    ) : null}
                    {/* No heading for a list with nothing in it */}
                    {hasModelsSection ? (
                        <SectionHeader
                            label="Models"
                            count={models.length}
                            isOpen={areModelsOpen}
                            above={0}
                            below={
                                (Number(hasViewsSection) +
                                    Number(hasTablesSection)) as 0 | 1 | 2
                            }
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
                                data-off-filter={!inLens(explore) || undefined}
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
                                {explore.exposure.explore.shown ? null : (
                                    <Tooltip label="Hidden from Explore">
                                        <Box
                                            ml={
                                                drafted.has(explore.id)
                                                    ? undefined
                                                    : 'auto'
                                            }
                                            display="flex"
                                        >
                                            <MantineIcon
                                                icon={IconEyeOff}
                                                size={12}
                                                color="dimmed"
                                                aria-label="Hidden from Explore"
                                            />
                                        </Box>
                                    </Tooltip>
                                )}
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
                    {hasViewsSection ? (
                        <SectionHeader
                            label="Virtual views"
                            count={views.length}
                            isOpen={areViewsOpen}
                            above={hasModelsSection ? 1 : 0}
                            below={hasTablesSection ? 1 : 0}
                            onToggle={() =>
                                setToggled({
                                    ...toggled,
                                    views: !areViewsOpen,
                                })
                            }
                        />
                    ) : null}
                    {hasViewsSection && (areViewsOpen || query !== '')
                        ? views.map((explore) => (
                              <button
                                  key={explore.id}
                                  type="button"
                                  className={classes.row}
                                  data-depth={1}
                                  data-selected={
                                      openTable === null &&
                                      explore.id === openExplore
                                  }
                                  data-off-filter={
                                      !inLens(explore) || undefined
                                  }
                                  onClick={() =>
                                      view.select({
                                          type: 'explore',
                                          exploreId: explore.id,
                                      })
                                  }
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
                              </button>
                          ))
                        : null}
                    {hasTablesSection ? (
                        <SectionHeader
                            label="Tables"
                            count={tableCount}
                            isOpen={isRestOpen}
                            above={
                                (Number(hasModelsSection) +
                                    Number(hasViewsSection)) as 0 | 1 | 2
                            }
                            below={0}
                            onToggle={() =>
                                setToggled({ ...toggled, rest: !isRestOpen })
                            }
                        />
                    ) : null}
                    {isRestOpen && hasTablesSection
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
            </Box>
            {inCode && repoFiles !== null ? (
                <>
                    <Box className={classes.filesHead}>All files</Box>
                    <Box className={classes.filesRailBody}>
                        <WorkspaceFileSearchContext.Provider value={search}>
                            {codeFiles}
                        </WorkspaceFileSearchContext.Provider>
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

/** One sidebar for both views. Models lead; in the code view they open as files and the project's file tree sits under them. */
export const WorkspaceRail: FC<RailProps> = (props) =>
    // A project with no code view has no repository to read files from
    useKeepsSemanticLayerDraft(props.view.project.id) ||
    props.onOpenFiles === null ? (
        <Rail {...props} repoFiles={null} openFiles={[]} />
    ) : (
        <DbtRail {...props} />
    );
