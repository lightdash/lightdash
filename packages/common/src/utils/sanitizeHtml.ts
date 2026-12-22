import sanitize from 'sanitize-html';

/**
 * A list of tags for which style attributes are allowed, but only
 * for attributes commonly useful for text styling (e.g centering text,
 * changing colors, etc).
 */
const tagNamesAllowingTextStyling = [
    'div',
    'nav',
    'img',
    'span', // Also required for comment @mentions to be styled appropriately
    'a',
    'p',
    'b',
    'strong',
    'em',
    'i',
    'td',
    'code',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
];

const colorRegexes = [
    /^[a-zA-Z]+$/, // Color names: red, blue, green, etc.
    /^#[0-9a-fA-F]{3}$/, // Hex colors: #000 Note: we don't allow alpha hex colors (4 digits)
    /^#[0-9a-fA-F]{6}$/, // Hex colors: #000000 Note: we don't allow alpha hex colors (8 digits)
    /^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$/, // RGB colors: rgb(0, 0, 0) Note: we don't allow rgba
];

/**
 * Defines a list of CSS properties and value RegExps, which will be allowed as part of the
 * style attribute in the above tags.
 */
const allowedTextStylingProperties: NonNullable<
    sanitize.IOptions['allowedStyles']
>[string] = {
    'font-size': [/^\d+(?:px|em|rem|%)$/], // 12px, 1em, 20%
    'font-style': [/^(?:normal|italic|oblique)$/, /^oblique \d+deg$/], //  normal, italic, oblique, oblique 10deg
    'font-weight': [/^\d+$/, /^(?:normal|bold|lighter|bolder)$/], //  100, 500, normal, bold, lighter, bolder
    'line-height': [/^\d+(?:px|em|rem|%)$/], // 1.5, 20px, 120%
    'letter-spacing': [/^\d+(?:px|em|rem|%)$/], // 1px, 0.2em, 10%
    'word-spacing': [/^\d+(?:px|em|rem|%)$/], // 1px, 0.2em, 10%
    'text-align': [/^(?:left|right|center|justify)$/], //  left, right, center, justify
    'text-decoration': [/^(?:none|underline|overline|line-through)$/], //  none, underline, overline, line-through
    color: colorRegexes,
    'background-color': colorRegexes,
    background: [...colorRegexes, /^transparent$/, /^none$/],
    'border-radius': [/^(\d+(?:px|em|rem|%))(\s+\d+(?:px|em|rem|%))*$/],
    'border-top-left-radius': [/^\d+(?:px|em|rem|%)$/],
    'border-top-right-radius': [/^\d+(?:px|em|rem|%)$/],
    'border-bottom-left-radius': [/^\d+(?:px|em|rem|%)$/],
    'border-bottom-right-radius': [/^\d+(?:px|em|rem|%)$/],
    height: [/^\d+(?:px|em|rem|%)$/, /^auto$/],
    width: [/^\d+(?:px|em|rem|%)$/, /^auto$/],
    'max-width': [/^\d+(?:px|em|rem|%)$/, /^none$/],
    'max-height': [/^\d+(?:px|em|rem|%)$/, /^none$/],
    'min-width': [/^\d+(?:px|em|rem|%)$/],
    'min-height': [/^\d+(?:px|em|rem|%)$/],
    'object-fit': [/^(?:fill|contain|cover|none|scale-down)$/],
    margin: [/^(\d+(?:px|em|rem|%))(\s+\d+(?:px|em|rem|%))*$/],
    'margin-bottom': [/^\d+(?:px|em|rem|%)$/],
    'margin-top': [/^\d+(?:px|em|rem|%)$/],
    'margin-left': [/^\d+(?:px|em|rem|%)$/],
    'margin-right': [/^\d+(?:px|em|rem|%)$/],
    padding: [/^(\d+(?:px|em|rem|%))(\s+\d+(?:px|em|rem|%))*$/],
    'padding-bottom': [/^\d+(?:px|em|rem|%)$/],
    'padding-top': [/^\d+(?:px|em|rem|%)$/],
    'padding-left': [/^\d+(?:px|em|rem|%)$/],
    'padding-right': [/^\d+(?:px|em|rem|%)$/],
    float: [/^(?:left|right|none)$/],
    clear: [/^(?:left|right|both|none)$/],
};

