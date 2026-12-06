import * as assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ApiSurface } from './release-safety-contract';
import {
    extractScopeNames,
    operationsAcceptingScopes,
    removedScopeNames,
    SCOPES_PATH,
    scopeRemovalFindings,
    withScopeRemovals,
} from './release-safety-scope-diff';

let passed = 0;
const failures: string[] = [];

function test(name: string, run: () => void): void {
    try {
        run();
        passed += 1;
    } catch (error: unknown) {
        failures.push(
            `${name}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
        );
    }
}

const source = (body: string) => `
import { thing } from './thing';
const scopes: Scope[] = [${body}
];
const other = [{ name: 'not:AScope' }];
`;

const clean: ApiSurface = {
    checked: true,
    breaking: false,
    changes: [],
    breakingCount: 0,
    advisories: [],
    advisoryCount: 0,
};

test('reads each element name and ignores nested names', () => {
    const result = extractScopeNames(
        source(`
    {
        name: 'view:Dashboard',
        description: 'View dashboards ] with a bracket',
        getConditions: (context) => [{ name: 'nested', ...context }],
    },
    // { name: 'commented:Out' },
    {
        name: 'manage:Space',
        group: ScopeGroup.SPACE,
    },`),
    );
    assert.deepStrictEqual(result, {
        complete: true,
        names: ['view:Dashboard', 'manage:Space'],
    });
});

test('is incomplete when an element is not an object literal', () => {
    assert.strictEqual(
        extractScopeNames(source(`{ name: 'view:Dashboard' }, ...agentScopes,`))
            .complete,
        false,
    );
    assert.strictEqual(
        extractScopeNames(source(`{ name: SCOPE_NAME }`)).complete,
        false,
    );
    assert.strictEqual(
        extractScopeNames('const nothing = [];').complete,
        false,
    );
});

test('reads the scope names in this checkout', () => {
    const root = join(__dirname, '..');
    const result = extractScopeNames(
        readFileSync(join(root, SCOPES_PATH), 'utf8'),
    );
    assert.strictEqual(result.complete, true);
    assert.ok(result.names.length > 100, `only ${result.names.length} names`);
    assert.ok(result.names.includes('manage:Organization'));
});

test('reads the scope names at a commit from before the agent scopes left', () => {
    const before = '6737a37bd31340c744810315caa997c47f893212';
    const after = '3b9ce2997909b92ee09b79e5fd92a88761929598';
    const show = (ref: string) => {
        try {
            return execFileSync('git', ['show', `${ref}:${SCOPES_PATH}`], {
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'ignore'],
            });
        } catch {
            return null;
        }
    };
    const baseSource = show(before);
    const newSource = show(after);
    if (baseSource === null || newSource === null) return;
    const removed = removedScopeNames(
        extractScopeNames(baseSource).names,
        extractScopeNames(newSource).names,
    );
    assert.strictEqual(removed.length, 11);
    assert.ok(removed.every((name) => name.startsWith('view:Agent')));
});

test('lists removed names only, sorted and unique', () => {
    assert.deepStrictEqual(
        removedScopeNames(['b', 'a', 'c', 'a'], ['c', 'd']),
        ['a', 'b'],
    );
});

test('finds the operations whose request body has scopes', () => {
    const spec = {
        paths: {
            '/roles': {
                post: {
                    requestBody: {
                        content: {
                            'application/json': {
                                schema: {
                                    $ref: '#/components/schemas/CreateRole',
                                },
                            },
                        },
                    },
                },
                get: {},
            },
            '/roles/{id}/assign': {
                patch: {
                    requestBody: {
                        content: {
                            'application/json': {
                                schema: { $ref: '#/components/schemas/Assign' },
                            },
                        },
                    },
                },
            },
        },
        components: {
            schemas: {
                CreateRole: { properties: { name: {}, scopes: {} } },
                Assign: { properties: { roleId: {} } },
            },
        },
    };
    assert.deepStrictEqual(operationsAcceptingScopes(spec), ['POST /roles']);
    assert.deepStrictEqual(operationsAcceptingScopes(null), []);
});

test('renders one finding per operation in the REST finding format', () => {
    assert.deepStrictEqual(scopeRemovalFindings([], ['POST /roles']), []);
    const findings = scopeRemovalFindings(
        ['view:A', 'view:B'],
        ['POST /roles'],
    );
    assert.strictEqual(findings.length, 1);
    assert.ok(findings[0].startsWith('POST /roles — '));
    assert.ok(findings[0].endsWith('view:A, view:B'));
    assert.ok(
        scopeRemovalFindings(['view:A'], [])[0].startsWith(
            'custom role scopes — ',
        ),
    );
});

test('adds findings to a checked REST surface and marks it breaking', () => {
    const result = withScopeRemovals(
        {
            ...clean,
            breaking: true,
            changes: ['GET /x — removed'],
            breakingCount: 1,
        },
        { checked: true, findings: ['POST /roles — scopes'] },
    );
    assert.strictEqual(result.breaking, true);
    assert.strictEqual(result.breakingCount, 2);
    assert.deepStrictEqual(result.changes, [
        'POST /roles — scopes',
        'GET /x — removed',
    ]);
});

test('leaves an unchecked REST surface alone', () => {
    const unchecked = { ...clean, checked: false };
    assert.strictEqual(
        withScopeRemovals(unchecked, { checked: true, findings: ['x'] }),
        unchecked,
    );
});

test('turns a clean surface unknown when the scope names cannot be read', () => {
    assert.strictEqual(
        withScopeRemovals(clean, { checked: false, findings: [] }).breaking,
        'unknown',
    );
    const breaking = { ...clean, breaking: true as const };
    assert.strictEqual(
        withScopeRemovals(breaking, { checked: false, findings: [] }).breaking,
        true,
    );
});

if (failures.length > 0) {
    console.error(`${failures.length} failed, ${passed} passed`);
    for (const failure of failures) console.error(failure);
    process.exit(1);
}

console.log(`${passed} tests passed`);
