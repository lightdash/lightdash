/**
 * Replays the release-safety preview against a past pull request, using the
 * release-safety tooling in THIS checkout.
 *
 * Use it to check that a detector change catches a break that already shipped.
 * The PR head is checked out detached in a scratch worktree and used as the
 * working directory, so the gate scripts read the PR's tree exactly as CI does.
 * The scripts themselves run from this checkout.
 *
 * The REST and MCP spec pair is the slow part of the CI job. The replay builds
 * each side once and caches it by commit SHA, so later replays of the same PR
 * take seconds.
 *
 * Usage:
 *   pnpm exec tsx scripts/release-safety-replay.ts --pr 33410 \
 *       --expect-gate fail --expect-finding view:AgentQuery
 *   pnpm exec tsx scripts/release-safety-replay.ts --cases scripts/release-safety-replays.json
 *
 * Options:
 *   --pr N                 Resolve base and head from the PR's sticky comment
 *                          stamp, the comparison CI actually made.
 *   --base SHA --head SHA  Give the comparison directly instead.
 *   --rest build|refs|skip build (default) generates and caches the spec pair
 *                          per SHA, like CI. refs diffs the committed specs,
 *                          which are identical on both sides of most PRs;
 *                          use it for commits too old to install today.
 *                          skip leaves REST and MCP unchecked.
 *   --declare JSON         Add {"id": ..., "reason": ..., "requiredStop": ...}
 *                          to the PR head's declarations before the replay,
 *                          to preview the author's fix.
 *   --ai-review            Run the paid AI review. Needs ANTHROPIC_API_KEY.
 *   --work-dir DIR         Scratch space (default: $TMPDIR/release-safety-replay).
 *   --expect-gate pass|fail
 *   --expect-verdict safe|unsafe|unknown
 *   --expect-finding TEXT  Repeatable. TEXT must appear in a finding or in
 *                          the gate output.
 *   --expect-no-finding TEXT  Repeatable. TEXT must appear in neither.
 *   --expect-comment TEXT     Repeatable. The visible PR comment must say TEXT.
 *   --expect-no-comment TEXT  Repeatable. The visible PR comment must not.
 *   --cases FILE           Run every case in FILE (see release-safety-replays.json).
 */
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const TOOLING_ROOT = path.resolve(__dirname, '..');
const TSX = path.join(TOOLING_ROOT, 'node_modules', '.bin', 'tsx');
const STAMP =
    /<!-- release-safety-describes head:([0-9a-f]{40}) base:([0-9a-f]{40}) /;

type RestMode = 'build' | 'refs' | 'skip';
type Verdict = 'safe' | 'unsafe' | 'unknown';

export interface ReplayCase {
    name?: string;
    pr?: number;
    base?: string;
    head?: string;
    rest?: RestMode;
    declare?: Record<string, unknown>;
    expect?: {
        gate?: 'pass' | 'fail';
        verdict?: Verdict;
        findings?: string[];
        absent?: string[];
        comment?: string[];
        commentAbsent?: string[];
    };
}

interface ReplayOptions extends ReplayCase {
    workDir: string;
    aiReview: boolean;
}

export interface ReplayResult {
    name: string;
    gate: 'pass' | 'fail';
    verdict: Verdict;
    findings: string[];
    gateOutput: string;
    commentPath: string;
    markerPath: string;
    failures: string[];
    seconds: number;
}

function log(message: string): void {
    console.error(`[replay] ${message}`);
}

function git(args: string[], cwd = TOOLING_ROOT): string {
    return execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
}

function hasCommit(sha: string): boolean {
    return (
        spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], {
            cwd: TOOLING_ROOT,
        }).status === 0
    );
}

function ensureCommits(shas: string[]): void {
    const missing = shas.filter((sha) => !hasCommit(sha));
    if (missing.length === 0) return;
    log(`fetching ${missing.map((s) => s.slice(0, 10)).join(', ')}`);
    git(['fetch', '--no-tags', '--depth=1', 'origin', ...missing]);
}

export function resolveFromStickyComment(pr: number): {
    base: string;
    head: string;
} {
    const bodies = execFileSync(
        'gh',
        [
            'api',
            '--paginate',
            `repos/lightdash/lightdash/issues/${pr}/comments`,
            '--jq',
            '.[] | select(.body | contains("<!-- release-safety-marker -->")) | .body',
        ],
        { encoding: 'utf8' },
    );
    const stamp = bodies.match(STAMP);
    if (!stamp) {
        throw new Error(
            `PR #${pr} has no release-safety describes-stamp; pass --base and --head`,
        );
    }
    return { head: stamp[1], base: stamp[2] };
}

