import { CAPTURE_IGNORE_ATTRIBUTE } from '../../capture/frameSource';

/** Elements carrying this attribute, and everything inside them, are invisible to the agent. */
export const PAGE_TOOLS_IGNORE_ATTRIBUTE = 'data-agent-page-ignore';

const MAX_OUTLINE_LENGTH = 6000;
const MAX_NAME_LENGTH = 120;
// Longer runs of the same kind of item show this many, then a count.
// Only items that repeat by nature: controls and links are each worth their line.
const REPEATING_ROLES = new Set([
    'row',
    'listitem',
    'option',
    'treeitem',
    'menuitem',
]);
const REPEAT_THRESHOLD = 8;
const REPEATS_SHOWN = 5;
const SUMMARY_ROLES = new Set(['heading', 'tab', 'table', 'grid', 'dialog']);
const MAX_SUMMARY_HEADING_LEVEL = 3;

type SnapshotNode =
    | { kind: 'text'; text: string }
    | {
          kind: 'element';
          role: string;
          name: string;
          states: string[];
          children: SnapshotNode[];
      };

const SKIPPED_TAGS = new Set([
    'script',
    'style',
    'noscript',
    'template',
    'svg',
    'head',
]);

const INTERACTIVE_ROLES = new Set([
    'button',
    'link',
    'textbox',
    'searchbox',
    'combobox',
    'checkbox',
    'radio',
    'switch',
    'slider',
    'spinbutton',
    'tab',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'option',
    'treeitem',
]);

// Named by their own text unless they hold a control.
const LEAF_ROLES = new Set([
    'heading',
    'cell',
    'gridcell',
    'columnheader',
    'rowheader',
    'img',
    'alert',
    'status',
]);

const CONTAINER_ROLES = new Set([
    'navigation',
    'main',
    'dialog',
    'alertdialog',
    'table',
    'grid',
    'row',
    'tablist',
    'tabpanel',
    'menu',
    'listbox',
    'toolbar',
    'form',
    'region',
    'complementary',
    'banner',
]);

const INPUT_TYPE_ROLES: Record<string, string> = {
    button: 'button',
    submit: 'button',
    reset: 'button',
    checkbox: 'checkbox',
    radio: 'radio',
    range: 'slider',
    number: 'spinbutton',
    search: 'searchbox',
};

const TAG_ROLES: Record<string, string> = {
    button: 'button',
    summary: 'button',
    select: 'combobox',
    textarea: 'textbox',
    h1: 'heading',
    h2: 'heading',
    h3: 'heading',
    h4: 'heading',
    h5: 'heading',
    h6: 'heading',
    nav: 'navigation',
    main: 'main',
    aside: 'complementary',
    dialog: 'dialog',
    table: 'table',
    tr: 'row',
    th: 'columnheader',
    td: 'cell',
    img: 'img',
};

const INTERACTIVE_SELECTOR =
    'a[href],button,input:not([type="hidden"]),select,textarea,summary,[contenteditable="true"],[role]';

const clean = (text: string | null | undefined): string =>
    (text ?? '').replace(/\s+/g, ' ').trim();

const clip = (text: string): string =>
    text.length > MAX_NAME_LENGTH
        ? `${text.slice(0, MAX_NAME_LENGTH - 1)}…`
        : text;

const tagOf = (el: Element): string => el.tagName.toLowerCase();

const inputType = (el: Element): string =>
    (el.getAttribute('type') ?? 'text').toLowerCase();

const implicitRole = (el: Element): string | null => {
    const tag = tagOf(el);
    if (tag === 'a') return el.hasAttribute('href') ? 'link' : null;
    if (tag === 'input') {
        const type = inputType(el);
        if (type === 'hidden') return null;
        return INPUT_TYPE_ROLES[type] ?? 'textbox';
    }
    return TAG_ROLES[tag] ?? null;
};

const roleOf = (el: Element): string | null => {
    const explicit = clean(el.getAttribute('role')).split(' ')[0];
    if (explicit && explicit !== 'presentation' && explicit !== 'none') {
        return explicit;
    }
    if (el.getAttribute('contenteditable') === 'true') return 'textbox';
    return implicitRole(el);
};

const isHidden = (el: Element): boolean => {
    if (SKIPPED_TAGS.has(tagOf(el))) return true;
    if (el.hasAttribute('hidden')) return true;
    if (el.getAttribute('aria-hidden') === 'true') return true;
    if (el.hasAttribute(PAGE_TOOLS_IGNORE_ATTRIBUTE)) return true;
    if (el.hasAttribute(CAPTURE_IGNORE_ATTRIBUTE)) return true;
    const style = window.getComputedStyle(el);
    return style.display === 'none' || style.visibility === 'hidden';
};

const labelledByText = (el: Element): string =>
    clean(el.getAttribute('aria-labelledby'))
        .split(' ')
        .filter((id) => id !== '')
        .map((id) => clean(el.ownerDocument.getElementById(id)?.textContent))
        .filter((text) => text !== '')
        .join(' ');

