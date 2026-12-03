import {
    Anchor,
    Box,
    Text,
    Textarea,
    useComputedColorScheme,
} from '@mantine/core';
import {
    EditProvider,
    File,
    WorkerPoolContextProvider,
} from '@pierre/diffs/react';
import {
    Fragment,
    useEffect,
    useRef,
    useState,
    type FC,
    type ReactNode,
} from 'react';
import useTracking from '../../providers/Tracking/useTracking';
import { EventName } from '../../types/Events';
import {
    PIERRE_HIGHLIGHTER_OPTIONS,
    PIERRE_POOL_OPTIONS,
    pierreThemeFor,
} from '../writeback/pierreDiffConfig';
import { readProperty, writeProperty, type DbtMeta } from './fieldYaml';
import { indentOf } from './modelCode';
import { findModelField } from './modelFiles';
import { createEditor, MOD_KEY } from './pierreEditor';
import { type SourcesTarget } from './SourcesView';
import { type StoredThread } from './studioChange';
import { keep, readUnsaved } from './unsavedFields';
import {
    useSaveDraftModel,
    useSemanticLayerModel,
} from './useSemanticLayerModel';
import { findCheckedOutModel, useStudioCheckout } from './useStudioCheckout';
import {
    fileNameOf,
    useSaveStudioSource,
    useStudioSourceFile,
} from './useStudioSources';
import classes from './Workspace.module.css';

const SEE_THROUGH_CSS = `:host, pre, code, [data-code], [data-line], [data-column-content], [data-gutter] { background: transparent !important; --diffs-bg: transparent !important; }`;

/** How the dbt code view reads and saves a file, lent to the model page. */
export type DbtEdit = {
    target: SourcesTarget;
    onSaved: (prUrl: string, thread: StoredThread | null) => void;
};

/** A property people fill in without thinking of it as code; it is read from and written into the field's YAML. */
export type FieldWord = {
    name: string;
    key: string;
    placeholder: string;
    /** What the compiled field says, shown where the YAML cannot be read. */
    fallback: string;
};

type Source = {
    fileName: string;
    /** A dbt file keeps a column's words under meta; the app's own YAML keeps them on the field. */
    isRepository: boolean;
    content: string | null;
    readOnlyReason: string | null;
    isBusy: boolean;
    /** Saves the whole file; calls back with why it failed, or null. */
    save: (content: string, done: (error: string | null) => void) => void;
};

// The name a field's block gives it: a list item's `name`, or a named entry's key
const nameIn = (block: string) =>
    /^\s*(?:-\s*name:\s*)?["']?([^"':#\s]+)/.exec(
        block.split('\n').find((line) => line.trim() !== '') ?? '',
    )?.[1] ?? null;

type EditorProps = {
    fieldName: string;
    projectUuid: string;
    /** The model the field belongs to, which a shared YAML file needs to tell it from its namesakes. */
    modelName: string;
    /** Names this field's unsaved typing across the page. */
    draftKey: string;
    source: Source;
    words: FieldWord[];
    actions: ReactNode;
    /** What to say when the typing renames the field. */
    renameNote: string;
};

// The field's own lines from its file, typed into where the field is and saved back into the file
const FieldCodeBody: FC<
    EditorProps & { content: string; block: { start: number; end: number } }
