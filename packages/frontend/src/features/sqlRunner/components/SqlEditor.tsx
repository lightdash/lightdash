import { Box, Center, Loader } from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import { debounce, isEmpty } from 'es-toolkit/compat';
import { type editor } from 'monaco-editor';
import { useCallback, useEffect, useMemo, useRef, type FC } from 'react';
import { type TourEditable } from '../../../components/common/GuidedTour/GuidedTour';
import SuboptimalState from '../../../components/common/SuboptimalState/SuboptimalState';
import Editor, {
    useMonaco,
    type BeforeMount,
    type EditorProps,
    type OnChange,
    type OnMount,
} from '../../../components/MonacoEditor';
import '../../../styles/monaco.css';
import { useParameters } from '../../../hooks/parameters/useParameters';
import { useEditorTheme } from '../../../hooks/useEditorTheme';
import { useProject } from '../../../hooks/useProject';
import { useDetectedTableFields } from '../hooks/useDetectedTableFields';
import { useLiveSqlTables } from '../hooks/useLiveSqlTables';
import {
    useTableFields,
    type WarehouseTableField,
    type WarehouseTableFieldWithContext,
} from '../hooks/useTableFields';
import { useTables, type TablesBySchema } from '../hooks/useTables';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { setSql } from '../store/sqlRunnerSlice';
import { isLiveTableRef } from '../utils/liveTables';
import {
    getLightdashMonacoTheme,
    getMonacoLanguage,
    MONACO_DEFAULT_OPTIONS,
    registerCustomCompletionProvider,
    registerMonacoLanguage,
} from '../utils/monaco';
import { getSqlFunctions } from '../utils/sqlCompletion/vocabulary';
import {
    inferSqlEditorPreferences,
    requiresDatabasePrefix,
    withQuotedDatabasePrefix,
} from '../utils/sqlEditorPreferences';
import styles from './SqlEditor.module.css';

// monaco highlight character
export type MonacoHighlightChar = {
    line: number;
    char: number;
};

// monaco highlight line
type MonacoHighlightLine = {
    start: MonacoHighlightChar;
    end?: MonacoHighlightChar;
};

const DEBOUNCE_TIME = 500;

// Widgets escape the card's overflow clipping; padding keeps line 1 off the toolbar.
const SQL_RUNNER_MONACO_OPTIONS: EditorProps['options'] = {
    ...MONACO_DEFAULT_OPTIONS,
    padding: { top: 12, bottom: 12 },
    fixedOverflowWidgets: true,
    // Suggestions come from the context-aware provider only
    wordBasedSuggestions: 'off',
};

export type SqlEditorProps = {
    onSubmit?: (sql: string) => void;
    highlightText?: MonacoHighlightLine;
    resetHighlightError?: () => void;
};

export type EditorTables = { database: string; tablesBySchema: TablesBySchema };

export type SqlEditorCatalog = {
    transformedData: EditorTables | undefined;
    isTablesDataLoading: boolean;
    tableFieldsData: WarehouseTableField[] | undefined;
    detectedTablesFieldData: WarehouseTableFieldWithContext[] | undefined;
    currentTable: string | undefined;
    currentSchema: string | undefined;
    databasePrefixRequired: boolean;
};

export const SqlEditor: FC<SqlEditorProps> = (props) => {
    const sql = useAppSelector((state) => state.sqlRunner.sql);
    const quoteChar = useAppSelector((state) => state.sqlRunner.quoteChar);
    const projectUuid = useAppSelector((state) => state.sqlRunner.projectUuid);

    const { data: tablesData, isLoading: isTablesDataLoading } = useTables({
        projectUuid,
    });
    const { data: project } = useProject(projectUuid);

    const activeTable = useAppSelector((state) => state.sqlRunner.activeTable);
    const activeSchema = useAppSelector(
        (state) => state.sqlRunner.activeSchema,
    );
    const activeDatabase = useAppSelector(
        (state) => state.sqlRunner.activeDatabase,
    );
    // A live table's columns come with the live tables, not from the warehouse
    const isLiveTableActive = isLiveTableRef({
        database: activeDatabase,
        schema: activeSchema,
    });
    const currentTable = isLiveTableActive ? undefined : activeTable;
    const currentSchema = isLiveTableActive ? undefined : activeSchema;

    const { data: tableFieldsData } = useTableFields({
        projectUuid,
        tableName: currentTable,
        schema: currentSchema,
        search: undefined,
    });

    const transformedData: EditorTables | undefined = useMemo(() => {
        if (!tablesData || isEmpty(tablesData)) return undefined;
        const [database] = Object.keys(tablesData);
        if (!database) return undefined;

        const tablesBySchema = Object.entries(tablesData).flatMap(
            ([, schemas]) =>
                Object.entries(schemas).map(([schema, tables]) => ({
                    schema,
                    tables,
                })),
        );
        return {
            database,
            tablesBySchema,
        };
    }, [tablesData]);

    // Use React Query to fetch field data for all detected tables in SQL
    const { data: detectedTablesFieldData } = useDetectedTableFields({
        sql,
        quoteChar,
        projectUuid,
        transformedData,
    });

    return (
        <SqlEditorView
            {...props}
            catalog={{
                transformedData,
                isTablesDataLoading,
                tableFieldsData,
                detectedTablesFieldData,
                currentTable,
                currentSchema,
                databasePrefixRequired: requiresDatabasePrefix(
                    project?.warehouseConnection,
                ),
            }}
        />
    );
};

