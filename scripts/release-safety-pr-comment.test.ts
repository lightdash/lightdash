import * as assert from 'assert';
import * as fs from 'fs';
import type { AdvisoryDeclaration } from './release-safety-declarations';
import {
    COMMENT_MARKER,
    groupFindings,
    Marker,
    renderPrComment,
} from './release-safety-pr-comment';

let passed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void): void {
    try {
        fn();
        passed += 1;
    } catch (error) {
        failures.push(
            `${name}: ${error instanceof Error ? error.message : String(error)}`,
        );
    }
}

const baseMarker = (overrides: Partial<Marker> = {}): Marker => ({
    schemaVersion: '2',
    version: 'pr-1',
    previousVersion: 'abc1234',
    releaseDate: '2026-08-10T00:00:00.000Z',
    migrations: {
        present: false,
        count: 0,
        coreCount: 0,
        eeCount: 0,
        files: [],
    },
    compatibility: {
        rollingUpdateSafe: true,
        recommendedStrategy: 'RollingUpdate',
    },
    api: {
        rest: {
            checked: true,
            breaking: false,
            changes: [],
            breakingCount: 0,
            advisories: [],
            advisoryCount: 0,
        },
        mcp: {
            checked: true,
            breaking: false,
            changes: [],
            breakingCount: 0,
            advisories: [],
            advisoryCount: 0,
        },
    },
    config: { checked: true, breaking: false, changes: [] },
    upgrade: { minPreviousVersion: null, requiredStops: [] },
    declaredAdvisories: [],
    declaredBreaks: [],
    ...overrides,
});

test('safe v2 marker renders the sticky upgrade summary', () => {
    const body = renderPrComment(baseMarker());
    assert.ok(body.startsWith(COMMENT_MARKER));
    assert.match(body, /Safe to upgrade normally/);
    assert.match(body, /Database changes \| none/);
    assert.match(body, /Declared breaking changes \| none/);
});

test('unknown verdict is rendered as unsafe for a ready PR', () => {
    const body = renderPrComment(
        baseMarker({
            compatibility: {
                rollingUpdateSafe: 'unknown',
                recommendedStrategy: 'Recreate',
            },
        }),
        { draft: false },
    );
    assert.match(body, /Couldn’t confirm it’s safe/);
    assert.match(body, /Double-check the old version/);
    assert.match(body, /How to unblock this pull request/);
    assert.match(body, /required check must pass before merge/);
    assert.match(body, /Never declare a break merely to make CI pass/);
    assert.match(body, /internal analytics instance upgrading/);
});

test('a declaration gate failure renders remediation for an otherwise green marker', () => {
    const body = renderPrComment(baseMarker(), { declarationGateFailed: true });
    assert.match(body, /How to unblock this pull request/);
    assert.match(body, /migration break/);
    assert.match(body, /API or type break/);
});

test('a failed gate never leaves a green headline above a red check', () => {
    for (const opts of [{ declarationGateFailed: true }, { gateFailed: true }]) {
        const body = renderPrComment(baseMarker(), opts);
        assert.doesNotMatch(body, /✅ \*\*Safe to upgrade normally/);
        assert.match(body, /A required check failed/);
        // The verdict itself is unchanged, and the reader is told so.
        assert.match(body, /The upgrade itself looks safe/);
        assert.match(body, /How to unblock this pull request/);
    }
});

test('a false declaration-only verdict explains the declared compatibility break and does not claim a DB change', () => {
    const body = renderPrComment(
        baseMarker({
            compatibility: {
                rollingUpdateSafe: false,
                recommendedStrategy: 'Recreate',
            },
            declaredBreaks: [
                {
                    id: 'old-request-field-names',
                    reason: 'Existing API clients still rely on old request field names.',
                    requiredStop: false,
                },
            ],
        }),
    );
    assert.match(body, /Needs care on upgrade/);
    assert.match(
        body,
        /declared as a breaking change: 1\) Existing API clients still rely on old request field names\./,
    );
    assert.doesNotMatch(body, /changes the database in a way/);
});