> = ({
    projectUuid,
    draftKey,
    source,
    words,
    actions,
    renameNote,
    content,
    block,
}) => {
    const colorScheme = useComputedColorScheme('light');
    const { track } = useTracking();
    const [text, setTextOnly] = useState<string | null>(
        () => readUnsaved(draftKey)?.text ?? null,
    );
    // The field's text when the typing began: a save is only made onto the text it was typed over
    const [base, setBase] = useState<string | null>(
        () => readUnsaved(draftKey)?.base ?? null,
    );
    // The last save and the file it was made over: it stands in for the file until the file is read again
    const [saved, setSaved] = useState<{ text: string; over: string } | null>(
        null,
    );
    const [mount, setMount] = useState(0);
    const [notice, setNotice] = useState<string | null>(null);
    // What the editor was last drawn from; typing in a property redraws it a moment later
    const [seed, setSeed] = useState<string | null>(
        () => readUnsaved(draftKey)?.text ?? null,
    );
    const [typing, setTyping] = useState<{ key: string; value: string } | null>(
        null,
    );
    const latest = useRef(text);
    latest.current = text;
    useEffect(() => {
        if (text === null || text === seed || typing === null) return undefined;
        const timer = window.setTimeout(() => {
            setSeed(text);
            setMount((current) => current + 1);
        }, 250);
        return () => window.clearTimeout(timer);
    }, [text, seed, typing]);
    const lines = content.split('\n');
    const own = lines.slice(block.start - 1, block.end);
    const indent = Math.min(
        ...own.filter((line) => line.trim() !== '').map(indentOf),
    );
    const shown = own.map((line) => line.slice(indent)).join('\n');
    const awaited =
        saved !== null && saved.over === content ? saved.text : null;
    // Once the file is read again the save has done its part: the file speaks for itself from then on
    useEffect(() => {
        if (saved === null || saved.over === content) return;
        setSaved(null);
        // Typed on since the save: that typing stays, and is checked against what was read
        if (latest.current !== saved.text) return;
        keep(draftKey, null);
        setTextOnly(null);
        setBase(null);
        setSeed(null);
        // Read back as something else: the editor is redrawn from the file
        if (shown !== saved.text) setMount((current) => current + 1);
    }, [saved, content, shown, draftKey]);
    const isDirty = text !== null && text !== (awaited ?? shown);
    const canEdit = source.readOnlyReason === null;
    const isRenamed = text !== null && nameIn(text) !== nameIn(shown);
    const current = text ?? shown;
    const isDbtColumn =
        source.isRepository && current.trimStart().startsWith('- ');
    // New meta follows the file: under config where its columns already keep it there
    const dbtMeta: DbtMeta = !isDbtColumn
        ? null
        : /^\s*config:\s*\n\s+meta:/m.test(content)
          ? 'config'
          : 'meta';
    // Someone else, or the agent, changed this field after the typing began
    const hasMoved = base !== null && base !== shown && base !== awaited;
    const setText = (next: string | null) => {
        if (text === null && next !== null)
            track({
                name: EventName.SEMANTIC_STUDIO_EDIT_STARTED,
                properties: { projectId: projectUuid, kind: 'field' },
            });
        const from = next === null ? null : (base ?? awaited ?? shown);
        keep(
            draftKey,
            next === null || from === null ? null : { text: next, base: from },
        );
        setBase(from);
        setTextOnly(next);
    };
    // A property is rewritten here only when the result is the same YAML with that one value changed
    const rewrite = (key: string, value: string): string | null => {
        const next = writeProperty(current, key, value, dbtMeta);
        // A # inside quotes is text, so quoted strings are set aside before comments are counted
        const comments = (yaml: string) =>
            yaml
                .split('\n')
                .filter((line) =>
                    /(^|\s)#/.test(
                        line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/g, '""'),
                    ),
                ).length;
        const reads = readProperty(next, key, dbtMeta);
        return reads === value.replace(/\n+$/, '') &&
            comments(next) >= comments(current)
            ? next
            : null;
    };
    const submit = () => {
        if (!isDirty || source.isBusy || text === null || !canEdit) return;
        if (hasMoved) {
            setNotice(
                'This field changed since you started typing. Discard to load the latest, then make your edit again.',
            );
            return;
        }
        const typed = text;
        const pad = ' '.repeat(indent);
        setNotice('Saving…');
        source.save(
            [
                ...lines.slice(0, block.start - 1),
                ...typed
                    .split('\n')
                    .map((line) => (line.trim() === '' ? line : pad + line)),
                ...lines.slice(block.end),
            ].join('\n'),
            (error) => {
                if (error === null) {
                    setSaved({ text: typed, over: content });
                    // Typed on while it saved: that typing stays, now over what was just saved
                    const typedOn =
                        latest.current !== null && latest.current !== typed;
                    keep(
                        draftKey,
                        typedOn && latest.current !== null
                            ? { text: latest.current, base: typed }
                            : null,
                    );
                    setBase(typedOn ? typed : null);
                }
                setNotice(error ?? 'Saved');
            },
        );
    };
    return (
        <>
            {words.map(({ name, key, placeholder, fallback }) => (
                <Fragment key={name}>
                    <span className={classes.term}>{name}</span>
                    <Textarea
                        variant="unstyled"
                        className={classes.value}
                        aria-label={name}
                        // An unset word shows what the field falls back to, such as the label made from its name
                        placeholder={fallback || placeholder}
                        autosize
                        minRows={1}
                        maxRows={6}
                        readOnly={!canEdit}
                        value={
                            typing?.key === key
                                ? typing.value
                                : readProperty(current, key, dbtMeta)
                        }
                        onChange={(event) => {
                            const { value } = event.currentTarget;
                            const next = rewrite(key, value);
                            if (next === null) {
                                setNotice(
                                    'This one is edited in the code below: rewriting it from here would change other lines.',
                                );
                                return;
                            }
                            setTyping({ key, value });
                            setText(next);
                            setNotice(null);
                        }}
                        onBlur={() => {
                            setTyping(null);
                            if (text !== null && text !== seed) {
                                setSeed(text);
                                setMount(mount + 1);
                            }
                        }}
                    />
                </Fragment>
            ))}
            <span className={classes.term} data-after>
                Code
            </span>
            <Box
                className={classes.fieldCode}
                data-after
                onKeyDownCapture={(event) => {
                    if (
                        (event.metaKey || event.ctrlKey) &&
                        event.key.toLowerCase() === 's'
                    ) {
                        event.preventDefault();
                        submit();
                    }
                }}
            >
                <Box className={classes.fieldCodeBody}>
                    <WorkerPoolContextProvider
                        poolOptions={PIERRE_POOL_OPTIONS}
                        highlighterOptions={PIERRE_HIGHLIGHTER_OPTIONS}
                    >
                        <EditProvider createEditor={createEditor}>
                            <File
                                key={mount}
                                file={{
                                    name: source.fileName,
                                    contents: seed ?? shown,
                                }}
                                options={{
                                    ...pierreThemeFor(colorScheme),
                                    overflow: 'wrap',
                                    disableFileHeader: true,
                                    disableLineNumbers: true,
                                    // The surface behind the code is the panel's, not the theme's
                                    unsafeCSS: SEE_THROUGH_CSS,
                                }}
                                edit={canEdit}
                                onEditChange={(event) => {
                                    setText(event.file.contents);
                                    setNotice(null);
                                }}
                                onEditComplete={() => 'accept'}
                            />
                        </EditProvider>
                    </WorkerPoolContextProvider>
                </Box>
                <Box className={classes.fieldCodeFoot}>
                    <Text
                        fz={12}
                        c={isRenamed && !notice ? 'orange' : 'dimmed'}
                        truncate
                        ff={
                            notice || isRenamed || source.readOnlyReason
                                ? undefined
                                : 'monospace'
                        }
                    >
                        {notice ??
                            (isRenamed ? renameNote : null) ??
                            source.readOnlyReason ??
                            source.fileName}
                    </Text>
                    <Box className={classes.fieldCodeActions}>
                        {isDirty && canEdit ? (
                            <>
                                <Anchor
                                    component="button"
                                    fw={500}
                                    disabled={source.isBusy}
                                    onClick={submit}
                                >
                                    Save {MOD_KEY}S
                                </Anchor>
                                <Anchor
                                    component="button"
                                    c="dimmed"
                                    onClick={() => {
                                        setText(null);
                                        setSeed(null);
                                        setSaved(null);
                                        setNotice(null);
                                        setMount(mount + 1);
                                    }}
                                >
                                    Discard
                                </Anchor>
                            </>
                        ) : (
                            actions
                        )}
                    </Box>
                </Box>
            </Box>
        </>
    );
};

