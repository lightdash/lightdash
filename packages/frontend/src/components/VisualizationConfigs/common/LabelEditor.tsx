import { type ParametersValuesMap } from '@lightdash/common';
import {
    Button,
    Group,
    ActionIcon,
    Input,
    Menu,
    Paper,
    Text,
} from '@mantine/core';
import { IconAlertTriangle, IconPlus } from '@tabler/icons-react';
import { type IDisposable, type languages } from 'monaco-editor';
import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    type FC,
    type ReactNode,
} from 'react';
import { getLightdashMonacoTheme } from '../../../features/sqlRunner/utils/monaco';
import { useEditorTheme } from '../../../hooks/useEditorTheme';
import '../../../styles/monaco.css';
import MantineIcon from '../../common/MantineIcon';
import {
    Editor,
    type BeforeMount,
    type EditorProps,
    type Monaco,
    type OnMount,
} from '../../MonacoEditor';
import styles from './LabelEditor.module.css';
import {
    getLabelParameterWarning,
    replaceLabelParameter,
} from './labelParameterWarning';
import { useDebouncedDraft } from './useDebouncedDraft';

const MONACO_DEFAULT_OPTIONS: EditorProps['options'] = {
    cursorBlinking: 'smooth',
    folding: false,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    wordWrap: 'on',
    quickSuggestions: true,
    contextmenu: false,
    automaticLayout: true,
    tabSize: 2,
    lineNumbers: 'off',
    glyphMargin: false,
    lineDecorationsWidth: 0,
    lineNumbersMinChars: 0,
    fixedOverflowWidgets: true,
    renderLineHighlight: 'none',
};

// Each LabelEditor registers its completion provider against a private Monaco
// language id. Monaco language providers are global, so mounting several editors
// against a shared language (e.g. 'plaintext') stacks duplicate providers and
// repeats every suggestion once per editor.

const registerCompletionProvider = (
    monaco: Monaco,
    language: string,
    fields: string[],
    parameterNames: string[],
): IDisposable => {
    return monaco.languages.registerCompletionItemProvider(language, {
        provideCompletionItems: (model, position) => {
            const wordUntilPosition = model.getWordUntilPosition(position);
            const range = {
                startLineNumber: position.lineNumber,
                endLineNumber: position.lineNumber,
                startColumn: wordUntilPosition.startColumn,
                endColumn: wordUntilPosition.endColumn,
            };

            const afterDollar =
                model.getLineContent(position.lineNumber)[
                    position.column - 2
                ] === '$';
            const suggestion = (
                label: string,
                detail: string,
                suffix = '',
            ): languages.CompletionItem => ({
                label,
                kind: monaco.languages.CompletionItemKind.Variable,
                insertText: afterDollar
                    ? `{${label}}${suffix}`
                    : `\${${label}}`,
                range,
                detail,
            });
            const suggestions = [
                ...fields.map((field) =>
                    suggestion(
                        `${field}.granularity`,
                        'Date granularity (day, week, month...)',
                        ' ',
                    ),
                ),
                ...parameterNames.map((name) =>
                    suggestion(
                        `ld.parameters.${name}`,
                        'Selected parameter value',
                    ),
                ),
            ];

            return { suggestions };
        },
        triggerCharacters: ['$'],
    });
};

const ParameterMenu: FC<{
    parameters: ParametersValuesMap;
    onSelect: (name: string) => void;
}> = ({ parameters, onSelect }) => (
    <Menu position="bottom-end" width={240} returnFocus={false}>
        <Menu.Target>
            <Button
                className={styles.parameterButton}
                variant="subtle"
                size="compact-xs"
                leftSection={<MantineIcon icon={IconPlus} size="xs" />}
            >
                Parameter
            </Button>
        </Menu.Target>
        <Menu.Dropdown mah={260} className={styles.parameterMenu}>
            {Object.entries(parameters).map(([name, value]) => {
                return (
                    <Menu.Item key={name} onClick={() => onSelect(name)}>
                        <Group justify="space-between" gap="xs" wrap="nowrap">
                            <Text size="xs" fw={500} truncate>
                                {name}
                            </Text>
                            <Text size="xs" c="dimmed" truncate>
                                {Array.isArray(value)
                                    ? value.join(', ')
                                    : String(value)}
                            </Text>
                        </Group>
                    </Menu.Item>
                );
            })}
        </Menu.Dropdown>
    </Menu>
);

type LabelEditorProps = {
    label?: string;
    value: string;
    placeholder?: string;
    description?: string;
    onChange: (value: string) => void;
    fields: string[];
    parameters?: ParametersValuesMap;
    heading?: ReactNode;
    readOnly?: boolean;
};