test('the declaration breaks row shows every reason and marks required stops', () => {
    const body = renderPrComment(
        baseMarker({
            compatibility: {
                rollingUpdateSafe: false,
                recommendedStrategy: 'Recreate',
            },
            declaredBreaks: [
                {
                    id: 'first-break',
                    reason: 'first reason',
                    requiredStop: false,
                },
                {
                    id: 'second-break',
                    reason: 'second reason',
                    requiredStop: true,
                },
            ],
        }),
    );
    const declaredRow = body
        .split('\n')
        .find((line) => line.startsWith('| Declared breaking changes |'));
    assert.ok(declaredRow);
    assert.match(declaredRow, /2 declared breaking changes/);
    assert.match(declaredRow, /first reason/);
    assert.match(declaredRow, /second reason/);
    assert.match(declaredRow, /\(required stop\)/);
});

test('declaration reasons are escaped for markdown table rendering', () => {
    const body = renderPrComment(
        baseMarker({
            compatibility: {
                rollingUpdateSafe: false,
                recommendedStrategy: 'Recreate',
            },
            declaredBreaks: [
                {
                    id: 'markdown-break',
                    reason: 'line with pipe | and newline\nin declaration',
                    requiredStop: false,
                },
            ],
        }),
    );
    const declaredRow = body
        .split('\n')
        .find((line) => line.startsWith('| Declared breaking changes |'));
    assert.ok(declaredRow);
    assert.match(declaredRow, /line with pipe \\| and newline<br\/>in declaration/);
});

test('a green marker with no failed gate keeps its safe headline', () => {
    const body = renderPrComment(baseMarker());
    assert.match(body, /✅ \*\*Safe to upgrade normally/);
    assert.doesNotMatch(body, /A required check failed/);
    assert.doesNotMatch(body, /How to unblock this pull request/);
});

test('migration and enterprise counts use the v2 split', () => {
    const body = renderPrComment(
        baseMarker({
            migrations: {
                present: true,
                count: 2,
                coreCount: 1,
                eeCount: 1,
                files: [],
            },
            compatibility: {
                rollingUpdateSafe: 'unknown',
                recommendedStrategy: 'Recreate',
            },
        }),
    );
    assert.match(body, /2 migrations \(incl\. enterprise\)/);
});

test('current release in requiredStops is rendered as a required stop', () => {
    const body = renderPrComment(
        baseMarker({
            upgrade: {
                minPreviousVersion: '1.100.0',
                requiredStops: ['pr-1'],
            },
        }),
    );
    assert.match(body, /Customers can’t skip this version/);
    assert.match(body, /Upgrade notes \| can’t be skipped/);
});

test('REST and MCP breaking details remain visible', () => {
    const body = renderPrComment(
        baseMarker({
            compatibility: {
                rollingUpdateSafe: false,
                recommendedStrategy: 'Recreate',
            },
            api: {
                rest: {
                    checked: true,
                    breaking: true,
                    changes: ['GET /legacy removed'],
                    breakingCount: 1,
                    advisories: [],
                    advisoryCount: 0,
                },
                mcp: {
                    checked: true,
                    breaking: true,
                    changes: ['tool removed'],
                    breakingCount: 1,
                    advisories: [],
                    advisoryCount: 0,
                },
            },
        }),
    );
    assert.match(body, /breaking change to the REST API/);
    assert.match(body, /breaking change to the MCP tools/);
});

test('failed REST generation replaces a false-safe headline', () => {
    const marker = baseMarker();
    marker.api.rest = {
        checked: false,
        breaking: 'unknown',
        changes: [],
        breakingCount: 0,
        advisories: [],
        advisoryCount: 0,
    };
    const body = renderPrComment(marker, { restStatus: 'failed' });
    assert.doesNotMatch(body, /✅ \*\*Safe to upgrade normally/);
    assert.match(body, /REST API check didn’t run/);
});

const unknownMarker = (overrides: Partial<Marker> = {}): Marker =>
    baseMarker({
        compatibility: {
            rollingUpdateSafe: 'unknown',
            recommendedStrategy: 'Recreate',
        },
        ...overrides,
    });