function addDetachedWorktree(dir: string, sha: string): void {
    if (fs.existsSync(path.join(dir, '.git'))) {
        const current = git(['rev-parse', 'HEAD'], dir);
        if (current === sha) {
            git(['reset', '--hard', '--quiet', sha], dir);
            git(['clean', '-fdq'], dir);
            return;
        }
        git(['worktree', 'remove', '--force', dir]);
    }
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    git(['worktree', 'add', '--detach', '--quiet', dir, sha]);
}

/**
 * Builds the spec pair for one side, the way the CI job does, and caches it by
 * SHA. The build tree is removed afterwards; only the two JSON files are kept.
 */
function specsFor(
    sha: string,
    workDir: string,
): { swagger: string; mcp: string } {
    const cacheDir = path.join(workDir, 'specs', sha);
    const swagger = path.join(cacheDir, 'swagger.json');
    const mcp = path.join(cacheDir, 'mcp-tools.json');
    if (fs.existsSync(swagger) && fs.existsSync(mcp)) {
        log(`spec pair for ${sha.slice(0, 10)}: cached`);
        return { swagger, mcp };
    }
    const tree = path.join(workDir, 'spec-trees', sha);
    log(`spec pair for ${sha.slice(0, 10)}: building (several minutes)`);
    const started = Date.now();
    addDetachedWorktree(tree, sha);
    try {
        const run = (args: string[]) =>
            execFileSync('pnpm', ['-C', tree, ...args], {
                stdio: ['ignore', 'ignore', 'inherit'],
                env: {
                    ...process.env,
                    NODE_OPTIONS: '--max-old-space-size=8192',
                },
            });
        run([
            'install',
            '--frozen-lockfile',
            '--prefer-offline',
            '--network-concurrency=16',
        ]);
        run(['generate-api:backend']);
        run(['generate:mcp-tools-snapshot']);
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.copyFileSync(
            path.join(tree, 'packages/backend/src/generated/swagger.json'),
            swagger,
        );
        fs.copyFileSync(
            path.join(
                tree,
                'packages/common/src/schemas/json/mcp-tools-1.0.json',
            ),
            mcp,
        );
    } finally {
        git(['worktree', 'remove', '--force', tree]);
    }
    log(
        `spec pair for ${sha.slice(0, 10)}: built in ${Math.round((Date.now() - started) / 1000)}s`,
    );
    return { swagger, mcp };
}

function runScript(
    script: string,
    args: string[],
    cwd: string,
    env: NodeJS.ProcessEnv = {},
): { status: number; stdout: string; stderr: string } {
    const result = spawnSync(
        TSX,
        [path.join(TOOLING_ROOT, 'scripts', script), ...args],
        {
            cwd,
            encoding: 'utf8',
            env: { ...process.env, ...env },
            maxBuffer: 64 * 1024 * 1024,
        },
    );
    return {
        status: result.status ?? 1,
        stdout: result.stdout ?? '',
        stderr: result.stderr ?? '',
    };
}

function applyDeclaration(
    tree: string,
    declaration: Record<string, unknown>,
): void {
    const file = path.join(tree, 'release-safety.declarations.json');
    const registry = JSON.parse(fs.readFileSync(file, 'utf8'));
    const { id, ...entry } = declaration;
    if (typeof id !== 'string' || !registry.declarations) {
        throw new Error(
            '--declare needs {"id": "...", "reason": ..., "requiredStop": ...}',
        );
    }
    registry.declarations[id] = entry;
    fs.writeFileSync(file, `${JSON.stringify(registry, null, 4)}\n`);
    git(['add', 'release-safety.declarations.json'], tree);
    git(
        [
            '-c',
            'user.name=replay',
            '-c',
            'user.email=replay@localhost',
            '-c',
            'commit.gpgsign=false',
            'commit',
            '--quiet',
            '-m',
            'replay: add declaration',
        ],
        tree,
    );
}

function verdictOf(value: unknown): Verdict {
    if (value === true) return 'safe';
    if (value === false) return 'unsafe';
    return 'unknown';
}

