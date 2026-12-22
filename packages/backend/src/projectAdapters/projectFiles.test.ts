import { ParameterError, ParseError } from '@lightdash/common';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
    assertDbtProjectPathsAreContained,
    assertYamlParses,
    readProjectFile,
    removeEscapingSymlinks,
} from './projectFiles';

let repository: string;
let outside: string;

beforeEach(async () => {
    repository = await fs.mkdtemp(path.join(os.tmpdir(), 'repository-'));
    outside = await fs.mkdtemp(path.join(os.tmpdir(), 'outside-'));
    await fs.mkdir(path.join(repository, 'models', 'nested'), {
        recursive: true,
    });
    await fs.writeFile(path.join(repository, 'models', 'real.sql'), 'select 1');
    await fs.writeFile(path.join(outside, 'secret.sql'), 'server-secret');
});

afterEach(async () => {
    await fs.rm(repository, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
});

const exists = (relativePath: string) =>
    fs.lstat(path.join(repository, relativePath)).then(
        () => true,
        () => false,
    );

describe('removeEscapingSymlinks', () => {
    it('removes file, directory and broken symlinks that leave the repository', async () => {
        await fs.symlink(
            path.join(outside, 'secret.sql'),
            path.join(repository, 'models', 'nested', 'leak.sql'),
        );
        await fs.symlink(outside, path.join(repository, 'macros'));
        await fs.symlink(
            '../../../../../../etc/passwd',
            path.join(repository, 'models', 'relative.sql'),
        );
        await fs.symlink(
            path.join(outside, 'not-there-yet'),
            path.join(repository, 'lightdash.config.yml'),
        );

        const removed = await removeEscapingSymlinks(repository);

        expect(removed.sort()).toEqual([
            'lightdash.config.yml',
            'macros',
            path.join('models', 'nested', 'leak.sql'),
            path.join('models', 'relative.sql'),
        ]);
        expect(await exists('macros')).toBe(false);
        expect(await exists(path.join('models', 'nested', 'leak.sql'))).toBe(
            false,
        );
        // The targets themselves are untouched.
        expect(
            await fs.readFile(path.join(outside, 'secret.sql'), 'utf8'),
        ).toBe('server-secret');
    });

    it('removes a chain that only leaves the repository at its last hop', async () => {
        await fs.symlink(
            path.join(outside, 'secret.sql'),
            path.join(repository, 'hop.sql'),
        );
        await fs.symlink(
            '../hop.sql',
            path.join(repository, 'models', 'chained.sql'),
        );

        const removed = await removeEscapingSymlinks(repository);

        expect(removed.sort()).toEqual([
            'hop.sql',
            path.join('models', 'chained.sql'),
        ]);
    });

    it('keeps symlinks that stay inside the repository', async () => {
        await fs.symlink(
            '../real.sql',
            path.join(repository, 'models', 'nested', 'alias.sql'),
        );
        await fs.symlink('models', path.join(repository, 'models_alias'));

        expect(await removeEscapingSymlinks(repository)).toEqual([]);
        expect(
            await fs.readFile(
                path.join(repository, 'models', 'nested', 'alias.sql'),
                'utf8',
            ),
        ).toBe('select 1');
        expect(await exists('models_alias')).toBe(true);
    });

    it('does nothing when the directory does not exist', async () => {
        expect(
            await removeEscapingSymlinks(path.join(repository, 'missing')),
        ).toEqual([]);
    });
});

describe('readProjectFile', () => {
    it('reads a regular file and reports a missing one as null', async () => {
        await fs.writeFile(path.join(repository, 'config.yml'), 'a: 1');
        expect(await readProjectFile(repository, 'config.yml')).toBe('a: 1');
        expect(await readProjectFile(repository, 'missing.yml')).toBeNull();
        expect(
            await readProjectFile(path.join(repository, 'missing'), 'a.yml'),
        ).toBeNull();
    });

    it('refuses a symlink that leaves the project directory', async () => {
        await fs.symlink(
            path.join(outside, 'secret.sql'),
            path.join(repository, 'config.yml'),
        );
        await expect(readProjectFile(repository, 'config.yml')).rejects.toEqual(
            new ParameterError(
                'config.yml must stay within the project repository',
            ),
        );
    });

    describe('for a project in a subdirectory of a checkout', () => {
        let project: string;

        beforeEach(async () => {
            project = path.join(repository, 'analytics');
            await fs.mkdir(path.join(repository, '.git'));
            await fs.mkdir(project);
            await fs.writeFile(path.join(repository, 'shared.yml'), 'a: 1');
        });

        it('follows a symlink to a file elsewhere in the checkout', async () => {
            await fs.symlink('../shared.yml', path.join(project, 'config.yml'));
            expect(await readProjectFile(project, 'config.yml')).toBe('a: 1');
        });

        it('refuses a symlink that leaves the checkout', async () => {
            await fs.symlink(
                path.join(outside, 'secret.sql'),
                path.join(project, 'config.yml'),
            );
            await expect(
                readProjectFile(project, 'config.yml'),
            ).rejects.toBeInstanceOf(ParameterError);
        });

        it('refuses a project directory that is itself a link out of the checkout', async () => {
            await fs.writeFile(path.join(outside, 'config.yml'), 'secret: 1');
            await fs.symlink(outside, path.join(repository, 'linked'));
            await expect(
                readProjectFile(path.join(repository, 'linked'), 'config.yml'),
            ).rejects.toBeInstanceOf(ParameterError);
        });
    });

    it('refuses a symlink to the parent directory outside a checkout', async () => {
        const project = path.join(repository, 'analytics');
        await fs.mkdir(project);
        await fs.writeFile(path.join(repository, 'shared.yml'), 'a: 1');
        await fs.symlink('../shared.yml', path.join(project, 'config.yml'));
        await expect(
            readProjectFile(project, 'config.yml'),
        ).rejects.toBeInstanceOf(ParameterError);
    });

    it('follows a symlink that stays inside the project directory', async () => {
        await fs.symlink(
            path.join('models', 'real.sql'),
            path.join(repository, 'config.yml'),
        );
        expect(await readProjectFile(repository, 'config.yml')).toBe(
            'select 1',
        );
    });
});

describe('assertYamlParses', () => {
    it('accepts valid YAML', () => {
        expect(() => assertYamlParses('file.yml', 'a: 1')).not.toThrow();
    });

    it('reports the reason and position without quoting the content', () => {
        const contents =
            'LIGHTDASH_SECRET=fake-server-secret\0PGPASSWORD=fake-db-pass\0';
        expect(() => assertYamlParses('file.yml', contents)).toThrow(
            new ParseError(
                'Invalid file.yml: null byte is not allowed in input at line 1, column 36',
            ),
        );
    });
});

describe('assertDbtProjectPathsAreContained', () => {
    let target: string;

    beforeEach(async () => {
        target = await fs.mkdtemp(path.join(os.tmpdir(), 'dbt_target_'));
        await fs.mkdir(path.join(repository, '.git'));
        await fs.mkdir(path.join(repository, 'analytics'));
    });

    afterEach(async () => {
        await fs.rm(target, { recursive: true, force: true });
    });

    const check = async (dbtProject: string, projectSubPath = '') => {
        const projectDirectory = path.join(repository, projectSubPath);
        await fs.writeFile(
            path.join(projectDirectory, 'dbt_project.yml'),
            dbtProject,
        );
        return assertDbtProjectPathsAreContained({
            projectDirectory,
            targetDirectory: target,
        });
    };

    it.each([
        ['no setting', "name: 'jaffle'"],
        ['a folder in the project', 'packages-install-path: vendor/packages'],
        [
            'a folder in the target directory',
            `packages-install-path: "{{ env_var('DBT_TARGET_PATH', '.') }}/dbt_packages"`,
        ],
    ])('accepts %s', async (_name, dbtProject) => {
        await expect(check(dbtProject)).resolves.toBeUndefined();
    });

    it('accepts a folder elsewhere in the repository for a project in a subdirectory', async () => {
        await expect(
            check('packages-install-path: ../shared_packages', 'analytics'),
        ).resolves.toBeUndefined();
    });

    it('accepts a project with no dbt_project.yml, which dbt reports itself', async () => {
        await expect(
            assertDbtProjectPathsAreContained({
                projectDirectory: repository,
                targetDirectory: target,
            }),
        ).resolves.toBeUndefined();
    });

    it.each([
        [
            'the server user config folder',
            'packages-install-path: /home/node/.config',
        ],
        [
            'the same setting with underscores',
            'packages_install_path: /home/node/.config',
        ],
        [
            'a folder above the repository',
            'packages-install-path: ../../outside',
        ],
        [
            'the last of a repeated key',
            'packages-install-path: ok\npackages-install-path: /home/node',
        ],
        ['a quoted key', '"packages-install-path": /home/node'],
        [
            'a path built with Jinja',
            `packages-install-path: "{{ env_var('HOME') }}/.config"`,
        ],
        [
            'a Jinja path after the target directory',
            `packages-install-path: "{{ env_var('DBT_TARGET_PATH') }}/{{ '../' * 9 }}home/node"`,
        ],
        [
            'a path that climbs out of the target directory',
            `packages-install-path: "{{ env_var('DBT_TARGET_PATH') }}/../../home/node"`,
        ],
        [
            'a sibling of the target directory',
            `packages-install-path: "{{ env_var('DBT_TARGET_PATH') }}x"`,
        ],
        ['the repository itself', 'packages-install-path: .'],
        ['the git folder', 'packages-install-path: .git/hooks'],
        ['a nested git folder', 'packages-install-path: analytics/.git/hooks'],
        [
            'a target directory template with a default outside the repository',
            `packages-install-path: "{{ env_var('DBT_TARGET_PATH', '/root/.config') }}/dbt_packages"`,
        ],
        ['a model folder outside the repository', 'model-paths: ["/tmp"]'],
        ['a model folder above the repository', 'model-paths: [models, ../..]'],
        ['a macro folder outside the repository', 'macro-paths: /tmp'],
        [
            'a model folder built with Jinja',
            `model-paths: ["{{ env_var('HOME') }}"]`,
        ],
    ])('refuses %s', async (_name, dbtProject) => {
        await expect(check(dbtProject)).rejects.toThrow(ParameterError);
    });

    it('refuses the repository root for a project in a subdirectory', async () => {
        await expect(
            check('packages-install-path: ..', 'analytics'),
        ).rejects.toThrow(ParameterError);
    });

    it('refuses a folder that is a symlink out of the repository', async () => {
        await fs.symlink(outside, path.join(repository, 'vendor'));

        await expect(
            check('packages-install-path: vendor/packages'),
        ).rejects.toThrow(ParameterError);
    });

    it('refuses a folder that is a symlink to a missing folder outside the repository', async () => {
        await fs.symlink(
            path.join(outside, 'missing', 'folder'),
            path.join(repository, 'vendor'),
        );

        await expect(check('packages-install-path: vendor')).rejects.toThrow(
            ParameterError,
        );
    });

    it('accepts model folders in the repository, the repository root included', async () => {
        await expect(
            check(
                'model-paths: [models, "."]\nmacro-paths: ["../macros"]',
                'analytics',
            ),
        ).resolves.toBeUndefined();
    });

    it('refuses an installed package that reads models from outside the repository', async () => {
        const packageDirectory = path.join(repository, 'dbt_packages', 'pkg');
        await fs.mkdir(packageDirectory, { recursive: true });
        await fs.writeFile(
            path.join(packageDirectory, 'dbt_project.yml'),
            'model-paths: ["/tmp"]',
        );

        await expect(check("name: 'jaffle'")).rejects.toThrow(ParameterError);
    });

    it('accepts an installed package that reads models from its own folder', async () => {
        const packageDirectory = path.join(repository, 'vendor', 'pkg');
        await fs.mkdir(packageDirectory, { recursive: true });
        await fs.writeFile(
            path.join(packageDirectory, 'dbt_project.yml'),
            'model-paths: [models]',
        );

        await expect(
            check('packages-install-path: vendor'),
        ).resolves.toBeUndefined();
    });

    it('refuses a dbt_project.yml it cannot read as YAML', async () => {
        await expect(check('packages-install-path: [')).rejects.toThrow(
            ParseError,
        );
    });
});