test('an unknown verdict with no migrations never claims a database change', () => {
    const marker = unknownMarker();
    marker.api.rest = {
        checked: false,
        breaking: 'unknown',
        changes: [],
        breakingCount: 0,
        advisories: [],
        advisoryCount: 0,
    };
    const body = renderPrComment(marker, { draft: true, restStatus: 'failed' });
    assert.doesNotMatch(body, /This changes the database/);
    assert.match(body, /No database changes here/);
    assert.match(body, /didn’t complete/);
    assert.match(body, /Database changes \| none/);
    // The REST check didn't run, so the comment must not claim the API is clean
    // either — only that the database is.
    assert.doesNotMatch(body, /changes the database or the API/);
    // The code-aware review only runs on a migration or an API break, so marking
    // this PR ready for review would not clear it.
    assert.doesNotMatch(body, /Mark the PR ready for review/);
});

test('an unknown verdict with an indeterminate migration state says so', () => {
    const marker = unknownMarker();
    marker.migrations.present = 'unknown';
    const body = renderPrComment(marker, { draft: true });
    assert.doesNotMatch(body, /This changes the database/);
    assert.match(body, /We couldn’t tell what this release changes/);
});

test('an unknown verdict with migrations still names the database', () => {
    const body = renderPrComment(
        unknownMarker({
            migrations: {
                present: true,
                count: 1,
                coreCount: 1,
                eeCount: 0,
                files: [],
            },
        }),
        { draft: true },
    );
    assert.match(body, /This changes the database/);
    assert.match(body, /Mark the PR ready for review/);
});

test('an unknown verdict driven by an API break still names the API', () => {
    const marker = unknownMarker();
    marker.api.rest = {
        checked: true,
        breaking: true,
        changes: ['GET /legacy removed'],
        breakingCount: 1,
        advisories: [],
        advisoryCount: 0,
    };
    const body = renderPrComment(marker, { draft: false });
    assert.match(body, /This changes the API/);
    assert.doesNotMatch(body, /This changes the database/);
});

test('raw v2 JSON is embedded for machines', () => {
    const body = renderPrComment(baseMarker());
    assert.match(body, /Technical details \(raw JSON\)/);
    assert.match(body, /"schemaVersion": "2"/);
    assert.doesNotMatch(body, /"capabilities"/);
    assert.doesNotMatch(body, /How to unblock this pull request/);
});

const HEAD = '4146779f7a801f252b99ddfa68a5e8217d08fefb';
const BASE = 'd92d59798a4f0207927eea6c1ac31eafb6b1090e';
const RUN_ID = '182736455';

test('a passing verdict stamps the revision it describes', () => {
    const body = renderPrComment(baseMarker(), {
        headSha: HEAD,
        baseSha: BASE,
        runId: RUN_ID,
    });
    assert.match(
        body,
        new RegExp(
            `<!-- release-safety-describes head:${HEAD} base:${BASE} gate:pass run:${RUN_ID} -->`,
        ),
    );
});

test('a failed gate stamps gate:fail so it can never be short-circuited', () => {
    const body = renderPrComment(baseMarker(), {
        headSha: HEAD,
        baseSha: BASE,
        runId: RUN_ID,
        gateFailed: true,
    });
    assert.match(body, /release-safety-describes .* gate:fail run:[1-9][0-9]* -->/);
    assert.doesNotMatch(body, /gate:pass/);
});

test('the stamp is omitted when the revision is unknown', () => {
    assert.doesNotMatch(renderPrComment(baseMarker()), /release-safety-describes/);
    assert.doesNotMatch(
        renderPrComment(baseMarker(), { headSha: HEAD }),
        /release-safety-describes/,
    );
    assert.doesNotMatch(
        renderPrComment(baseMarker(), { headSha: HEAD, baseSha: BASE }),
        /release-safety-describes/,
    );
});