const FieldCodeEditor: FC<EditorProps> = (props) => {
    const { fieldName, modelName, source, words } = props;
    const { content } = source;
    const block = content
        ? findModelField(content, modelName, fieldName)
        : null;
    if (!content || !block) {
        return <ReadOnlyWords words={words} note={null} />;
    }
    // A name defined twice in one file, such as a column in two models, cannot be told apart here
    if (block.count > 1) {
        return (
            <ReadOnlyWords
                words={words}
                note={`${fieldName} is defined more than once in ${source.fileName}, so it is edited in the Code view.`}
            />
        );
    }
    return <FieldCodeBody {...props} content={content} block={block} />;
};

const DbtFieldCode: FC<{
    fieldName: string;
    path: string;
    edit: DbtEdit;
    modelName: string;
    draftKey: string;
    words: FieldWord[];
    actions: ReactNode;
    renameNote: string;
}> = ({
    fieldName,
    path,
    edit: { target, onSaved },
    modelName,
    draftKey,
    words,
    actions,
    renameNote,
}) => {
    const { data: file, isFetching } = useStudioSourceFile(
        target.projectUuid,
        target.prUrl,
        target.head,
        path,
    );
    const save = useSaveStudioSource(target.projectUuid, target.startThread);
    return (
        <FieldCodeEditor
            fieldName={fieldName}
            projectUuid={target.projectUuid}
            modelName={modelName}
            draftKey={draftKey}
            words={words}
            actions={actions}
            renameNote={renameNote}
            source={{
                fileName: fileNameOf(path),
                isRepository: true,
                content: file?.content ?? null,
                readOnlyReason: target.readOnlyReason,
                isBusy: save.isLoading || isFetching,
                save: (content, done) =>
                    save.mutate(
                        {
                            path,
                            content,
                            revision: file?.revision ?? null,
                            prUrl: target.prUrl,
                            threadUuid: target.threadUuid,
                            newChangeAgentUuid: target.newChangeAgentUuid,
                        },
                        {
                            onSuccess: (result) => {
                                if (result.status === 'failed')
                                    return done(result.error);
                                done(null);
                                onSaved(result.prUrl, result.thread);
                            },
                            onError: ({ error }) => done(error.message),
                        },
                    ),
            }}
        />
    );
};

