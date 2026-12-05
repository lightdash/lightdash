/**
 * Finds custom role scope names that a change removes.
 *
 * The API types a custom role's `scopes` as a list of strings, so the OpenAPI
 * diff cannot see a scope name disappear. The server still refuses unknown
 * names: creating or updating a role, and uploading roles as code with
 * `lightdash upload`, fail with "Unknown custom role scopes". Removing a name
 * therefore breaks every role file and API caller that still uses it.
 *
 * The accepted names are the `name` of each entry in the `scopes` array in
 * `scopes.ts`. Both sides are read from git, so no build is needed. When the
 * array holds anything other than object literals with a literal name, the
 * result is unchecked and the REST surface becomes "unknown".
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import type { ApiSurface } from './release-safety-contract';
import { REST_FINDING_SEPARATOR, SPEC_PATH } from './rest-api-diff';

export const SCOPES_PATH = 'packages/common/src/authorization/scopes.ts';

const ARRAY_START = /^const scopes: Scope\[\] = \[/m;

export interface ScopeNames {
    complete: boolean;
    names: string[];
}

/**
 * PURE. Reads the `name` of every element in the `scopes` array. Skips
 * strings, template literals and comments while it tracks bracket depth, so a
 * bracket inside a string cannot end the array early.
 */
export function extractScopeNames(source: string): ScopeNames {
    const start = ARRAY_START.exec(source);
    if (!start) return { complete: false, names: [] };
    const names: string[] = [];
    let depth = 0;
    let complete = true;
    let elementHasName = false;
    let i = start.index + start[0].length;
    while (i < source.length) {
        const ch = source[i];
        const next = source[i + 1];
        if (ch === '/' && next === '/') {
            i = source.indexOf('\n', i);
            if (i < 0) break;
            continue;
        }
        if (ch === '/' && next === '*') {
            i = source.indexOf('*/', i) + 2;
            if (i < 2) break;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
            let j = i + 1;
            while (j < source.length && source[j] !== ch) {
                j += source[j] === '\\' ? 2 : 1;
            }
            i = j + 1;
            continue;
        }
        if (depth === 0) {
            if (ch === ']') {
                return { complete, names };
            }
            if (ch === '{') {
                depth = 1;
                elementHasName = false;
            } else if (!/[\s,]/.test(ch)) {
                complete = false;
            }
            i += 1;
            continue;
        }
        if (depth === 1) {
            const name = /^name:\s*'([^'\\]+)'/.exec(source.slice(i, i + 200));
            if (name && /[\s{,]/.test(source[i - 1])) {
                names.push(name[1]);
                elementHasName = true;
                i += name[0].length;
                continue;
            }
            if (ch === '.' && source.startsWith('...', i)) complete = false;
        }
        if (ch === '{' || ch === '[' || ch === '(') depth += 1;
        if (ch === '}' || ch === ']' || ch === ')') {
            depth -= 1;
            if (depth === 0 && !elementHasName) complete = false;
        }
        i += 1;
    }
    return { complete: false, names: [] };
}

/** PURE. Names present at the base and missing from the new side, sorted. */
export function removedScopeNames(base: string[], next: string[]): string[] {
    const kept = new Set(next);
    return [...new Set(base)].filter((name) => !kept.has(name)).sort();
}

type Spec = {
    paths?: Record<string, Record<string, unknown>>;
    components?: { schemas?: Record<string, unknown> };
};

/**
 * PURE. "METHOD /path" for every operation whose JSON request body has a
 * `scopes` property: the operations that validate custom role scope names.
 */
export function operationsAcceptingScopes(spec: Spec | null): string[] {
    if (!spec?.paths) return [];
    const schemas = spec.components?.schemas ?? {};
    const resolve = (schema: unknown): Record<string, unknown> | null => {
        if (!schema || typeof schema !== 'object') return null;
        const ref = (schema as { $ref?: string }).$ref;
        if (ref) {
            const target = schemas[ref.replace('#/components/schemas/', '')];
            return target && typeof target === 'object'
                ? (target as Record<string, unknown>)
                : null;
        }
        return schema as Record<string, unknown>;
    };
    const operations: string[] = [];
    for (const [route, methods] of Object.entries(spec.paths)) {
        for (const [method, operation] of Object.entries(methods ?? {})) {
            const body = (
                operation as {
                    requestBody?: {
                        content?: Record<string, { schema?: unknown }>;
                    };
                }
            )?.requestBody?.content?.['application/json']?.schema;
            const properties = resolve(body)?.properties as
                | Record<string, unknown>
                | undefined;
            if (properties && 'scopes' in properties) {
                operations.push(`${method.toUpperCase()} ${route}`);
            }
        }
    }
    return operations.sort();
}