test('the stamp matches the regex the workflow reads it with', () => {
    const workflow = fs.readFileSync('.github/workflows/release-safety-pr.yml', 'utf-8');
    const declared = workflow.match(
        /\/<!-- release-safety-describes head:\(\[0-9a-f\]\{7,40\}\) base:\(\[0-9a-f\]\{7,40\}\) gate:\(pass\|fail\) run:\(\[1-9\]\[0-9\]\*\) -->\//,
    );
    assert.ok(declared, 'the workflow reader regex is not in the expected form');

    const reader =
        /<!-- release-safety-describes head:([0-9a-f]{7,40}) base:([0-9a-f]{7,40}) gate:(pass|fail) run:([1-9][0-9]*) -->/;
    const emitted = renderPrComment(baseMarker(), {
        headSha: HEAD,
        baseSha: BASE,
        runId: RUN_ID,
    }).match(reader);
    assert.ok(emitted, 'the rendered stamp does not match the reader regex');
    assert.strictEqual(emitted[1], HEAD);
    assert.strictEqual(emitted[2], BASE);
    assert.strictEqual(emitted[3], 'pass');
    assert.strictEqual(emitted[4], RUN_ID);
});

const accepted: AdvisoryDeclaration = {
    id: 'internal-operation',
    reason: 'The flag is off by default on Cloud and self-hosted.',
    requiredStop: false,
    impact: {
        kind: 'no-external-callers',
        featureFlag: 'agent-identity',
        covers: { rest: ['DELETE /api/v1/legacy'], mcp: ['legacy'] },
    },
};
const acceptedClaim =
    'No external callers is a claim the PR author and reviewer accepted; release-safety did not verify it.';
test('advisory comment renders the accepted claim and suppresses covered external-caller warnings', () => {
    const marker = baseMarker({
        declaredAdvisories: [accepted],
        api: {
            rest: {
                checked: true,
                breaking: true,
                changes: ['DELETE /api/v1/legacy — endpoint removed'],
                breakingCount: 1,
                advisories: [],
                advisoryCount: 0,
            },
            mcp: {
                checked: true,
                breaking: true,
                changes: ['MCP tool `legacy` removed'],
                breakingCount: 1,
                advisories: [],
                advisoryCount: 0,
            },
        },
    });
    const body = renderPrComment(marker).split('<details>')[0];
    assert.ok(body.includes(acceptedClaim));
    assert.match(body, /No external callers \(accepted claim\)/);
    assert.match(body, /internal-operation/);
    assert.match(body, /agent-identity/);
    assert.match(body, /REST `DELETE \/api\/v1\/legacy`/);
    assert.match(body, /MCP `legacy`/);
    assert.match(body, /Declared breaking changes \| none/);
    assert.doesNotMatch(
        body,
        /anyone running their own scripts|AI agents or clients using them/,
    );
    marker.api.rest.changes.push('GET /other — endpoint removed');
    marker.api.rest.breakingCount = 2;
    assert.match(renderPrComment(marker), /anyone running their own scripts/);
    const { declaredAdvisories: ignoredAdvisories, ...oldMarker } = marker;
    assert.match(
        renderPrComment(oldMarker as Marker),
        /anyone running their own scripts/,
    );
});

const SCOPE_TEXT =
    'custom role scopes removed, so roles and role files that name them are refused: view:AgentQuery, view:AgentRawSql';
const scopeRest = (extra: string[] = []) => ({
    checked: true,
    breaking: true as const,
    changes: [
        `PATCH /roles/{id} — ${SCOPE_TEXT}`,
        `POST /roles — ${SCOPE_TEXT}`,
        `POST /roles/code — ${SCOPE_TEXT}`,
        `POST /roles/{id}/duplicate — ${SCOPE_TEXT}`,
        `POST /code/roles — ${SCOPE_TEXT}`,
        ...extra,
    ],
    breakingCount: 5 + extra.length,
    advisories: [],
    advisoryCount: 0,
});
const withMigration = {
    present: true as const,
    count: 1,
    coreCount: 1,
    eeCount: 0,
    files: [],
};

test('groupFindings folds one finding on many operations into one line', () => {
    assert.deepStrictEqual(
        groupFindings('REST', [
            'GET /a — field removed',
            'GET /b — field removed',
            'GET /c — field removed',
            'GET /d — field removed',
            'DELETE /e — endpoint removed',
            '… and 3 more breaking change(s)',
        ]),
        [
            'REST: field removed (`GET /a`, `GET /b`, `GET /c` and 1 more)',
            'REST: endpoint removed (`DELETE /e`)',
            'REST: … and 3 more breaking change(s)',
        ],
    );
});

