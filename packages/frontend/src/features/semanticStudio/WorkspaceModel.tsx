import { type AgentExposure } from '@lightdash/common';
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
import { IconEyeOff, IconSearch, IconX } from '@tabler/icons-react';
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
import MantineIcon from '../../components/common/MantineIcon';
import TruncatedText from '../../components/common/TruncatedText';
import useHealth from '../../hooks/health/useHealth';
import { useExploreByProjectUuid } from '../../hooks/useExplore';
import { useTableFields } from '../sqlRunner/hooks/useTableFields';
import { CodeSnippet } from './CodeSnippet';
import { AgentLensContext } from './exposure';
import { FieldAgentsFact, FieldAgentsHint } from './FieldAgents';
import { FieldCode, type FieldWord } from './FieldCode';
import { JoinDiagram } from './JoinDiagram';
import { LiveFieldForm } from './LiveFieldForm';
import { getSource, type Explore, type Field } from './model';
import { CHANGE_KIND_LABELS, VIEW_PARAM } from './modelCode';
import { ModelExposureLines } from './ModelExposureLines';
import { findModelField, useModelFiles } from './modelFiles';
import { ModelPreAggregates } from './ModelPreAggregates';
import { HistoryPane } from './ModelTabs';
import { FieldTypeIcon } from './shared';
import { useAddToStudioChat } from './studioChatRefs';
import { useUnsavedFields } from './unsavedFields';
import { useCatalogTables } from './useCatalogTables';
import { useExploreFields } from './useExploreFields';
import { useModelExposure } from './useModelExposure';
import {
    useAppliesAsPullRequest,
    useSemanticLayerModel,
} from './useSemanticLayerModel';
import { type ViewModel } from './useSemanticStudio';
import { findCheckedOutModel, useStudioCheckout } from './useStudioCheckout';
import { fileNameOf, SOURCE_PARAM } from './useStudioSources';
import classes from './Workspace.module.css';
import {
    type CodeBeside,
    type FilesTarget,
    extensionOf,
} from './workspaceShared';
import { workspacePlace } from './workspaceState';
import { TableTitle } from './WorkspaceTable';

