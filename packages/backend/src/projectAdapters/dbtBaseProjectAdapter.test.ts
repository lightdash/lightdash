import {
    DbtManifestVersion,
    DEFAULT_SPOTLIGHT_CONFIG,
    ParameterError,
    ParseError,
    SupportedDbtAdapter,
    SupportedDbtVersions,
    type DbtManifest,
    type DbtRawModelNode,
    type LightdashProjectConfig,
    type WarehouseClient,
} from '@lightdash/common';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { LightdashAnalytics } from '../analytics/LightdashAnalytics';
import { DbtCliClient } from '../dbt/dbtCliClient';
import { cliArgs } from '../dbt/dbtCliClient.mock';
import type { CachedWarehouse, DbtClient } from '../types';
import { DbtBaseProjectAdapter } from './dbtBaseProjectAdapter';

let projectDirectory: string;
let outsideDirectory: string;

const buildProjectAdapter = () =>
    new DbtBaseProjectAdapter(
        vi.fn() as unknown as DbtClient,
        vi.fn() as unknown as WarehouseClient,
        vi.fn() as unknown as CachedWarehouse,
        SupportedDbtVersions.V1_9,
        projectDirectory,
    );

const writeProjectFile = (name: string, contents: string) =>
    fs.writeFile(path.join(projectDirectory, name), contents);

// NUL-separated, like /proc/self/environ
const OUTSIDE_SECRET = 'LIGHTDASH_SECRET=fake-server-secret';
const linkToOutsideFile = async (name: string) => {
    const target = path.join(outsideDirectory, 'environ');
    await fs.writeFile(target, `${OUTSIDE_SECRET}\0PGPASSWORD=fake\0`);
    await fs.symlink(target, path.join(projectDirectory, name));
};

beforeEach(async () => {
    projectDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'project-'));
    outsideDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'outside-'));
});

afterEach(async () => {
    await fs.rm(projectDirectory, { recursive: true, force: true });
    await fs.rm(outsideDirectory, { recursive: true, force: true });
});

describe('getLightdashProjectConfig', () => {
    const VALID_CONFIG_CONTENTS =
        'spotlight:\n' +
        '  default_visibility: show # Optional, defaults to "show"\n' +
        '  categories:\n' +
        '    core:\n' +
        '      label: "Core Metrics"\n' +
        '      color: blue\n' +
        '    experimental:\n' +
        '      label: "Experimental Metrics"\n' +
        '      color: orange\n' +
        '    sales:\n' +
        '      label: "Sales"\n' +
        '      color: green\n';

    const VALID_CONFIG: LightdashProjectConfig = {
        spotlight: {
            default_visibility: 'show',
            categories: {
                core: { label: 'Core Metrics', color: 'blue' },
                experimental: {
                    label: 'Experimental Metrics',
                    color: 'orange',
                },
                sales: { label: 'Sales', color: 'green' },
            },
        },
    };

    const INVALID_CONFIG_CONTENTS =
        'spotlight:\n default_visibility: invalid_value';

    describe('Existing config file', () => {
        describe('when valid', () => {
            it('should load the config file', async () => {
                await writeProjectFile(
                    'lightdash.config.yml',
                    VALID_CONFIG_CONTENTS,
                );
                const config =
                    await buildProjectAdapter().getLightdashProjectConfig();
                expect(config).toEqual(VALID_CONFIG);
            });
        });

        describe('when invalid', () => {
            it('should throw an error', async () => {
                await writeProjectFile(
                    'lightdash.config.yml',
                    INVALID_CONFIG_CONTENTS,
                );
                await expect(
                    buildProjectAdapter().getLightdashProjectConfig(),
                ).rejects.toThrow(/Invalid lightdash.config.yml with errors/);
            });

            it('reports a YAML syntax error without quoting the file', async () => {
                await writeProjectFile(
                    'lightdash.config.yml',
                    `${OUTSIDE_SECRET}\0`,
                );
                const error = await buildProjectAdapter()
                    .getLightdashProjectConfig()
                    .catch((e: unknown) => e);
                expect(error).toBeInstanceOf(ParseError);
                expect((error as ParseError).message).toBe(
                    'Invalid lightdash.config.yml: null byte is not allowed in input at line 1, column 36',
                );
            });
        });

        it('refuses a symlink that leaves the project directory', async () => {
            await linkToOutsideFile('lightdash.config.yml');
            const error = await buildProjectAdapter()
                .getLightdashProjectConfig()
                .catch((e: unknown) => e);
            expect(error).toBeInstanceOf(ParameterError);
            expect((error as ParameterError).message).toBe(
                'lightdash.config.yml must stay within the project repository',
            );
        });
    });

    describe('Missing config file', () => {
        it('should load the default config', async () => {
            const config =
                await buildProjectAdapter().getLightdashProjectConfig();

            expect(config).toEqual({
                spotlight: DEFAULT_SPOTLIGHT_CONFIG,
            });
        });
    });
});