export function replay(options: ReplayOptions): ReplayResult {
    const started = Date.now();
    const resolved =
        options.base && options.head
            ? { base: options.base, head: options.head }
            : options.pr
              ? resolveFromStickyComment(options.pr)
              : null;
    if (!resolved) throw new Error('give --pr, or --base and --head');
    const { base, head } = resolved;
    const name =
        options.name ??
        (options.pr
            ? `#${options.pr}`
            : `${base.slice(0, 10)}..${head.slice(0, 10)}`);
    const rest: RestMode = options.rest ?? 'build';
    log(
        `${name}: base ${base.slice(0, 10)}, head ${head.slice(0, 10)}, rest ${rest}`,
    );

    ensureCommits([base, head]);

    const specs =
        rest === 'build'
            ? {
                  base: specsFor(base, options.workDir),
                  pr: specsFor(head, options.workDir),
              }
            : null;

    const tree = path.join(options.workDir, 'replay', head);
    addDetachedWorktree(tree, head);
    if (options.declare) applyDeclaration(tree, options.declare);

    const out = path.join(options.workDir, 'out', head);
    fs.mkdirSync(out, { recursive: true });
    const markerPath = path.join(out, 'release-safety.json');
    const commentPath = path.join(out, 'comment.md');

    const specFlags = specs
        ? [
              '--rest-base-spec',
              specs.base.swagger,
              '--rest-new-spec',
              specs.pr.swagger,
              '--mcp-base-snapshot',
              specs.base.mcp,
              '--mcp-new-snapshot',
              specs.pr.mcp,
          ]
        : rest === 'refs'
          ? ['--rest-from-refs']
          : [];

    const generated = runScript(
        'gen-release-safety.ts',
        [
            '--version',
            options.pr ? `pr-${options.pr}` : 'pr-replay',
            '--previous-version',
            base.slice(0, 10),
            '--last-tag',
            base,
            '--out',
            markerPath,
            '--index',
            path.join(out, 'release-safety-index.json'),
            ...specFlags,
            ...(options.aiReview ? ['--ai-review'] : []),
        ],
        tree,
        {
            RELEASE_SAFETY_MARKER_ENABLED: 'true',
            ...(options.aiReview ? {} : { ANTHROPIC_API_KEY: '' }),
        },
    );
    if (!fs.existsSync(markerPath)) {
        throw new Error(
            `the generator wrote no marker (exit ${generated.status}):\n${generated.stderr}`,
        );
    }
    const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));

    const declarationGate = runScript(
        'release-safety-pr-gate.ts',
        ['--base-sha', base, '--marker', markerPath],
        tree,
    );
    const sqlGate = runScript(
        'sql-migration-lint.ts',
        ['--last-tag', base, '--enforce'],
        tree,
    );
    const lint = runScript('sql-migration-lint.ts', ['--last-tag', base], tree);
    const linterBreaking = (() => {
        try {
            return JSON.parse(lint.stdout).breaking === true;
        } catch {
            return false;
        }
    })();

    const restChecked = marker?.api?.rest?.checked === true;
    const mcpChecked = marker?.api?.mcp?.checked === true;
    const restStatus = specs
        ? restChecked
            ? 'ran'
            : 'failed'
        : rest === 'refs' && restChecked
          ? 'ran'
          : 'skipped';
    const wiringBroken = specs !== null && (!restChecked || !mcpChecked);
    const declarationFailed =
        declarationGate.status !== 0 || sqlGate.status !== 0;
    const gateFailed = wiringBroken || declarationFailed;

    runScript(
        'release-safety-pr-comment.ts',
        [
            '--marker',
            markerPath,
            '--base',
            `main (${base.slice(0, 10)})`,
            '--head-sha',
            head,
            '--base-sha',
            base,
            '--run-id',
            '1',
            '--rest-status',
            restStatus,
            linterBreaking ? '--linter-breaking' : '--no-linter-breaking',
            ...(declarationFailed ? ['--declaration-gate-failed'] : []),
            ...(gateFailed ? ['--gate-failed'] : []),
            '--out',
            commentPath,
        ],
        tree,
    );

    const findings = [
        ...(marker.api?.rest?.changes ?? []),
        ...(marker.api?.mcp?.changes ?? []),
        ...(marker.config?.changes ?? []).map((c: unknown) =>
            typeof c === 'string' ? c : JSON.stringify(c),
        ),
    ];
    const gateOutput = [declarationGate.stdout, sqlGate.stdout]
        .join('\n')
        .trim();

    const result: ReplayResult = {
        name,
        gate: gateFailed ? 'fail' : 'pass',
        verdict: verdictOf(marker.compatibility?.rollingUpdateSafe),
        findings,
        gateOutput,
        commentPath,
        markerPath,
        failures: [],
        seconds: Math.round((Date.now() - started) / 1000),
    };

    const expect = options.expect ?? {};
    if (expect.gate && expect.gate !== result.gate) {
        result.failures.push(
            `gate: expected ${expect.gate}, got ${result.gate}`,
        );
    }
    if (expect.verdict && expect.verdict !== result.verdict) {
        result.failures.push(
            `verdict: expected ${expect.verdict}, got ${result.verdict}`,
        );
    }
    const haystack = [...findings, gateOutput].join('\n');
    for (const text of expect.findings ?? []) {
        if (!haystack.includes(text)) {
            result.failures.push(
                `finding: nothing mentions ${JSON.stringify(text)}`,
            );
        }
    }
    for (const text of expect.absent ?? []) {
        if (haystack.includes(text)) {
            result.failures.push(
                `finding: something mentions ${JSON.stringify(text)}`,
            );
        }
    }
    const comment = fs.existsSync(commentPath)
        ? fs.readFileSync(commentPath, 'utf8').split('<details>')[0]
        : '';
    for (const text of expect.comment ?? []) {
        if (!comment.includes(text)) {
            result.failures.push(
                `comment: does not say ${JSON.stringify(text)}`,
            );
        }
    }
    for (const text of expect.commentAbsent ?? []) {
        if (comment.includes(text)) {
            result.failures.push(`comment: says ${JSON.stringify(text)}`);
        }
    }
    return result;
}

