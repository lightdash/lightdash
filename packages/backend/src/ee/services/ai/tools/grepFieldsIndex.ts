import {
    convertFieldRefToFieldId,
    flattenAiHints,
    getDefaultTimeDimension,
    getEffectiveFieldAiHints,
    getFieldIdForDateDimension,
    getItemId,
    isJoinModelRequiredFilter,
    type CompiledMetric,
    type CompiledTable,
    type Explore,
} from '@lightdash/common';
import { truncate } from '../utils/truncation';

type DefaultTimeDimensionFieldIds = {
    defaultTimeDimension: string;
    defaultTimeDimensionGranularity: string;
};

export const getDefaultTimeDimensionFieldIds = (
    metric: CompiledMetric,
    table: CompiledTable | undefined,
): DefaultTimeDimensionFieldIds | null => {
    const defaultTimeDimension = getDefaultTimeDimension(metric, table);
    if (!defaultTimeDimension) return null;
    return {
        defaultTimeDimension: getItemId({
            table: metric.table,
            name: defaultTimeDimension.field,
        }),
        defaultTimeDimensionGranularity: getItemId({
            table: metric.table,
            name: getFieldIdForDateDimension(
                defaultTimeDimension.field,
                defaultTimeDimension.interval,
            ),
        }),
    };
};

export type RequiredFiltersSummary = {
    line: string;
    hasRequired: boolean;
    hasSuggested: boolean;
};

/**
 * One-line list of an explore's table filters, or null if none. What the filter
 * kinds mean is shared by every explore: see describeTableFilterKinds.
 */
export const summarizeRequiredFilters = (
    explore: Explore,
): RequiredFiltersSummary | null => {
    const filters = explore.tables[explore.baseTable]?.requiredFilters ?? [];
    if (filters.length === 0) return null;
    const parts = filters.map((filter) => {
        const tableName = isJoinModelRequiredFilter(filter)
            ? filter.target.tableName
            : explore.baseTable;
        const fieldId = convertFieldRefToFieldId(
            filter.target.fieldRef,
            tableName,
        );
        const values =
            filter.values && filter.values.length > 0
                ? ` ${JSON.stringify(filter.values)}`
                : '';
        const kind = filter.required === false ? 'suggested' : 'required';
        return `${kind} ${fieldId} ${filter.operator}${values}`;
    });
    return {
        line: `table filters: ${parts.join('; ')}`,
        hasRequired: filters.some((filter) => filter.required !== false),
        hasSuggested: filters.some((filter) => filter.required === false),
    };
};

export const describeTableFilterKinds = (
    summaries: RequiredFiltersSummary[],
): string | null => {
    const sentences = [
        summaries.some((summary) => summary.hasRequired)
            ? 'Required filters apply to every query on their explore, but their values are replaceable defaults, not fixed data limits: when the requested scope differs, filter the same field or a derived time dimension of it with that scope (e.g. ten months instead of a required 4 weeks).'
            : null,
        summaries.some((summary) => summary.hasSuggested)
            ? 'Suggested filters are soft defaults: apply them unless the user asks for a different scope.'
            : null,
    ].filter((sentence): sentence is string => sentence !== null);
    return sentences.length > 0 ? sentences.join(' ') : null;
};

// One explore's filters with their explanation, for callers that show one explore.
export const formatRequiredFilters = (explore: Explore): string | null => {
    const summary = summarizeRequiredFilters(explore);
    return summary
        ? [summary.line, describeTableFilterKinds([summary])].join('. ')
        : null;
};