// A field's words and code are one text: typing in either changes the same YAML, saved once
const FieldForm: FC<{
    field: Field;
    explore: Explore;
    /** The field's words and its own lines of code, both editing the same YAML. */
    code: (words: FieldWord[], actions: ReactNode) => ReactNode;
    /** The model a joined field is defined in; null for the model's own field, or one with no model here. */
    owner: { label: string; open: () => void } | null;
    /** True where what `code` draws carries the actions itself. */
    hasOwnActions: boolean;
    /** Which AI agents see the field; null where the viewer sees no agents. */
    agents: ReactNode;
}> = ({ field, explore, code, owner, hasOwnActions, agents }) => {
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
            {hasOwnActions ? null : (
                <>
                    <span data-fallback />
                    <Box className={classes.detailActions} data-fallback>
                        {actions}
                    </Box>
                </>
            )}
            {agents}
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

type ModelProps = {
    view: ViewModel;
    explore: Explore;
    code: CodeBeside;
};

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

type ModelView = 'lineage' | 'pre-aggregates' | 'history';

/** The views a model has besides its fields, and the one the address asks for when the model has it. */
const useModelViews = (
    projectUuid: string,
    modelName: string,
    hasLineage: boolean,
) => {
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
        // A source that is not built from tables has no lineage to draw
        ...(hasLineage ? [{ view: 'lineage' as const, label: 'Lineage' }] : []),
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
export const RepositoryModelPage: FC<ModelProps> = (props) => {
    const files = useModelFiles(props.view.project.id, props.explore.name);
    const [first] = files;
    const { open: openCode } = props.code;
    const modelName = props.explore.name;
    // Picked from the sidebar while in the code view: straight on to its file
    useEffect(() => {
        if (!workspacePlace.wantsCode || first === undefined || !openCode)
            return;
        workspacePlace.wantsCode = false;
        openCode({ model: modelName, path: first, field: null });
    }, [first, openCode, modelName]);
    const open =
        files.find((path) => extensionOf(path) === props.code.extension) ??
        null;
    return (
        <>
            {props.code.render ? <PathParam path={open} /> : null}
            <ModelPage
                {...props}
                headerActions={null}
                files={files.map((path) => ({
                    model: props.explore.name,
                    path,
                    field: null,
                }))}
            />
        </>
    );
};

export const ModelPage: FC<
    ModelProps & {
        files: FilesTarget[];
        /** What can be done with the whole model, beside its views; null where there is nothing. */
        headerActions: ReactNode;
    }
> = ({ view, explore, code, files, headerActions }) => {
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
    const reach = useModelExposure(view.project, explore);
    const setOpen = (id: string | null) => {
        workspacePlace.openField =
            all.find((field) => field.id === id)?.name ?? null;
        setOpenId(id);
    };
    // Back from the code, the field the caret was in opens; a new model starts with none open
    const list = useRef<HTMLDivElement>(null);
    const isLoaded = fields !== undefined;
    useEffect(() => {
        if (!isLoaded) return;
        const { arrive, caret } = workspacePlace;
        workspacePlace.arrive = null;
        workspacePlace.caret = null;
        workspacePlace.openField = null;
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
        workspacePlace.openField = target.name;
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
    // Hidden counts follow the listed fields, so the count and the filtered list agree
    const hiddenIdsOf = (exposure: AgentExposure): Set<string> | null => {
        if (exposure.access === 'none') return new Set(all.map((f) => f.id));
        if (exposure.access === 'full') return new Set();
        const visible = reach.visibleTo.get(exposure.agent.uuid);
        if (exposure.access !== 'partial' || !visible) return null;
        return new Set(all.filter((f) => !visible.has(f.id)).map((f) => f.id));
    };
    const agentFields = reach.exposure.agents.map((exposure) => ({
        exposure,
        hiddenIds: hiddenIdsOf(exposure),
    }));
    // The model's own fields first, then each joined table's; dimensions before metrics
    const ordered = [...all].sort(
        (a, b) =>
            Number(a.table !== explore.name) -
                Number(b.table !== explore.name) ||
            a.table.localeCompare(b.table) ||
            Number(a.fieldKind === 'metric') - Number(b.fieldKind === 'metric'),
    );
    // Agents that can use the model but miss some fields; one that can't use it misses them all
    const narrowed = agentFields.filter(
        (agent) => agent.exposure.access !== 'none' && agent.hiddenIds !== null,
    );
    const hiddenFromOf = (id: string) =>
        narrowed
            .filter(({ hiddenIds }) => hiddenIds?.has(id))
            .map(({ exposure }) => exposure);
    const visibleToOf = (id: string) =>
        narrowed
            .filter(({ hiddenIds }) => !hiddenIds?.has(id))
            .map(({ exposure }) => exposure);
    // Viewed as an agent, the fields it can't see fade
    const { agentUuid: lensUuid, setAgentUuid: setLensUuid } =
        useContext(AgentLensContext);
    const lensHidden =
        agentFields.find(({ exposure }) => exposure.agent.uuid === lensUuid)
            ?.hiddenIds ?? null;
    // Filtered to an agent, the fields it can't see come first
    const own = (
        lensHidden
            ? [...ordered].sort(
                  (a, b) =>
                      Number(lensHidden.has(b.id)) -
                      Number(lensHidden.has(a.id)),
              )
            : ordered
    ).filter((field) =>
        `${field.label} ${field.name}`.toLowerCase().includes(needle),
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
    const pageSource = getSource(view.project, explore.sourceId);
    // A live source's fields are saved to the source, not to a file
    const liveConnectionUuid =
        pageSource.kind === 'live' ? (pageSource.connectionUuid ?? null) : null;
    const modelViews = useModelViews(
        projectUuid,
        explore.name,
        pageSource.kind === 'modelled',
    );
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
                        <Group gap={14} wrap="nowrap" flex="none">
                            {modelViews.views.length > 0 ? (
                                <ModelViews
                                    views={modelViews.views}
                                    shown={modelViews.shown}
                                    onShow={modelViews.show}
                                />
                            ) : null}
                            {headerActions}
                        </Group>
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
                    <ModelExposureLines
                        projectUuid={view.project.id}
                        exposure={reach.exposure}
                        canOpenSettings={view.canOpenSettings}
                    />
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
                        {lensUuid === null ? (
                            <FieldAgentsHint
                                missing={narrowed
                                    .map(({ exposure, hiddenIds }) => ({
                                        exposure,
                                        count: hiddenIds?.size ?? 0,
                                    }))
                                    .filter(({ count }) => count > 0)
                                    .sort((a, b) => b.count - a.count)}
                                blocked={agentFields
                                    .map(({ exposure }) => exposure)
                                    .filter(({ access }) => access === 'none')}
                                onFilter={setLensUuid}
                            />
                        ) : null}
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
                                        data-agent-hidden={
                                            lensHidden?.has(field.id) ||
                                            undefined
                                        }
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
                                            {hiddenFromOf(field.id).length >
                                            0 ? (
                                                <Tooltip
                                                    label={`Hidden from ${hiddenFromOf(
                                                        field.id,
                                                    )
                                                        .map(
                                                            ({ agent }) =>
                                                                agent.name,
                                                        )
                                                        .join(', ')}`}
                                                    openDelay={300}
                                                >
                                                    <MantineIcon
                                                        icon={IconEyeOff}
                                                        size={13}
                                                        color="dimmed"
                                                        aria-label="Hidden from an AI agent"
                                                    />
                                                </Tooltip>
                                            ) : null}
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
                                                              workspacePlace.arrive =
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
                                            hasOwnActions={
                                                liveConnectionUuid !== null
                                            }
                                            agents={
                                                narrowed.length > 0 ? (
                                                    <FieldAgentsFact
                                                        projectUuid={
                                                            projectUuid
                                                        }
                                                        hiddenFrom={hiddenFromOf(
                                                            field.id,
                                                        )}
                                                        visibleTo={visibleToOf(
                                                            field.id,
                                                        )}
                                                    />
                                                ) : null
                                            }
                                            code={(words, actions) =>
                                                liveConnectionUuid !== null ? (
                                                    <LiveFieldForm
                                                        view={view}
                                                        explore={explore}
                                                        field={field}
                                                        connectionUuid={
                                                            liveConnectionUuid
                                                        }
                                                        actions={actions}
                                                    />
                                                ) : (
                                                    <FieldCode
                                                        fieldName={field.name}
                                                        projectUuid={
                                                            projectUuid
                                                        }
                                                        modelName={explore.name}
                                                        path={yml?.path ?? null}
                                                        dbt={
                                                            yml
                                                                ? code.dbt
                                                                : null
                                                        }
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
                                                )
                                            }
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