export const LabelEditor: FC<LabelEditorProps> = ({
    label,
    value,
    placeholder,
    description,
    onChange,
    fields,
    parameters,
    heading,
    readOnly = false,
}) => {
    const MONACO_LINE_HEIGHT = 19;
    const MONACO_PADDING = 16;
    const MAX_LINES = 10;

    const calculateEditorHeight = (lineCount: number): number => {
        const lines = Math.min(lineCount || 1, MAX_LINES);
        return lines * MONACO_LINE_HEIGHT + MONACO_PADDING;
    };

    const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
    const parameterNames = useMemo(
        () => parameters && Object.keys(parameters),
        [parameters],
    );
    const reactId = useId();
    const languageId = useMemo(
        () => `label-editor-${reactId.replace(/:/g, '')}`,
        [reactId],
    );

    const { monaco: monacoTheme } = useEditorTheme();
    const [localValue, setLocalValue, flushLocalValue] = useDebouncedDraft(
        value,
        onChange,
        { delay: 500 },
    );
    const contentDisposableRef = useRef<IDisposable | null>(null);
    const completionDisposableRef = useRef<IDisposable | null>(null);
    const [editorHeight, setEditorHeight] = useState(calculateEditorHeight(1));

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            contentDisposableRef.current?.dispose();
            completionDisposableRef.current?.dispose();
        };
    }, []);

    const [monacoOptions, setMonacoOptions] = useState<
        EditorProps['options'] | undefined
    >();

    useEffect(() => {
        const containerId = 'monaco-overflow-container';
        let container = document.getElementById(containerId);
        if (!container) {
            const wrapper = document.createElement('div');
            wrapper.className = 'monaco-editor';
            container = document.createElement('div');
            container.id = containerId;
            wrapper.appendChild(container);
            document.getElementById('root')?.appendChild(wrapper);
        }
        setMonacoOptions({
            ...MONACO_DEFAULT_OPTIONS,
            overflowWidgetsDomNode: container,
            readOnly,
        });
    }, [readOnly]);

    const beforeMount: BeforeMount = useCallback(
        (monaco) => {
            monaco.languages.register({ id: languageId });
            completionDisposableRef.current?.dispose();
            completionDisposableRef.current = registerCompletionProvider(
                monaco,
                languageId,
                fields,
                parameterNames ?? [],
            );

            const lightTheme = getLightdashMonacoTheme('light');
            const darkTheme = getLightdashMonacoTheme('dark');

            monaco.editor.defineTheme('lightdash-light', {
                base: 'vs',
                inherit: true,
                rules: [],
                colors: { ...lightTheme.colors },
            });
            monaco.editor.defineTheme('lightdash-dark', {
                base: 'vs-dark',
                inherit: true,
                rules: [],
                colors: { ...darkTheme.colors },
            });
        },
        [fields, languageId, parameterNames],
    );

    const onMount: OnMount = useCallback((monacoEditor) => {
        editorRef.current = monacoEditor;
        const model = monacoEditor.getModel();
        if (model) {
            setEditorHeight(calculateEditorHeight(model.getLineCount()));
            contentDisposableRef.current = model.onDidChangeContent(() => {
                setEditorHeight(calculateEditorHeight(model.getLineCount()));
            });
        }
    }, []);

    if (!monacoOptions) return null;

    const warning =
        !readOnly && parameterNames
            ? getLabelParameterWarning(localValue, parameterNames)
            : null;
    const suggestion = warning?.suggestion;

    return (
        <Input.Wrapper className={styles.labelRow} description={description}>
            {(heading || label) && (
                <Group
                    justify="space-between"
                    gap={4}
                    mb={heading ? 'xs' : 0}
                    wrap="nowrap"
                >
                    {heading ?? <Input.Label>{label}</Input.Label>}
                    {!readOnly && parameters && parameterNames?.length ? (
                        <ParameterMenu
                            parameters={parameters}
                            onSelect={(name) => {
                                const editor = editorRef.current;
                                if (!editor) return;
                                editor.focus();
                                editor.trigger('parameter-picker', 'type', {
                                    text: `\${ld.parameters.${name}}`,
                                });
                            }}
                        />
                    ) : null}
                </Group>
            )}
            <Paper
                className={`${styles.editorWrapper} ${readOnly ? styles.editorWrapperReadOnly : ''}`}
                radius="md"
                pos="relative"
                onBlur={flushLocalValue}
            >
                {localValue.length === 0 && placeholder ? (
                    <Text
                        ml="sm"
                        pos="absolute"
                        c="dimmed"
                        fz="xs"
                        className={styles.placeholderText}
                    >
                        {placeholder}
                    </Text>
                ) : null}
                <Editor
                    beforeMount={beforeMount}
                    onMount={onMount}
                    value={localValue}
                    options={monacoOptions}
                    onChange={(v) => setLocalValue(v ?? '')}
                    language={languageId}
                    height={`${editorHeight}px`}
                    width={parameterNames ? 'calc(100% - 24px)' : '100%'}
                    theme={monacoTheme}
                    wrapperProps={{
                        id: 'label-editor',
                    }}
                />
                {warning && (
                    <Menu
                        trigger="click-hover"
                        position="bottom-end"
                        openDelay={100}
                        closeDelay={200}
                        withArrow
                    >
                        <Menu.Target>
                            <ActionIcon
                                aria-label={`Unknown parameter: ${warning.name}`}
                                size="xs"
                                variant="subtle"
                                color="yellow.8"
                                pos="absolute"
                                top={8}
                                right={5}
                            >
                                <MantineIcon
                                    icon={IconAlertTriangle}
                                    size={14}
                                />
                            </ActionIcon>
                        </Menu.Target>
                        <Menu.Dropdown maw={280} className={styles.warningMenu}>
                            <Menu.Label>
                                Unknown parameter “{warning.name}”
                            </Menu.Label>
                            {suggestion && (
                                <Menu.Item
                                    onClick={() => {
                                        setLocalValue(
                                            replaceLabelParameter(
                                                localValue,
                                                warning.name,
                                                suggestion,
                                            ),
                                        );
                                        flushLocalValue();
                                    }}
                                >
                                    Did you mean <strong>{suggestion}</strong>?
                                </Menu.Item>
                            )}
                        </Menu.Dropdown>
                    </Menu>
                )}
            </Paper>
        </Input.Wrapper>
    );
};