/** One greppable "file": a field flattened with its searchable annotations. */
export type FieldEntry = {
    exploreName: string;
    exploreLabel: string;
    path: string;
    kind: 'dimension' | 'metric';
    type: string;
    label: string;
    description: string;
    aiHint: string;
    defaultTimeDimension: string | null;
    defaultTimeDimensionGranularity: string | null;
    // Parameters referenced in the field's compiled SQL — the field returns
    // different results depending on the values those parameters resolve to.
    requiredParameters: string[];
    // Locality slices of the haystack, so callers can rank a match in the
    // field's own name/label above one buried in a description or hint.
    nameHaystack: string;
    descHaystack: string;
    hintHaystack: string;
    // Field-only annotations. Deliberately excludes explore-level label/hint/
    // tags: those live in the explore index (buildExploreIndex) — folding them
    // in here made every field of an explore match any pattern that matched
    // the explore hint, flooding results with false positives.
    haystack: string;
    // How many verified charts use this field (0 = not in any verified chart).
    // Governs verified-first ranking; 0 when no usage map is supplied.
    verifiedUsage: number;
};

/** Joined copies with the same field definition should share one judgment. */
export const getFieldDefinitionKey = (field: FieldEntry): string =>
    JSON.stringify([
        `${field.path.split('/')[1]}:${field.kind}`,
        field.type,
        field.label,
        field.description,
        field.aiHint,
        field.defaultTimeDimension,
    ]);

/** One greppable explore: name/label/hint/tags, matched at the explore level. */
export type ExploreEntry = {
    exploreName: string;
    exploreLabel: string;
    haystack: string;
};

// NFKC folds full-width/half-width forms and composed/decomposed accents, so
// text that reads the same matches however it was typed or stored.
export const toSearchable = (text: string): string =>
    text.normalize('NFKC').toLowerCase();

export const buildExploreIndex = (explores: Explore[]): ExploreEntry[] =>
    explores.map((explore) => ({
        exploreName: explore.name,
        exploreLabel: explore.label,
        haystack: toSearchable(
            [
                explore.name,
                explore.label,
                flattenAiHints(explore.aiHint),
                ...(explore.tags ?? []),
            ]
                .filter(Boolean)
                .join('\n'),
        ),
    }));

const exploreIndexCache = new WeakMap<Explore[], ExploreEntry[]>();

export const getCachedExploreIndex = (explores: Explore[]): ExploreEntry[] => {
    const cached = exploreIndexCache.get(explores);
    if (cached) return cached;
    const index = buildExploreIndex(explores);
    exploreIndexCache.set(explores, index);
    return index;
};

/**
 * @param verifiedUsage Project-wide verified-chart usage keyed
 * `table_field::fieldType` (from getVerifiedFieldUsage). Optional — when
 * omitted every entry's verifiedUsage is 0 and ranking is keyword-only.
 */
export const buildFieldIndex = (
    explores: Explore[],
    verifiedUsage?: Map<string, number>,
): FieldEntry[] => {
    const entries: FieldEntry[] = [];
    for (const explore of explores) {
        for (const table of Object.values(explore.tables ?? {})) {
            const fields = [
                ...Object.values(table.dimensions ?? {}).map(
                    (f) => ['dimension', f] as const,
                ),
                ...Object.values(table.metrics ?? {}).map(
                    (f) => ['metric', f] as const,
                ),
            ];
            for (const [kind, field] of fields) {
                if (!field.hidden) {
                    const fieldId = `${field.table}_${field.name}`;
                    const description = field.description ?? '';
                    const aiHint = flattenAiHints(
                        getEffectiveFieldAiHints(field, table),
                    );
                    const nameHaystack = toSearchable(
                        [fieldId, field.label].filter(Boolean).join('\n'),
                    );
                    const descHaystack = toSearchable(description);
                    const hintHaystack = toSearchable(
                        [aiHint, ...(field.tags ?? [])]
                            .filter(Boolean)
                            .join('\n'),
                    );
                    const defaultTimeDimensionFieldIds =
                        kind === 'metric'
                            ? getDefaultTimeDimensionFieldIds(field, table)
                            : null;
                    entries.push({
                        exploreName: explore.name,
                        exploreLabel: explore.label,
                        path: `${explore.name}/${fieldId}`,
                        kind,
                        type: String(field.type),
                        label: field.label,
                        description,
                        aiHint,
                        defaultTimeDimension:
                            defaultTimeDimensionFieldIds?.defaultTimeDimension ??
                            null,
                        defaultTimeDimensionGranularity:
                            defaultTimeDimensionFieldIds?.defaultTimeDimensionGranularity ??
                            null,
                        requiredParameters: field.parameterReferences ?? [],
                        nameHaystack,
                        descHaystack,
                        hintHaystack,
                        haystack: [nameHaystack, descHaystack, hintHaystack]
                            .filter(Boolean)
                            .join('\n'),
                        verifiedUsage:
                            verifiedUsage?.get(`${fieldId}::${kind}`) ?? 0,
                    });
                }
            }
        }
    }
    return entries;
};