/**
 * If you want to modify sanitization settings, be sure to merge them
 * with the sane defaults pre-included with sanitize-html.
 */
export const HTML_SANITIZE_DEFAULT_RULES: sanitize.IOptions = {
    ...sanitize.defaults,

    allowedAttributes: {
        ...sanitize.defaults.allowedAttributes,
        // Allow @mentions to be styled differently:
        span: [...(sanitize.defaults.allowedAttributes.span ?? []), 'style'],
    },
};

/**
 * Adjusted html sanitization rules for markdown tiles, mainly to
 * allow iframes to be used.
 */
export const HTML_SANITIZE_MARKDOWN_TILE_RULES: sanitize.IOptions = {
    ...HTML_SANITIZE_DEFAULT_RULES,
    allowedTags: [
        ...(HTML_SANITIZE_DEFAULT_RULES.allowedTags || []),
        'iframe',
        'img',
    ],
    allowedSchemesByTag: { iframe: ['http', 'https'] },
    allowedAttributes: {
        ...HTML_SANITIZE_DEFAULT_RULES.allowedAttributes,
        iframe: ['width', 'height', 'src', 'name'],
        img: ['src', 'width', 'height', 'alt', 'style'],

        ...Object.fromEntries(
            tagNamesAllowingTextStyling.map((tagName) => [
                tagName,
                [
                    /** Include any existing allowed attributes from the sanitize-html defaults: */
                    ...(sanitize.defaults.allowedAttributes[tagName] ?? []),
                    'style',
                ],
            ]),
        ),
    },

    allowedStyles: Object.fromEntries(
        tagNamesAllowingTextStyling.map((tagName) => [
            tagName,
            allowedTextStylingProperties,
        ]),
    ),
};

const MARKDOWN_TILE_IFRAME_SANDBOX =
    'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';
// Without allow-same-origin a frame cannot act as the origin that serves it
const MARKDOWN_TILE_ISOLATED_IFRAME_SANDBOX =
    'allow-scripts allow-forms allow-popups';

// Paths that only ever serve the app itself; anything else on the origin may serve other content
const APP_PAGE_PATH = /^\/(?:projects|embed|minimal|share)\/[A-Za-z0-9._~/-]*$/;

type MarkdownTilePage = {
    pageUrl: string;
    // False when the tile is rendered inside another site, as with the SDK
    isAppPage: boolean;
};

const getMarkdownTileIframeSandbox = (
    src: string | undefined,
    { pageUrl, isAppPage }: MarkdownTilePage,
): string => {
    if (!src) return MARKDOWN_TILE_ISOLATED_IFRAME_SANDBOX;
    try {
        const frameUrl = new URL(src, pageUrl);
        if (!['http:', 'https:'].includes(frameUrl.protocol)) {
            return MARKDOWN_TILE_ISOLATED_IFRAME_SANDBOX;
        }
        if (frameUrl.origin !== new URL(pageUrl).origin) {
            return MARKDOWN_TILE_IFRAME_SANDBOX;
        }
        return isAppPage && APP_PAGE_PATH.test(frameUrl.pathname)
            ? MARKDOWN_TILE_IFRAME_SANDBOX
            : MARKDOWN_TILE_ISOLATED_IFRAME_SANDBOX;
    } catch {
        return MARKDOWN_TILE_ISOLATED_IFRAME_SANDBOX;
    }
};

/**
 * Rules for displaying a markdown tile: embeds keep working, but a frame cannot navigate the page around it.
 * A frame of the page's own origin keeps that origin only when it shows a page of the app.
 */
export const getMarkdownTileRenderRules = (
    page: MarkdownTilePage,
): sanitize.IOptions => ({
    ...HTML_SANITIZE_MARKDOWN_TILE_RULES,
    allowedAttributes: {
        ...HTML_SANITIZE_MARKDOWN_TILE_RULES.allowedAttributes,
        iframe: ['width', 'height', 'src', 'name', 'sandbox'],
    },
    transformTags: {
        ...HTML_SANITIZE_MARKDOWN_TILE_RULES.transformTags,
        iframe: (tagName, attribs) => ({
            tagName,
            attribs: {
                ...attribs,
                sandbox: getMarkdownTileIframeSandbox(attribs.src, page),
            },
        }),
    },
});

/**
 * Rules for displaying a markdown tile in an image or PDF export: frames are left out.
 */
