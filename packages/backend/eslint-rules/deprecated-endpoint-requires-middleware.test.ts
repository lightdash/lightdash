import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const directory = mkdtempSync(path.join(tmpdir(), 'deprecated-endpoint-'));
const configPath = path.join(directory, 'oxlintrc.json');
const binaryPath = path.join(__dirname, '../node_modules/.bin/oxlint');

writeFileSync(
    configPath,
    JSON.stringify({
        categories: { correctness: 'off' },
        jsPlugins: [
            {
                name: 'lightdash',
                specifier: path.join(__dirname, 'eslint-plugin-lightdash.cjs'),
            },
        ],
        rules: { 'lightdash/deprecated-endpoint-requires-middleware': 'error' },
    }),
);

afterAll(() => rmSync(directory, { recursive: true, force: true }));

type LintOutput = {
    diagnostics: { code: string; message: string }[];
    number_of_files: number;
};

const lintMethod = (member: string[]) => {
    const fixturePath = path.join(directory, 'fixtureController.ts');
    writeFileSync(
        fixturePath,
        ['export class FixtureController {', ...member, '}'].join('\n'),
    );
    const result = spawnSync(
        binaryPath,
        ['--config', configPath, '--format', 'json', fixturePath],
        { cwd: directory, encoding: 'utf8', timeout: 15_000 },
    );
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe('');
    const output = JSON.parse(result.stdout) as LintOutput;
    expect(output.number_of_files).toBe(1);
    return output.diagnostics.map((diagnostic) => diagnostic.message);
};

const MISSING_MIDDLEWARE = expect.stringContaining(
    'needs getDeprecatedRouteMiddleware',
);
const MISSING_DECORATOR = expect.stringContaining('needs the @Deprecated()');

describe('deprecated-endpoint-requires-middleware in oxlint', () => {
    it.each([
        [
            'a route that is not deprecated',
            [
                '    @Middlewares([isAuthenticated])',
                "    @Get('/current')",
                '    async current() {}',
            ],
        ],
        [
            'a deprecated route with the middleware inline',
            [
                '    /** @deprecated Use the v2 endpoint instead */',
                '    @Middlewares([',
                '        isAuthenticated,',
                "        getDeprecatedRouteMiddleware(new Date('2026-01-01')),",
                '    ])',
                '    @Deprecated()',
                "    @Get('/old')",
                '    async old() {}',
            ],
        ],
        [
            'a deprecated route with the shared results middleware',
            [
                '    @Middlewares([isAuthenticated, deprecatedResultsRoute])',
                '    @Deprecated()',
                "    @Post('/results')",
                '    async results() {}',
            ],
        ],
        [
            'a deprecated route with a deprecation helper',
            [
                '    @Middlewares([',
                '        ...CODE_READ_MIDDLEWARES,',
                "        legacyCodeRouteDeprecation('GET /code/charts'),",
                '    ])',
                '    @Deprecated()',
                "    @Get('/charts/code')",
                '    async legacy() {}',
            ],
        ],
        [
            'a deprecated method that is not a route',
            [
                '    /** @deprecated Use something else */',
                '    async helper() {}',
            ],
        ],
    ])('allows %s', (_, member) => {
        expect(lintMethod(member)).toEqual([]);
    });

    it.each([
        [
            'only the decorator',
            ['    @Deprecated()', "    @Post('/old')", '    async old() {}'],
        ],
        [
            'only the JSDoc tag',
            [
                '    /**',
                '     * @summary Old endpoint',
                '     * @deprecated Use the v2 endpoint instead',
                '     */',
                '    @Middlewares(CODE_READ_MIDDLEWARES)',
                "    @Get('/old')",
                '    async old() {}',
            ],
        ],
    ])('reports a deprecated route with %s', (_, member) => {
        expect(lintMethod(member)).toEqual([MISSING_MIDDLEWARE]);
    });

    it('reports the deprecation middleware without the decorator', () => {
        expect(
            lintMethod([
                '    /** @deprecated Use the v2 endpoint instead */',
                '    @Middlewares([',
                "        getDeprecatedRouteMiddleware(new Date('2026-01-01')),",
                '    ])',
                "    @Delete('/old')",
                '    async old() {}',
            ]),
        ).toEqual([MISSING_DECORATOR]);
    });
});