const fieldIndexCache = new WeakMap<
    Explore[],
    WeakMap<Map<string, number>, FieldEntry[]>
>();

/** Reuses the immutable, permission-filtered catalog index within one run. */
export const getCachedFieldIndex = (
    explores: Explore[],
    verifiedUsage: Map<string, number>,
): FieldEntry[] => {
    let byUsage = fieldIndexCache.get(explores);
    if (!byUsage) {
        byUsage = new WeakMap();
        fieldIndexCache.set(explores, byUsage);
    }
    const cached = byUsage.get(verifiedUsage);
    if (cached) return cached;
    const index = buildFieldIndex(explores, verifiedUsage);
    byUsage.set(verifiedUsage, index);
    return index;
};

/**
 * Compile a pattern to a matcher WITHOUT a regex engine, so a model-supplied
 * (and therefore prompt-injectable) pattern can never trigger catastrophic
 * backtracking / ReDoS — running `new RegExp("(a+)+$").test(...)` over a single
 * 40-char string blocks Node's event loop for ~60s, which would freeze the
 * whole pod.
 *
 * Semantics that cover how the agent actually patterns:
 *  - `|` separates OR-alternatives ("revenue|sales").
 *  - within an alternative, whitespace / `.*` / `.+` / `.` separate AND-terms
 *    ("order.*status" → both "order" and "status" present, any order).
 *  - terms are matched as case-insensitive substrings, except very short terms
 *    (≤3 chars) which must match a whole token — a substring "led" would
 *    otherwise match inside "canceled"/"scheduled" and flood the results.
 *  - terms keep letters, marks and digits of any script; haystacks must come
 *    from toSearchable so both sides are normalized the same way.
 */

const SHORT_TERM_MAX_LENGTH = 3;

// Token separators are anything outside [a-z0-9] — underscore included, since
// field ids are underscore-joined ("events_sales_led_flag" tokenizes to led).
const isTokenChar = (char: string): boolean =>
    (char >= 'a' && char <= 'z') || (char >= '0' && char <= '9');

const hasWholeToken = (haystack: string, term: string): boolean => {
    let from = 0;
    for (;;) {
        const at = haystack.indexOf(term, from);
        if (at === -1) return false;
        const before = at > 0 ? haystack[at - 1] : '';
        const after = haystack[at + term.length] ?? '';
        if (
            (before === '' || !isTokenChar(before)) &&
            (after === '' || !isTokenChar(after))
        ) {
            return true;
        }
        from = at + 1;
    }
};

// Written without spaces between words, so a short term is already a whole
// word there and a token-boundary check would reject real matches.
const UNSPACED_SCRIPT =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

const termMatches = (haystack: string, term: string): boolean =>
    term.length <= SHORT_TERM_MAX_LENGTH && !UNSPACED_SCRIPT.test(term)
        ? hasWholeToken(haystack, term)
        : haystack.includes(term);

export const compileMatcher = (
    pattern: string,
): ((haystack: string) => boolean) => {
    const alternatives = toSearchable(pattern)
        .split('|')
        .map((alt) =>
            alt
                .split(/\s+|\.\*|\.\+|[.*+?]/)
                .map((term) => term.replace(/[^\p{L}\p{M}\p{N}_]+/gu, ''))
                .filter(Boolean),
        )
        .filter((terms) => terms.length > 0);
    if (alternatives.length === 0) return () => false;
    return (haystack) =>
        alternatives.some((terms) =>
            terms.every((term) => termMatches(haystack, term)),
        );
};