function report(result: ReplayResult): void {
    const lines = [
        `== ${result.name} (${result.seconds}s)`,
        `gate:     ${result.gate}`,
        `verdict:  ${result.verdict}`,
        `findings: ${result.findings.length}`,
        ...result.findings.slice(0, 15).map((f) => `  - ${f}`),
        ...(result.gateOutput
            ? [
                  'gate output:',
                  ...result.gateOutput.split('\n').map((l) => `  ${l}`),
              ]
            : []),
        `marker:   ${result.markerPath}`,
        `comment:  ${result.commentPath}`,
        result.failures.length === 0
            ? 'result:   OK'
            : `result:   FAILED\n${result.failures.map((f) => `  ✗ ${f}`).join('\n')}`,
    ];
    console.log(lines.join('\n'));
}

function parseCli(argv: string[]): {
    cases: ReplayCase[];
    workDir: string;
    aiReview: boolean;
} {
    const all = (name: string): string[] =>
        argv.flatMap((arg, i) => (arg === `--${name}` ? [argv[i + 1]] : []));
    const one = (name: string): string | undefined => all(name)[0];
    const workDir =
        one('work-dir') ?? path.join(os.tmpdir(), 'release-safety-replay');
    const aiReview = argv.includes('--ai-review');
    const casesFile = one('cases');
    if (casesFile) {
        const cases = JSON.parse(
            fs.readFileSync(casesFile, 'utf8'),
        ) as ReplayCase[];
        const rest = one('rest') as RestMode | undefined;
        return {
            cases: rest ? cases.map((c) => ({ ...c, rest })) : cases,
            workDir,
            aiReview,
        };
    }
    const pr = one('pr');
    const declare = one('declare');
    return {
        cases: [
            {
                pr: pr ? Number(pr) : undefined,
                base: one('base'),
                head: one('head'),
                rest: one('rest') as RestMode | undefined,
                declare: declare ? JSON.parse(declare) : undefined,
                expect: {
                    gate: one('expect-gate') as 'pass' | 'fail' | undefined,
                    verdict: one('expect-verdict') as Verdict | undefined,
                    findings: all('expect-finding'),
                    absent: all('expect-no-finding'),
                    comment: all('expect-comment'),
                    commentAbsent: all('expect-no-comment'),
                },
            },
        ],
        workDir,
        aiReview,
    };
}

const invokedDirectly =
    require.main === module ||
    process.argv[1]?.endsWith('release-safety-replay.ts') === true;

if (invokedDirectly) {
    const { cases, workDir, aiReview } = parseCli(process.argv.slice(2));
    let failed = 0;
    for (const replayCase of cases) {
        try {
            const result = replay({ ...replayCase, workDir, aiReview });
            report(result);
            if (result.failures.length > 0) failed += 1;
        } catch (error) {
            failed += 1;
            console.log(
                `== ${replayCase.name ?? replayCase.pr ?? 'case'}\nresult:   ERROR ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }
    process.exitCode = failed > 0 ? 1 : 0;
}
