import { Command, CommanderError } from 'commander';
import fetch, { Response } from 'node-fetch';
import { INDEX_SCHEMA_VERSION, type UpgradeManifest } from '../releaseSafety';
import {
    registerUpgradeCheckCommand,
    upgradeCheckHandler,
    type UpgradeCheckDependencies,
} from './upgradeCheck';

const safeIndex: UpgradeManifest = {
    schemaVersion: INDEX_SCHEMA_VERSION,
    backfillFloorVersion: null,
    entries: [
        {
            version: '1.114.0',
            previousVersion: '1.113.0',
            rollingUpdateSafe: true,
            requiredStops: [],
            minPreviousVersion: null,
        },
        {
            version: '1.115.0',
            previousVersion: '1.114.0',
            rollingUpdateSafe: true,
            requiredStops: [],
            minPreviousVersion: null,
        },
    ],
};

class ExitError extends Error {
    code: number;

    constructor(code: number) {
        super(`exit ${code}`);
        this.code = code;
    }
}

function responseFor(index: UpgradeManifest): Response {
    return new Response(JSON.stringify(index), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
}

function dependenciesFor(index: UpgradeManifest): {
    dependencies: UpgradeCheckDependencies;
    fetchIndex: ReturnType<typeof vi.fn<typeof fetch>>;
    output: string[];
} {
    const fetchIndex = vi
        .fn<typeof fetch>()
        .mockResolvedValue(responseFor(index));
    const output: string[] = [];
    return {
        dependencies: {
            fetch: fetchIndex,
            writeOutput: (message) => output.push(message),
            exit: (code) => {
                throw new ExitError(code);
            },
        },
        fetchIndex,
        output,
    };
}

describe('upgradeCheckHandler', () => {
    it('fetches the public index without authentication context', async () => {
        const { dependencies, fetchIndex } = dependenciesFor(safeIndex);

        await upgradeCheckHandler(
            { from: '1.114.0', to: '1.115.0' },
            dependencies,
        );

        expect(fetchIndex).toHaveBeenCalledTimes(1);
        expect(fetchIndex).toHaveBeenCalledWith(
            'https://raw.githubusercontent.com/lightdash/lightdash/upgrade-compatibility/upgrade-compatibility.json',
        );
        expect(fetchIndex.mock.calls[0]).toHaveLength(1);
    });

    it('checks every release across the public source sync boundary', async () => {
        const versions = [
            '3.553.9',
            '3.554.0',
            '3.555.0',
            '3.556.0',
            '3.556.1',
        ];
        const { dependencies } = dependenciesFor({
            ...safeIndex,
            entries: versions.slice(1).map((version, i) => ({
                version,
                previousVersion: versions[i],
                rollingUpdateSafe: i !== 0,
                requiredStops: [],
                minPreviousVersion: '2.497.1',
            })),
        });

        await expect(
            upgradeCheckHandler(
                { from: '3.554.0', to: '3.556.1' },
                dependencies,
            ),
        ).resolves.toMatchObject({
            safe: true,
            coveredVersions: ['3.555.0', '3.556.0', '3.556.1'],
        });
    });

    it('rejects a manifest missing upgrade constraints', async () => {
        const { dependencies, fetchIndex } = dependenciesFor(safeIndex);
        fetchIndex.mockResolvedValue(
            new Response(
                JSON.stringify({
                    ...safeIndex,
                    entries: [
                        { ...safeIndex.entries[0], requiredStops: undefined },
                    ],
                }),
            ),
        );
        await expect(
            upgradeCheckHandler(
                { from: '1.114.0', to: '1.115.0' },
                dependencies,
            ),
        ).rejects.toThrow('Invalid upgrade compatibility manifest');
    });

    it('renders a boundary-precise gap and exits non-zero', async () => {
        const gapIndex: UpgradeManifest = {
            ...safeIndex,
            entries: [
                ...safeIndex.entries,
                {
                    ...safeIndex.entries[0],
                    version: '1.121.0',
                    previousVersion: '1.120.1',
                },
            ],
        };
        const { dependencies, output } = dependenciesFor(gapIndex);

        await expect(
            upgradeCheckHandler(
                { from: '1.114.0', to: '1.121.0' },
                dependencies,
            ),
        ).rejects.toMatchObject({ code: 1 });
        expect(output.join('\n')).toContain('after 1.115.0 and before 1.121.0');
        expect(output.join('\n')).toContain('Verdict: UNSAFE');
    });

    it('fails closed when the source version is not indexed', async () => {
        const indexWithMissingSource: UpgradeManifest = {
            ...safeIndex,
            entries: safeIndex.entries.filter(
                (entry) => entry.version !== '1.114.0',
            ),
        };
        const { dependencies, output } = dependenciesFor(
            indexWithMissingSource,
        );

        await expect(
            upgradeCheckHandler(
                { from: '1.114.0', to: '1.115.0' },
                dependencies,
            ),
        ).rejects.toMatchObject({ code: 1 });
        expect(output[0]).toContain(
            'version 1.114.0 is not present in the release-safety index',
        );
    });

    it('emits the stable JSON shape without human output', async () => {
        const { dependencies, output } = dependenciesFor(safeIndex);

        await upgradeCheckHandler(
            { from: '1.114.0', to: '1.115.0', json: true },
            dependencies,
        );

        expect(JSON.parse(output[0])).toEqual({
            fromVersion: '1.114.0',
            toVersion: '1.115.0',
            direction: 'upgrade',
            safe: true,
            verdict: true,
            requiredStops: [],
            minPreviousVersion: null,
            coveredVersions: ['1.115.0'],
            missingRanges: [],
        });
        expect(output).toHaveLength(1);
    });

    it('preserves same-version evaluation', async () => {
        const { dependencies, output } = dependenciesFor(safeIndex);

        await upgradeCheckHandler(
            { from: '1.115.0', to: '1.115.0', json: true },
            dependencies,
        );

        expect(JSON.parse(output[0])).toMatchObject({
            direction: 'same-version',
            safe: true,
            verdict: true,
            coveredVersions: [],
            missingRanges: [],
        });
    });

    it('names false and unknown release reasons in human output', async () => {
        const unsafeIndex: UpgradeManifest = {
            ...safeIndex,
            entries: [
                safeIndex.entries[0],
                {
                    ...safeIndex.entries[1],
                    rollingUpdateSafe: false,
                },
                {
                    ...safeIndex.entries[1],
                    version: '1.116.0',
                    previousVersion: '1.115.0',
                    rollingUpdateSafe: 'unknown',
                },
            ],
        };
        const { dependencies, output } = dependenciesFor(unsafeIndex);

        await expect(
            upgradeCheckHandler(
                { from: '1.114.0', to: '1.116.0' },
                dependencies,
            ),
        ).rejects.toMatchObject({ code: 1 });
        expect(output[0]).toContain('Unsafe rolling-update safety: 1.115.0');
        expect(output[0]).toContain('Unknown rolling-update safety: 1.116.0');
    });

    it('rejects non-X.Y.Z endpoints before fetching', async () => {
        const { dependencies, fetchIndex } = dependenciesFor(safeIndex);

        await expect(
            upgradeCheckHandler(
                { from: 'v1.114.0', to: '1.115.0' },
                dependencies,
            ),
        ).rejects.toThrow('--from must be a release version in X.Y.Z format');
        expect(fetchIndex).not.toHaveBeenCalled();
    });
});

describe('upgrade-check argv and exit codes', () => {
    async function run(
        argv: string[],
        index: UpgradeManifest = safeIndex,
    ): Promise<number> {
        const { dependencies } = dependenciesFor(index);
        const command = new Command()
            .name('lightdash')
            .exitOverride()
            .configureOutput({ writeOut: () => {}, writeErr: () => {} });
        registerUpgradeCheckCommand(command, dependencies);
        try {
            await command.parseAsync(['node', 'lightdash', ...argv]);
            return 0;
        } catch (error) {
            if (error instanceof ExitError) {
                return error.code;
            }
            if (error instanceof CommanderError) {
                return error.exitCode;
            }
            throw error;
        }
    }

    it.each([
        {
            name: 'green forward span',
            argv: ['upgrade-check', '--from', '1.114.0', '--to', '1.115.0'],
            expected: 0,
        },
        {
            name: 'unsafe missing target',
            argv: ['upgrade-check', '--from', '1.114.0', '--to', '1.116.0'],
            expected: 1,
        },
        {
            name: 'missing from option',
            argv: ['upgrade-check', '--to', '1.115.0'],
            expected: 1,
        },
        {
            name: 'missing to option',
            argv: ['upgrade-check', '--from', '1.114.0'],
            expected: 1,
        },
    ])('returns $expected for $name', async ({ argv, expected }) => {
        await expect(run(argv)).resolves.toBe(expected);
    });

    it('rejects a reverse argv span with a non-zero exit and rollback guidance', async () => {
        const { dependencies, fetchIndex, output } = dependenciesFor(safeIndex);
        const command = new Command().name('lightdash').exitOverride();
        registerUpgradeCheckCommand(command, dependencies);

        let exitCode = 0;
        let errorMessage = '';
        try {
            await command.parseAsync([
                'node',
                'lightdash',
                'upgrade-check',
                '--from',
                '1.115.0',
                '--to',
                '1.114.0',
                '--json',
            ]);
        } catch (error) {
            exitCode = error instanceof ExitError ? error.code : 1;
            errorMessage = error instanceof Error ? error.message : '';
        }

        expect(exitCode).toBe(1);
        expect(errorMessage).toBe(
            'Rollback spans are not supported by this command; rollback guidance ships in the upgrade runbook.',
        );
        expect(fetchIndex).not.toHaveBeenCalled();
        expect(output).toHaveLength(0);
    });
});