const formLabelText = (el: Element): string => {
    const labels =
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement
            ? Array.from(el.labels ?? [])
            : [];
    return labels.map((label) => clean(label.textContent)).join(' ');
};

const firstNonEmpty = (candidates: Array<string | null>): string =>
    candidates.map(clean).find((candidate) => candidate !== '') ?? '';

const explicitName = (el: Element): string =>
    firstNonEmpty([
        el.getAttribute('aria-label'),
        labelledByText(el),
        formLabelText(el),
    ]);

const isTextEntry = (el: Element): boolean =>
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement;

const pageElementName = (el: Element): string =>
    clip(
        firstNonEmpty([
            explicitName(el),
            el.getAttribute('placeholder'),
            el.getAttribute('alt'),
            isTextEntry(el) ? null : el.textContent,
            el.getAttribute('title'),
            el.getAttribute('data-testid'),
        ]),
    );

const ariaFlag = (el: Element, attribute: string, label: string): string[] =>
    el.getAttribute(attribute) === 'true' ? [label] : [];

const valueState = (el: Element): string[] => {
    if (el instanceof HTMLSelectElement) {
        const selected = clean(el.selectedOptions[0]?.textContent);
        return selected ? [`value="${clip(selected)}"`] : [];
    }
    if (el instanceof HTMLTextAreaElement) {
        return el.value ? [`value="${clip(clean(el.value))}"`] : [];
    }
    if (el instanceof HTMLInputElement) {
        const type = inputType(el);
        if (type === 'password') return [];
        if (type === 'checkbox' || type === 'radio') {
            return el.checked ? ['checked'] : [];
        }
        return el.value ? [`value="${clip(clean(el.value))}"`] : [];
    }
    return [];
};

const statesOf = (el: Element): string[] => [
    ...valueState(el),
    ...ariaFlag(el, 'aria-checked', 'checked'),
    ...ariaFlag(el, 'aria-selected', 'selected'),
    ...ariaFlag(el, 'aria-pressed', 'pressed'),
    ...ariaFlag(el, 'aria-expanded', 'expanded'),
    ...(el.getAttribute('aria-current') ? ['current'] : []),
    ...(el.hasAttribute('disabled') ||
    el.getAttribute('aria-disabled') === 'true'
        ? ['disabled']
        : []),
];

const headingLevel = (el: Element): string[] => {
    const match = /^h([1-6])$/.exec(tagOf(el));
    const level = match?.[1] ?? el.getAttribute('aria-level');
    return level ? [`level=${level}`] : [];
};

const mergeAdjacentText = (nodes: SnapshotNode[]): SnapshotNode[] =>
    nodes.reduce<SnapshotNode[]>((merged, node) => {
        const previous = merged[merged.length - 1];
        if (node.kind === 'text' && previous?.kind === 'text') {
            return [
                ...merged.slice(0, -1),
                { kind: 'text', text: `${previous.text} ${node.text}` },
            ];
        }
        return [...merged, node];
    }, []);

const leaf = (
    el: Element,
    role: string,
    overrides: Partial<Extract<SnapshotNode, { kind: 'element' }>> = {},
): SnapshotNode => ({
    kind: 'element',
    role,
    name: pageElementName(el),
    states: [],
    children: [],
    ...overrides,
});

const elementNodes = (el: Element): SnapshotNode[] => {
    if (isHidden(el)) return [];
    const tag = tagOf(el);
    if (tag === 'canvas' || tag === 'iframe') {
        return [
            leaf(el, tag, { name: explicitName(el) || pageElementName(el) }),
        ];
    }
    const role = roleOf(el);
    if (role && INTERACTIVE_ROLES.has(role)) {
        return [leaf(el, role, { states: statesOf(el) })];
    }
    if (role && LEAF_ROLES.has(role)) {
        const states = role === 'heading' ? headingLevel(el) : [];
        return el.querySelector(INTERACTIVE_SELECTOR)
            ? [
                  leaf(el, role, {
                      name: explicitName(el),
                      states,
                      children: childNodes(el),
                  }),
              ]
            : [leaf(el, role, { states })];
    }
    if (role && CONTAINER_ROLES.has(role)) {
        const children = childNodes(el);
        return children.length === 0
            ? []
            : [leaf(el, role, { name: explicitName(el), children })];
    }
    return childNodes(el);
};

function childNodes(parent: Element): SnapshotNode[] {
    return mergeAdjacentText(
        Array.from(parent.childNodes).flatMap((child): SnapshotNode[] => {
            if (child.nodeType === Node.TEXT_NODE) {
                const text = clean(child.textContent);
                return text ? [{ kind: 'text', text }] : [];
            }
            return child instanceof Element ? elementNodes(child) : [];
        }),
    );
}

type ElementNode = Extract<SnapshotNode, { kind: 'element' }>;

const note = (text: string): SnapshotNode => ({ kind: 'text', text });