describe('getProjectContext', () => {
    it('should load project context from lightdash.project_context.yml', async () => {
        await writeProjectFile(
            'lightdash.project_context.yml',
            `
- id: hr
  kind: definition
  content: '"HR" = high-risk cohort.'
  terms: [HR]
`,
        );

        const context = await buildProjectAdapter().getProjectContext();

        expect(context).toEqual([
            {
                id: 'hr',
                kind: 'definition',
                content: '"HR" = high-risk cohort.',
                terms: ['HR'],
                objects: [],
            },
        ]);
    });

    it('should return an empty list when project context file is missing', async () => {
        const context = await buildProjectAdapter().getProjectContext();

        expect(context).toEqual([]);
    });

    it('should throw when project context file is invalid', async () => {
        await writeProjectFile('lightdash.project_context.yml', 'id: hr');

        await expect(buildProjectAdapter().getProjectContext()).rejects.toThrow(
            /Invalid lightdash.project_context.yml with errors/,
        );
    });

    it('refuses a symlink that leaves the project directory', async () => {
        await linkToOutsideFile('lightdash.project_context.yml');
        const error = await buildProjectAdapter()
            .getProjectContext()
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ParameterError);
        expect((error as ParameterError).message).not.toContain(
            'fake-server-secret',
        );
    });

    it('reports a YAML syntax error without quoting the file', async () => {
        await writeProjectFile(
            'lightdash.project_context.yml',
            `${OUTSIDE_SECRET}\0`,
        );
        const error = await buildProjectAdapter()
            .getProjectContext()
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ParseError);
        expect((error as ParseError).message).not.toContain(
            'fake-server-secret',
        );
    });
});