/**
 * Which slice of a field a pattern matched, most-specific first: name/label >
 * description > hint. `mixed` means the pattern matched only across slices (no
 * single slice holds every term, e.g. "order" in the name and "status" in the
 * description) — so we never claim a specific slice the match didn't fully land
 * in. Single source for both the display label and the match ranking, so the
 * two can never disagree.
 */
export type MatchLocality = 'name' | 'description' | 'hint' | 'mixed';

export const MATCH_LOCALITY_RANK: Record<MatchLocality, number> = {
    name: 3,
    description: 2,
    hint: 1,
    mixed: 0,
};

export const matchLocality = (
    entry: FieldEntry,
    matches: (haystack: string) => boolean,
): MatchLocality => {
    if (matches(entry.nameHaystack)) return 'name';
    if (matches(entry.descHaystack)) return 'description';
    if (matches(entry.hintHaystack)) return 'hint';
    return 'mixed';
};

// Pure grammatical filler — dropped before the pre-grep so "what is our total
// revenue by country" greps for revenue/country, not "what". Deliberately keeps
// measure words (total, count, sum, average, value, top, …): in BI questions
// those are exactly what disambiguate which metric, so they must stay greppable.
const STOPWORDS = new Set(
    (
        'the a an is are was were be our my we us you your what whats how many much ' +
        'show me give list get tell do does did have has of by for in on to and or ' +
        'with per each all over time across this that these ' +
        'those from which can could would should please into between about above ' +
        'group breakdown break down split'
    ).split(' '),
);

/**
 * Deterministic keyword extraction from the user's question — no LLM. Drops
 * stopwords and short tokens, dedupes, and keeps the most distinctive terms so
 * we can pre-grep the catalog before the agent's first turn.
 */
export const extractKeywords = (text: string, limit = 6): string[] => {
    const tokens = text.toLowerCase().match(/[a-z0-9_]+/g) ?? [];
    const seen = new Set<string>();
    const kept: string[] = [];
    for (const token of tokens) {
        if (token.length >= 3 && !STOPWORDS.has(token) && !seen.has(token)) {
            seen.add(token);
            kept.push(token);
        }
    }
    return kept.slice(0, limit);
};

/**
 * Compare two scored entries: more keyword matches first, then verified-first
 * (a field used in verified charts wins the tie — governed fields get a bit
 * more weight without overriding relevance), then metrics, then shorter path.
 */
const compareScored = (
    a: { entry: FieldEntry; score: number },
    b: { entry: FieldEntry; score: number },
): number => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.entry.verifiedUsage !== a.entry.verifiedUsage) {
        return b.entry.verifiedUsage - a.entry.verifiedUsage;
    }
    if (a.entry.kind !== b.entry.kind) {
        return a.entry.kind === 'metric' ? -1 : 1;
    }
    return a.entry.path.length - b.entry.path.length;
};

/**
 * Score every field by how many of the query keywords it matches and return the
 * best candidates. Multi-keyword matches (e.g. a field hitting both "revenue"
 * and "country") rank first; verified fields win ties.
 */
export const selectCandidateFields = (
    index: FieldEntry[],
    keywords: string[],
    limit = 25,
): FieldEntry[] => {
    if (keywords.length === 0) return [];
    const matchers = keywords.map((keyword) => compileMatcher(keyword));
    const scored: { entry: FieldEntry; score: number }[] = [];
    for (const entry of index) {
        let score = 0;
        for (const matches of matchers) {
            if (matches(entry.haystack)) score += 1;
        }
        if (score > 0) scored.push({ entry, score });
    }
    scored.sort(compareScored);

    // Cover distinct definitions before spending shortlist slots on identical
    // joined copies. JEV can only choose a field that reaches its candidates.
    const definitions = new Set<string>();
    const primary: typeof scored = [];
    const joinedCopies: typeof scored = [];
    for (const candidate of scored) {
        const key = getFieldDefinitionKey(candidate.entry);
        if (definitions.has(key)) joinedCopies.push(candidate);
        else {
            definitions.add(key);
            primary.push(candidate);
        }
    }

    return [...primary, ...joinedCopies]
        .slice(0, limit)
        .map(({ entry }) => entry);
};