export const SqlEditorView: FC<
    SqlEditorProps & { catalog: SqlEditorCatalog }
> = ({ onSubmit, highlightText, resetHighlightError, catalog }) => {
    const {
        transformedData,
        isTablesDataLoading,
        tableFieldsData,
        detectedTablesFieldData,
        currentTable,
        currentSchema,
        databasePrefixRequired,
    } = catalog;
    const { monaco: monacoTheme } = useEditorTheme();
    const sql = useAppSelector((state) => state.sqlRunner.sql);
    const dispatch = useAppDispatch();
    const quoteChar = useAppSelector((state) => state.sqlRunner.quoteChar);
    const projectUuid = useAppSelector((state) => state.sqlRunner.projectUuid);
    const { data: liveTables } = useLiveSqlTables(projectUuid);
    const warehouseConnectionType = useAppSelector(
        (state) => state.sqlRunner.warehouseConnectionType,
    );

    // Suggestions follow how the query writes identifiers, unless the connection needs the full path
    const { quotePreference, casePreference, qualification } = useMemo(() => {
        const inferred = inferSqlEditorPreferences(
            sql,
            quoteChar,
            warehouseConnectionType,
        );
        return databasePrefixRequired
            ? withQuotedDatabasePrefix(inferred)
            : inferred;
    }, [sql, quoteChar, warehouseConnectionType, databasePrefixRequired]);
    const settings = useMemo(
        () => ({ quotePreference, casePreference, qualification }),
        [quotePreference, casePreference, qualification],
    );

    // Fetch all available parameters for the project
    const { data: availableParameters } = useParameters(projectUuid, undefined);

    const editorRef = useRef<Parameters<OnMount>['0'] | null>(null);
    const wrapperRef = useRef<HTMLDivElement & TourEditable>(null);

    const language = useMemo(
        () => getMonacoLanguage(warehouseConnectionType),
        [warehouseConnectionType],
    );

    const beforeMount: BeforeMount = useCallback(
        (monaco) => {
            registerMonacoLanguage(monaco, language);
            monaco.editor.defineTheme('lightdash-light', {
                base: 'vs',
                inherit: true,
                ...getLightdashMonacoTheme('light'),
            });
            monaco.editor.defineTheme('lightdash-dark', {
                base: 'vs-dark',
                inherit: true,
                ...getLightdashMonacoTheme('dark'),
            });
        },
        [language],
    );

    const monaco = useMonaco();
    const decorationsCollectionRef =
        useRef<editor.IEditorDecorationsCollection | null>(null); // Ref to store the decorations collection
    const completionProviderRef = useRef<{ dispose: () => void } | null>(null); // Ref to store the completion provider

    const onMount: OnMount = useCallback(
        (editorObj, monacoObj) => {
            editorRef.current = editorObj;
            if (wrapperRef.current) {
                wrapperRef.current.tourEditor = {
                    getValue: () => editorObj.getValue(),
                    setValue: (value) => editorObj.setValue(value),
                };
            }
            decorationsCollectionRef.current =
                editorObj.createDecorationsCollection();
            editorObj.addCommand(
                monacoObj.KeyMod.CtrlCmd | monacoObj.KeyCode.Enter,
                () => {
                    const currentSql = editorObj.getValue();
                    if (!onSubmit) return;
                    onSubmit(currentSql ?? '');
                },
            );
            // Runs just the highlighted text, or everything when nothing is selected
            editorObj.addCommand(
                monacoObj.KeyMod.CtrlCmd |
                    monacoObj.KeyMod.Shift |
                    monacoObj.KeyCode.Enter,
                () => {
                    if (!onSubmit) return;
                    const selection = editorObj.getSelection();
                    const selected =
                        selection && !selection.isEmpty()
                            ? editorObj.getModel()?.getValueInRange(selection)
                            : undefined;
                    onSubmit(selected?.trim() || editorObj.getValue());
                },
            );

            // When creating a new sql query, focus the editor so the user can start typing immediately
            editorObj.focus();
        },
        [onSubmit],
    );

    // Register completion provider reactively when data changes
    useEffect(() => {
        // Setup logic only runs when all dependencies are available
        if (monaco && quoteChar) {
            // Dispose of the previous completion provider
            if (completionProviderRef.current) {
                completionProviderRef.current.dispose();
                completionProviderRef.current = null;
            }
            // Transform current table fields to include context and combine with detected table fields
            const currentTableFieldsWithContext = (tableFieldsData || []).map(
                (field) => ({
                    ...field,
                    table: currentTable || '',
                    schema: currentSchema || '',
                }),
            );
            const allFieldsData = [
                ...currentTableFieldsWithContext,
                ...(detectedTablesFieldData || []),
            ];

            // Always register completion provider, even without tables
            const provider = registerCustomCompletionProvider(
                monaco,
                language,
                {
                    quoteChar,
                    warehouseType: warehouseConnectionType,
                    catalog: transformedData,
                    fields: allFieldsData,
                    parameters: availableParameters ?? {},
                    functions: getSqlFunctions(warehouseConnectionType),
                    settings,
                    activeTable:
                        currentTable && currentSchema
                            ? { table: currentTable, schema: currentSchema }
                            : null,
                    liveTables: liveTables ?? [],
                },
            );
            completionProviderRef.current = provider;
        }
        // Cleanup function always runs on unmount regardless of conditions
        return () => {
            if (completionProviderRef.current) {
                completionProviderRef.current.dispose();
                completionProviderRef.current = null;
            }
        };
    }, [
        monaco,
        language,
        quoteChar,
        transformedData,
        tableFieldsData,
        detectedTablesFieldData,
        currentTable,
        currentSchema,
        warehouseConnectionType,
        settings,
        availableParameters,
        liveTables,
    ]);

    useEffect(() => {
        // remove any existing decorations
        if (decorationsCollectionRef.current) {
            decorationsCollectionRef.current.set([]);
        }
        if (!editorRef.current || !monaco || !decorationsCollectionRef.current)
            return;
        // do nothing if no highlightText is provided
        if (!highlightText) return;
        // if no end, highlight only the start + 1 character
        if (!highlightText.end) {
            highlightText.end = {
                line: highlightText.start.line,
                char: highlightText.start.char + 1,
            };
        }
        const model = editorRef.current.getModel();
        const word = model?.getWordAtPosition({
            lineNumber: highlightText.start.line,
            column: highlightText.start.char,
        });
        // Tint the whole line, squiggle the offending token (or the reported span)
        const spanRange = word
            ? new monaco.Range(
                  highlightText.start.line,
                  word.startColumn,
                  highlightText.start.line,
                  word.endColumn,
              )
            : new monaco.Range(
                  highlightText.start.line,
                  highlightText.start.char,
                  highlightText.end.line,
                  highlightText.end.char,
              );
        decorationsCollectionRef.current.set([
            {
                range: new monaco.Range(
                    highlightText.start.line,
                    1,
                    highlightText.start.line,
                    1,
                ),
                options: { isWholeLine: true, className: 'editorErrorLine' },
            },
            {
                range: spanRange,
                options: { inlineClassName: 'editorErrorSquiggle' },
            },
        ]);
    }, [sql, monaco, highlightText]);

    const revealRequest = useAppSelector(
        (state) => state.sqlRunner.editorRevealRequest,
    );
    useEffect(() => {
        if (!revealRequest || !editorRef.current) return;
        const position = {
            lineNumber: revealRequest.line,
            column: revealRequest.char,
        };
        editorRef.current.setPosition(position);
        editorRef.current.revealLineInCenter(position.lineNumber);
        editorRef.current.focus();
    }, [revealRequest]);

    const debouncedSetSql = useMemo(
        () =>
            debounce(
                (valStr: string) => dispatch(setSql(valStr)),
                DEBOUNCE_TIME,
            ),
        [dispatch],
    );

    const onChange: OnChange = useCallback(
        (val: string | undefined) => {
            if (highlightText && resetHighlightError) {
                resetHighlightError();
            }
            debouncedSetSql(val ?? '');
        },
        [debouncedSetSql, highlightText, resetHighlightError],
    );

    if (isTablesDataLoading) {
        return (
            <Center h="100%">
                <Loader color="gray" size="xs" />
            </Center>
        );
    }

    if (!warehouseConnectionType) {
        return (
            <SuboptimalState
                title="Warehouse connection not available"
                icon={IconAlertCircle}
            />
        );
    }

    return (
        <Box
            ref={wrapperRef}
            h="100%"
            // Typed anchor for scope walkthroughs: the query. The card
            // suggests a query over the sample warehouse; the editor is
            // handed to the tour on mount (tourEditor).
            data-tour-anchor="sql-runner-editor"
            data-tour-hint="Write your query"
            data-tour-input="true"
            data-tour-suggest="SELECT status, COUNT(*) AS orders FROM jaffle.orders GROUP BY 1"
            data-tour-scope="manage:SqlRunner"
            data-tour-look="1"
            data-tour-after='[data-tour-nav="new-sql-runner"]'
            data-tour-label="Write a query, then run it"
            data-tour-docs="explore/sql-runner.mdx#getting-started-with-the-sql-runner:p5:1"
        >
            <Editor
                className={styles.editor}
                loading={<Loader color="gray" size="xs" />}
                beforeMount={beforeMount}
                onMount={onMount}
                language={language}
                value={sql}
                onChange={onChange}
                options={SQL_RUNNER_MONACO_OPTIONS}
                theme={monacoTheme}
            />
        </Box>
    );
};