describe('getDbtManifest', () => {
    const manifest = { nodes: {} } as unknown as DbtManifest;

    const buildAdapter = (dbtClient: DbtClient) =>
        new DbtBaseProjectAdapter(
            dbtClient,
            vi.fn() as unknown as WarehouseClient,
            vi.fn() as unknown as CachedWarehouse,
            SupportedDbtVersions.V1_9,
        );

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('times dbt deps and the manifest read separately', async () => {
        const adapter = buildAdapter({
            installDeps: vi.fn(async () => {
                vi.advanceTimersByTime(2300);
            }),
            getDbtManifest: vi.fn(async () => {
                vi.advanceTimersByTime(15300);
                return { manifest };
            }),
        } as unknown as DbtClient);

        await expect(adapter.getDbtManifest()).resolves.toEqual({
            manifest,
            timings: { gitRefreshMs: null, depsMs: 2300, manifestMs: 15300 },
        });
    });

    it('prepares once across a pre-scan and two manifest fetches', async () => {
        const installDeps = vi.fn(async () => {
            vi.advanceTimersByTime(23);
        });
        const getDbtManifest = vi.fn(async () => ({ manifest }));
        const adapter = buildAdapter({
            installDeps,
            getDbtManifest,
        } as unknown as DbtClient);
        const preparation = await adapter.prepareDbtSource();
        expect(await adapter.prepareDbtSource()).toBe(preparation);
        expect((await adapter.getDbtManifest()).timings.depsMs).toBe(23);
        expect((await adapter.getDbtManifest()).timings.depsMs).toBeNull();
        expect(installDeps).toHaveBeenCalledTimes(1);
        expect(getDbtManifest).toHaveBeenCalledTimes(2);
    });

    it('prepares dependencies once while testing the client', async () => {
        const installDeps = vi.fn(async () => undefined);
        const test = vi.fn(async (prepareDependencies: () => Promise<void>) => {
            await prepareDependencies();
        });
        const adapter = new DbtBaseProjectAdapter(
            {
                installDeps,
                test,
                getDbtManifest: vi.fn(async () => ({ manifest })),
            } as unknown as DbtClient,
            {
                test: vi.fn(async () => undefined),
            } as unknown as WarehouseClient,
            vi.fn() as unknown as CachedWarehouse,
            SupportedDbtVersions.V1_9,
        );
        await adapter.test();
        expect(installDeps).toHaveBeenCalledTimes(1);
        await adapter.getDbtManifest();
        await adapter.getDbtManifest();
        expect(installDeps).toHaveBeenCalledTimes(1);
        expect(test).toHaveBeenCalledTimes(1);
    });

    it('reports a missing project directory before dependency preparation can fail', async () => {
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dbt-test-'));
        const client = new DbtCliClient({
            ...cliArgs,
            dbtProjectDirectory: path.join(directory, 'missing-project'),
            dbtVersion: SupportedDbtVersions.V1_9,
        });
        const installDeps = vi
            .spyOn(client, 'installDeps')
            .mockRejectedValue(new Error('deps failed'));
        try {
            await expect(buildAdapter(client).test()).rejects.toHaveProperty(
                'message',
                'dbt project directory not found: /missing-project',
            );
            expect(installDeps).not.toHaveBeenCalled();
        } finally {
            installDeps.mockRestore();
            await fs.rmdir(directory);
        }
    });

    it('reports no dependency time when the client installs no dependencies', async () => {
        const adapter = buildAdapter({
            getDbtManifest: vi.fn(async () => {
                vi.advanceTimersByTime(40);
                return { manifest, selectedModelIds: ['model.pkg.orders'] };
            }),
        } as unknown as DbtClient);

        await expect(adapter.getDbtManifest()).resolves.toEqual({
            manifest,
            selectedModelIds: ['model.pkg.orders'],
            timings: { gitRefreshMs: null, depsMs: null, manifestMs: 40 },
        });
    });
});

describe('_validateDbtModel with no documented columns', () => {
    const rawModel = (meta: Record<string, unknown>) =>
        ({
            alias: 'orders',
            checksum: { name: '', checksum: '' },
            fqn: [],
            language: '',
            package_name: '',
            path: '',
            raw_code: '',
            compiled: true,
            unique_id: 'model.project.orders',
            description: '',
            resource_type: 'model',
            columns: {},
            meta,
            database: 'db',
            schema: 'public',
            name: 'orders',
            tags: [],
            relation_name: 'orders',
            depends_on: { nodes: [] },
            patch_path: null,
            original_file_path: '',
        }) as unknown as DbtRawModelNode;

    const validate = (model: DbtRawModelNode) =>
        DbtBaseProjectAdapter._validateDbtModel(
            SupportedDbtAdapter.POSTGRES,
            [model],
            DbtManifestVersion.V12,
        );

    it('rejects a model with no dimensions', () => {
        const [valid, invalid] = validate(rawModel({}));

        expect(valid).toHaveLength(0);
        expect(invalid[0].errors?.[0].message).toBe('No dimensions available');
    });

    it('accepts a model with a model-level additional dimension', () => {
        const [valid, invalid] = validate(
            rawModel({
                additional_dimensions: {
                    band: { type: 'string', sql: '${TABLE}.band' },
                },
            }),
        );

        expect(invalid).toEqual([]);
        expect(valid).toHaveLength(1);
    });

    it('rejects a model whose only additional dimension is incomplete', () => {
        const [valid, invalid] = validate(
            rawModel({ additional_dimensions: { band: { type: 'string' } } }),
        );

        expect(valid).toHaveLength(0);
        expect(invalid[0].errors?.[0].message).toBe('No dimensions available');
    });
});