test('an undeclared scope removal names the scopes and gives scope advice', () => {
    const body = renderPrComment(
        unknownMarker({ migrations: withMigration, api: { ...baseMarker().api, rest: scopeRest() } }),
        { gateFailed: true, declarationGateFailed: true },
    );
    assert.match(body, /Existing custom roles stop working/);
    assert.match(body, /`view:AgentQuery`, `view:AgentRawSql`/);
    assert.match(body, /This changes the database and the API/);
    assert.match(body, /\*\*Breaking changes found\*\*/);
    assert.match(body, /\(`PATCH \/roles\/\{id\}`, `POST \/roles`, `POST \/roles\/code` and 2 more\)/);
    assert.match(body, /\*\*Avoid the break:\*\*/);
    assert.match(body, /scope-change guide/);
    assert.doesNotMatch(body, /Double-check the old version keeps working/);
    assert.doesNotMatch(body, /breaking change to the REST API/);
});

test('a scope removal next to another REST break keeps the REST warning', () => {
    const body = renderPrComment(
        unknownMarker({ api: { ...baseMarker().api, rest: scopeRest(['GET /x — endpoint removed']) } }),
    );
    assert.match(body, /Existing custom roles stop working/);
    assert.match(body, /breaking change to the REST API/);
});

test('a declared scope removal does not claim the running app breaks', () => {
    const body = renderPrComment(
        baseMarker({
            migrations: withMigration,
            compatibility: { rollingUpdateSafe: false, recommendedStrategy: 'Recreate' },
            api: { ...baseMarker().api, rest: scopeRest() },
            declaredBreaks: [
                { id: 'scopes-removed', reason: 'The view:Agent* scopes are removed from custom roles.', requiredStop: false },
            ],
        }),
    );
    assert.match(body, /Declared breaking change\.\*\* 1\) The view:Agent\* scopes/);
    assert.doesNotMatch(body, /briefly break customers' running app/);
    assert.doesNotMatch(body, /changes the database in a way/);
    assert.doesNotMatch(body, /\*\*Quickest:\*\*/);
    assert.doesNotMatch(body, /\*\*Avoid the break:\*\*/);
    assert.match(body, /Not named yet: `view:AgentQuery`, `view:AgentRawSql`\./);
});

test('a declaration that names every removed scope is acknowledged', () => {
    const body = renderPrComment(
        baseMarker({
            compatibility: { rollingUpdateSafe: false, recommendedStrategy: 'Recreate' },
            api: { ...baseMarker().api, rest: scopeRest() },
            declaredBreaks: [
                { id: 'scopes-removed', reason: 'Custom roles can no longer name view:AgentQuery or view:AgentRawSql.', requiredStop: false },
            ],
        }),
    );
    assert.match(body, /The declaration names every removed scope/);
    assert.doesNotMatch(body, /Not named yet/);
});

test('a failed gate on a scope removal never says the release is safe', () => {
    const body = renderPrComment(
        baseMarker({ migrations: withMigration, api: { ...baseMarker().api, rest: scopeRest() } }),
        { gateFailed: true, declarationGateFailed: true },
    );
    assert.match(body, /breaks existing custom roles/);
    assert.doesNotMatch(body, /The upgrade itself looks safe/);
});

test('an AI-cleared API break with a migration names the API, not the database', () => {
    const body = renderPrComment(
        baseMarker({
            migrations: withMigration,
            compatibility: { rollingUpdateSafe: false, recommendedStrategy: 'Recreate' },
            api: {
                ...baseMarker().api,
                rest: { ...scopeRest(), changes: ['GET /x — endpoint removed'], breakingCount: 1 },
            },
        }),
        { linterBreaking: false },
    );
    assert.match(body, /This changes the API in a way/);
    assert.doesNotMatch(body, /changes the database in a way/);
});

if (failures.length > 0) {
    console.error(`\n❌ ${failures.length} failed, ${passed} passed:\n`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
}
console.log(`✅ ${passed} tests passed`);