const fieldLine = (f: FieldEntry): string => {
    const verified = f.verifiedUsage > 0 ? ' ✓verified' : '';
    const desc = f.description
        ? ` — ${truncate(f.description.replace(/\s+/g, ' '), 140)}`
        : '';
    const defaultTimeDimension = f.defaultTimeDimension
        ? ` default_time_dimension: ${f.defaultTimeDimension} default_time_dimension_granularity: ${f.defaultTimeDimensionGranularity}`
        : '';
    const params =
        f.requiredParameters.length > 0
            ? ` requires params: ${f.requiredParameters.join(',')}`
            : '';
    return `  ${f.path}  [${f.kind} ${f.type}]${verified}${params} ${f.label}${defaultTimeDimension}${desc}`;
};

export const renderCandidateBlock = (
    candidates: FieldEntry[],
    exploreRanks?: ReadonlyMap<string, number>,
    ranked = false,
    metadataPreloaded = false,
): string => {
    const byExplore = new Map<string, FieldEntry[]>();
    for (const c of candidates) {
        const list = byExplore.get(c.exploreName) ?? [];
        list.push(c);
        byExplore.set(c.exploreName, list);
    }
    const groups = [...byExplore.entries()];
    if (exploreRanks) {
        groups.sort(
            (a, b) =>
                (exploreRanks.get(a[0]) ?? Infinity) -
                (exploreRanks.get(b[0]) ?? Infinity),
        );
    }
    const blocks = groups.map(([exploreName, fields]) => {
        const lines = fields.map(fieldLine).join('\n');
        return `${exploreName} (${fields[0]?.exploreLabel ?? exploreName})\n${lines}`;
    });
    let guidance =
        'Candidate fields pre-grepped from the catalog for this question (deterministic keyword match: verify these fit before using them, and call grepFields yourself if you need different angles or none of these match):';
    if (metadataPreloaded) {
        guidance =
            'Catalog candidates ranked for field meaning and explore grain. Verify against the preloaded metadata below; use getMetadata for missing details and grepFields for other candidates:';
    } else if (ranked) {
        guidance =
            'Catalog candidates ranked for field meaning and explore grain. Verify definitions, joins and filters with getMetadata before querying; use grepFields for other candidates:';
    }
    return [guidance, '', ...blocks].join('\n');
};

/**
 * When a grep pattern surfaces several metric definitions of the same measure
 * across explores and none is verified, the agent has no governance signal to
 * pick between them and may silently choose the wrong one. Return a one-line
 * note nudging it to prefer a verified / governed metric and to state which one
 * it used. Additive — it does NOT reorder results, so it cannot make an
 * otherwise-correct pick worse. Null when there is nothing ambiguous to flag.
 */
export const buildMetricAmbiguityNote = (hits: FieldEntry[]): string | null => {
    const metricHits = hits.filter((h) => h.kind === 'metric');
    if (metricHits.length < 2) return null;
    if (metricHits.some((h) => h.verifiedUsage > 0)) return null;
    const explores = new Set(metricHits.map((h) => h.exploreName));
    if (explores.size < 2) return null;
    return `${metricHits.length} metrics across ${explores.size} explores match — likely competing definitions of the same measure, and none is ✓verified. Prefer a verified metric if one exists; otherwise pick the most governed explore (e.g. a reporting "rpt_" model) and state in your answer which metric and explore you used.`;
};