export const HTML_SANITIZE_MARKDOWN_TILE_EXPORT_RULES: sanitize.IOptions = {
    ...HTML_SANITIZE_MARKDOWN_TILE_RULES,
    allowedTags: (HTML_SANITIZE_MARKDOWN_TILE_RULES.allowedTags || []).filter(
        (tagName) => tagName !== 'iframe',
    ),
    // The library's own list, plus iframe so its fallback text goes too
    nonTextTags: ['style', 'script', 'textarea', 'option', 'iframe'],
};

export const sanitizeHtml = (
    input: string,
    ruleSet: sanitize.IOptions = HTML_SANITIZE_DEFAULT_RULES,
): string => sanitize(input, ruleSet);

/**
 * Markdown tile content as it is stored and served: every writer and reader goes through this.
 */
export const sanitizeMarkdownTileContent = (content: string): string =>
    sanitizeHtml(content, HTML_SANITIZE_MARKDOWN_TILE_RULES);

const SCRIPT_CAPABLE_TAGS = new Set([
    'script',
    'style',
    'object',
    'embed',
    'applet',
    'form',
    'svg',
    'math',
    'base',
    'meta',
    'link',
    'frame',
    'frameset',
]);

const SCRIPT_URL = /^(?:javascript|vbscript|data):/i;
// Browsers ignore these characters when reading a URL scheme
const URL_IGNORED_CHARACTERS = /[\u0000-\u0020]/g;
const URL_ATTRIBUTES = new Set(
    sanitize.defaults.allowedSchemesAppliedToAttributes,
);

/**
 * Names the script-capable markup in markdown tile content, so a save that carried any can be reported.
 */
export const findUnsafeMarkdownTileMarkup = (content: string): string[] => {
    const found = new Set<string>();
    // onOpenTag sees every tag before the rules drop it; the published types lack it
    const rules: sanitize.IOptions & {
        onOpenTag: (
            tagName: string,
            attributes: Record<string, string>,
        ) => void;
    } = {
        ...HTML_SANITIZE_MARKDOWN_TILE_RULES,
        onOpenTag: (tagName, attributes) => {
            if (SCRIPT_CAPABLE_TAGS.has(tagName)) {
                found.add(`<${tagName}>`);
            }
            Object.entries(attributes).forEach(([attribute, value]) => {
                if (attribute.startsWith('on') || attribute === 'srcdoc') {
                    found.add(`${attribute} attribute`);
                } else if (
                    URL_ATTRIBUTES.has(attribute) &&
                    SCRIPT_URL.test(value.replace(URL_IGNORED_CHARACTERS, ''))
                ) {
                    found.add(`${attribute} URL`);
                }
            });
        },
    };
    sanitize(content, rules);
    return [...found];
};

const MARKDOWN_TILE_URL_SCHEMES = sanitize.defaults.allowedSchemes;
const MARKDOWN_TILE_IMAGE_DATA_URL =
    /^data:image\/(?:png|jpeg|gif|webp|avif|svg\+xml)[;,]/i;

/**
 * Scheme check for URLs written in markdown syntax, which the HTML rules never see.
 * A markdown renderer applies it to every link and image it produces.
 */
export const getSafeMarkdownUrl = (
    url: string,
    usage: 'link' | 'image',
): string => {
    const colon = url.indexOf(':');
    const delimiter = url.search(/[/?#]/);
    const hasScheme = colon !== -1 && (delimiter === -1 || colon < delimiter);
    if (!hasScheme) return url;
    if (MARKDOWN_TILE_URL_SCHEMES.includes(url.slice(0, colon).toLowerCase())) {
        return url;
    }
    if (usage === 'image' && MARKDOWN_TILE_IMAGE_DATA_URL.test(url)) {
        return url;
    }
    return '';
};

const MARKDOWN_SYNTAX_SCRIPT_URL =
    /\][(:]\s*(?:(?:javascript|vbscript)\\?:|data\\?:(?!image\/(?:png|jpeg|gif|webp|avif|svg\+xml)[;,])\S)/i;

/**
 * Whether cleaned markdown tile content looks to hold a script URL written in markdown syntax.
 * The HTML rules keep these and renderers drop them, so this is a signal for a save, not a check.
 */
export const hasMarkdownSyntaxScriptUrl = (cleanedContent: string): boolean =>
    MARKDOWN_SYNTAX_SCRIPT_URL.test(cleanedContent);