/** Keeps the first few of a long run of same-role siblings and counts the rest. */
const collapseRepeats = (nodes: SnapshotNode[]): SnapshotNode[] => {
    const countByRole = nodes.reduce<Map<string, number>>(
        (counts, node) =>
            node.kind === 'element' && REPEATING_ROLES.has(node.role)
                ? counts.set(node.role, (counts.get(node.role) ?? 0) + 1)
                : counts,
        new Map(),
    );
    const seen = new Map<string, number>();
    return nodes.flatMap((node): SnapshotNode[] => {
        if (node.kind === 'text') return [node];
        const total = countByRole.get(node.role) ?? 0;
        const collapsed = { ...node, children: collapseRepeats(node.children) };
        if (total <= REPEAT_THRESHOLD) return [collapsed];
        const index = seen.get(node.role) ?? 0;
        seen.set(node.role, index + 1);
        if (index < REPEATS_SHOWN) return [collapsed];
        return index === REPEATS_SHOWN
            ? [note(`(${total - REPEATS_SHOWN} more ${node.role} items)`)]
            : [];
    });
};

type FlatNode = { depth: number; node: SnapshotNode };

const flatten = (nodes: SnapshotNode[], depth: number): FlatNode[] =>
    nodes.flatMap((node) => [
        { depth, node },
        ...(node.kind === 'element' ? flatten(node.children, depth + 1) : []),
    ]);

const renderLine = ({ depth, node }: FlatNode): string => {
    const indent = '  '.repeat(depth);
    if (node.kind === 'text') return `${indent}- ${clip(node.text)}`;
    const parts = [
        node.role,
        ...(node.name ? [JSON.stringify(node.name)] : []),
        ...node.states.map((state) => `[${state}]`),
    ];
    return `${indent}- ${parts.join(' ')}`;
};

const CONTENT_SELECTOR = 'main,[role="main"]';
const DIALOG_SELECTOR = '[role="dialog"],[role="alertdialog"]';

const isIgnored = (el: Element): boolean =>
    el.closest(`[${PAGE_TOOLS_IGNORE_ATTRIBUTE}]`) !== null;

/** The page's own content: its main area and any open dialog, without the app's sidebar and header. */
const contentRoots = (root: Element): Element[] => {
    const mains = Array.from(root.querySelectorAll(CONTENT_SELECTOR)).filter(
        (el) =>
            !isIgnored(el) &&
            el.parentElement?.closest(CONTENT_SELECTOR) == null,
    );
    if (mains.length === 0) return [root];
    const dialogs = Array.from(root.querySelectorAll(DIALOG_SELECTOR)).filter(
        (el) => !isIgnored(el) && !mains.some((main) => main.contains(el)),
    );
    return [...mains, ...dialogs];
};

const contentNodes = (root: Element): SnapshotNode[] =>
    contentRoots(root).flatMap((el) =>
        el === root ? childNodes(el) : elementNodes(el),
    );

const withinLength = (lines: string[], maxLength: number): string[] =>
    lines.reduce<{ kept: string[]; length: number }>(
        (state, line) =>
            state.length + line.length + 1 > maxLength
                ? { ...state, length: maxLength }
                : {
                      kept: [...state.kept, line],
                      length: state.length + line.length + 1,
                  },
        { kept: [], length: 0 },
    ).kept;

/** What the page shows, one item per line: content only, long runs shortened, capped in length. */
export const buildPageOutline = (root: Element): string => {
    const lines = flatten(collapseRepeats(contentNodes(root)), 0).map(
        renderLine,
    );
    const kept = withinLength(lines, MAX_OUTLINE_LENGTH);
    return [
        ...kept,
        ...(kept.length < lines.length
            ? ['(more not shown: the page is long)']
            : []),
    ].join('\n');
};

const countRows = (node: ElementNode): number =>
    flatten(node.children, 0).filter(
        ({ node: child }) => child.kind === 'element' && child.role === 'row',
    ).length;

const isSummaryNode = (node: SnapshotNode): node is ElementNode => {
    if (node.kind !== 'element' || !SUMMARY_ROLES.has(node.role)) return false;
    if (node.role !== 'heading') return true;
    const level = /level=(\d)/.exec(node.states.join(' '))?.[1];
    return level === undefined || Number(level) <= MAX_SUMMARY_HEADING_LEVEL;
};

const renderSummaryLine = (node: ElementNode): string => {
    const name = node.name ? ` ${JSON.stringify(node.name)}` : '';
    if (node.role === 'table' || node.role === 'grid') {
        return `- table${name} (${countRows(node)} rows)`;
    }
    const selected = node.states.includes('selected') ? ' [selected]' : '';
    return `- ${node.role}${name}${selected}`;
};

/** The page at a glance: its headings, tabs, tables and open dialogs. Null when it has none. */
export const buildPageSummary = (
    root: Element,
    maxLength: number,
): string | null => {
    const lines = flatten(contentNodes(root), 0)
        .map(({ node }) => node)
        .filter(isSummaryNode)
        .map(renderSummaryLine);
    return lines.length === 0
        ? null
        : withinLength(lines, maxLength).join('\n');
};