const DraftFieldCode: FC<{
    fieldName: string;
    projectUuid: string;
    modelName: string;
    readOnlyReason: string | null;
    draftKey: string;
    words: FieldWord[];
    actions: ReactNode;
    renameNote: string;
}> = ({
    fieldName,
    projectUuid,
    modelName,
    readOnlyReason,
    draftKey,
    words,
    actions,
    renameNote,
}) => {
    const { data: model } = useSemanticLayerModel(projectUuid, modelName);
    const drafted = findCheckedOutModel(useStudioCheckout().shown, modelName);
    const content = drafted ? drafted.contentAfter : (model?.content ?? null);
    const save = useSaveDraftModel(projectUuid);
    return (
        <FieldCodeEditor
            fieldName={fieldName}
            projectUuid={projectUuid}
            modelName={modelName}
            draftKey={draftKey}
            words={words}
            actions={actions}
            renameNote={renameNote}
            source={{
                fileName: `${modelName}.yml`,
                isRepository: false,
                content,
                readOnlyReason,
                isBusy: save.isLoading,
                save: (next, done) =>
                    save.mutate(
                        {
                            model: modelName,
                            base: content ?? '',
                            content: next,
                        },
                        {
                            onSuccess: (result) =>
                                done(
                                    result.status === 'failed'
                                        ? result.error
                                        : null,
                                ),
                            onError: ({ error }) => done(error.message),
                        },
                    ),
            }}
        />
    );
};

// Where the YAML cannot be read, the compiled field's words are shown as they are
const ReadOnlyWords: FC<{ words: FieldWord[]; note: string | null }> = ({
    words,
    note,
}) => (
    <>
        {words.map(({ name, fallback, placeholder }) => (
            <Fragment key={name}>
                <span className={classes.term}>{name}</span>
                <Text
                    className={classes.facts}
                    c={fallback ? undefined : 'dimmed'}
                >
                    {fallback || placeholder}
                </Text>
            </Fragment>
        ))}
        {note ? (
            <>
                <span />
                <Text className={classes.facts}>{note}</Text>
            </>
        ) : null}
    </>
);

/** A field's words and its lines of YAML under its row, edited and saved without leaving the model. */
export const FieldCode: FC<{
    fieldName: string;
    projectUuid: string;
    modelName: string;
    /** The repository file that defines the field; null on a project that keeps its YAML in the app. */
    path: string | null;
    dbt: DbtEdit | null;
    readOnlyReason: string | null;
    words: FieldWord[];
    /** What can be done with the field, shown at the foot of its code. */
    actions: ReactNode;
    renameNote: string;
    /** The project, draft and model the field's unsaved typing belongs to. */
    draftScope: string;
    /** False where the model has no YAML file to read. */
    hasFile: boolean;
}> = ({
    fieldName,
    projectUuid,
    modelName,
    path,
    dbt,
    readOnlyReason,
    words,
    actions,
    renameNote,
    draftScope,
    hasFile,
}) =>
    !hasFile ? (
        <ReadOnlyWords words={words} note={null} />
    ) : path === null ? (
        <DraftFieldCode
            fieldName={fieldName}
            projectUuid={projectUuid}
            modelName={modelName}
            readOnlyReason={readOnlyReason}
            draftKey={`${draftScope}:${fieldName}`}
            words={words}
            actions={actions}
            renameNote={renameNote}
        />
    ) : dbt ? (
        <DbtFieldCode
            fieldName={fieldName}
            path={path}
            edit={dbt}
            modelName={modelName}
            draftKey={`${draftScope}:${fieldName}`}
            words={words}
            actions={actions}
            renameNote={renameNote}
        />
    ) : (
        <ReadOnlyWords words={words} note={null} />
    );
