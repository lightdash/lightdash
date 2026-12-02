import { CAPTURE_IGNORE_ATTRIBUTE } from '../../capture/frameSource';

/** Elements carrying this attribute, and everything inside them, are invisible to the agent. */
export const PAGE_TOOLS_IGNORE_ATTRIBUTE = 'data-agent-page-ignore';

const MAX_LINES = 500;
const MAX_NAME_LENGTH = 160;

export type PageSnapshot = {
    text: string;
    refs: ReadonlyMap<string, Element>;
};

type SnapshotNode =
    | { kind: 'text'; text: string }
    | {
          kind: 'element';
          role: string;
          name: string;
          states: string[];
          target: Element | null;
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

// Named by their own text unless they hold something to act on.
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

/** The name the page outline gives an element. */
export const pageElementName = (el: Element): string =>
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
    target: null,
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
        return [leaf(el, role, { states: statesOf(el), target: el })];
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

type FlatNode = { depth: number; node: SnapshotNode };

const flatten = (nodes: SnapshotNode[], depth: number): FlatNode[] =>
    nodes.flatMap((node) => [
        { depth, node },
        ...(node.kind === 'element' ? flatten(node.children, depth + 1) : []),
    ]);

const renderLine = ({ depth, node }: FlatNode, ref: string | null): string => {
    const indent = '  '.repeat(depth);
    if (node.kind === 'text') return `${indent}- text: ${clip(node.text)}`;
    const parts = [
        node.role,
        ...(node.name ? [JSON.stringify(node.name)] : []),
        ...(ref ? [`[ref=${ref}]`] : []),
        ...node.states.map((state) => `[${state}]`),
    ];
    return `${indent}- ${parts.join(' ')}`;
};

/** A compact outline of what is on screen; every element that can be acted on carries a ref. */
export const buildPageSnapshot = (root: Element): PageSnapshot => {
    const all = flatten(childNodes(root), 0);
    const shown = all.slice(0, MAX_LINES);
    const targets = shown.flatMap(({ node }) =>
        node.kind === 'element' && node.target ? [node.target] : [],
    );
    const refByElement = new Map(
        targets.map((target, index) => [target, `e${index + 1}`]),
    );
    const lines = shown.map((flat) =>
        renderLine(
            flat,
            flat.node.kind === 'element' && flat.node.target
                ? (refByElement.get(flat.node.target) ?? null)
                : null,
        ),
    );
    const omitted = all.length - shown.length;
    return {
        text: [
            ...lines,
            ...(omitted > 0
                ? [`(${omitted} more lines not shown: the page is long)`]
                : []),
        ].join('\n'),
        refs: new Map(
            Array.from(refByElement, ([element, ref]) => [ref, element]),
        ),
    };
};