export const SCOPE_REMOVAL_TEXT =
    'custom role scopes removed, so roles and role files that name them are refused: ';

/** PURE. The scope names in scope-removal findings, sorted and unique. */
export function removedScopesInFindings(findings: readonly string[]): string[] {
    const names = findings.flatMap((finding) => {
        const at = finding.indexOf(SCOPE_REMOVAL_TEXT);
        return at < 0
            ? []
            : finding.slice(at + SCOPE_REMOVAL_TEXT.length).split(', ');
    });
    return [...new Set(names)].sort();
}

/** PURE. One REST finding per operation, or one unattributed finding. */
export function scopeRemovalFindings(
    removed: string[],
    operations: string[],
): string[] {
    if (removed.length === 0) return [];
    const text = `${SCOPE_REMOVAL_TEXT}${removed.join(', ')}`;
    if (operations.length === 0)
        return [`custom role scopes${REST_FINDING_SEPARATOR}${text}`];
    return operations.map(
        (operation) => `${operation}${REST_FINDING_SEPARATOR}${text}`,
    );
}

/**
 * PURE. Adds the scope findings to a checked REST surface. An unreadable
 * scope list makes a clean surface "unknown" instead of claiming no break.
 */
export function withScopeRemovals(
    rest: ApiSurface,
    scopes: { checked: boolean; findings: string[] },
): ApiSurface {
    if (!rest.checked) return rest;
    if (!scopes.checked) {
        return rest.breaking === true ? rest : { ...rest, breaking: 'unknown' };
    }
    if (scopes.findings.length === 0) return rest;
    return {
        ...rest,
        breaking: true,
        changes: [...scopes.findings, ...rest.changes],
        breakingCount: rest.breakingCount + scopes.findings.length,
    };
}

function showAtRef(ref: string, file: string): string | null {
    try {
        return execFileSync('git', ['show', `${ref}:${file}`], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
            maxBuffer: 256 * 1024 * 1024,
        });
    } catch {
        return null;
    }
}

/** IO. Compares the scope names at two refs. */
export function diffScopesBetweenRefs(opts: {
    fromRef: string;
    toRef: string;
    baseSpecPath?: string | null;
    log?: (message: string) => void;
}): { checked: boolean; findings: string[] } {
    const log = opts.log ?? (() => {});
    const baseSource = showAtRef(opts.fromRef, SCOPES_PATH);
    const newSource = showAtRef(opts.toRef, SCOPES_PATH);
    if (baseSource === null || newSource === null) {
        log(`${SCOPES_PATH} is missing at a ref; scope names not checked`);
        return { checked: false, findings: [] };
    }
    const base = extractScopeNames(baseSource);
    const next = extractScopeNames(newSource);
    if (!base.complete || !next.complete) {
        log(
            `cannot read every scope name from ${SCOPES_PATH}; keep each entry an object literal with a literal name`,
        );
        return { checked: false, findings: [] };
    }
    const removed = removedScopeNames(base.names, next.names);
    if (removed.length === 0) {
        log(
            `${base.names.length} -> ${next.names.length} scope names, none removed`,
        );
        return { checked: true, findings: [] };
    }
    let spec: Spec | null = null;
    try {
        const raw = opts.baseSpecPath
            ? fs.readFileSync(opts.baseSpecPath, 'utf8')
            : showAtRef(opts.fromRef, SPEC_PATH);
        spec = raw ? (JSON.parse(raw) as Spec) : null;
    } catch {
        spec = null;
    }
    const operations = operationsAcceptingScopes(spec);
    log(`removed scope names: ${removed.join(', ')}`);
    return {
        checked: true,
        findings: scopeRemovalFindings(removed, operations),
    };
}
