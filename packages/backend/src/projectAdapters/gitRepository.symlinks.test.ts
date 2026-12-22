import execa from 'execa';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { simpleGit } from 'simple-git';
import { GIT_REPOSITORY_ENVIRONMENT, GitRepository } from './gitRepository';
import { readProjectFile } from './projectFiles';

let directory: string;
let source: string;
let checkout: string;
let secret: string;

const git = (...args: string[]) =>
    execa(
        'git',
        ['-c', 'user.name=test', '-c', 'user.email=test@example.test', ...args],
        { cwd: source },
    );

const commitAll = async (message: string) => {
    await git('add', '-A');
    await git('commit', '-m', message);
};

beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'git-symlinks-'));
    source = path.join(directory, 'source');
    checkout = path.join(directory, 'checkout');
    secret = path.join(directory, 'environ');
    await fs.mkdir(path.join(source, 'models'), { recursive: true });
    await fs.mkdir(checkout);
    await fs.writeFile(secret, 'LIGHTDASH_SECRET=fake-server-secret');
    await git('init', '-b', 'main');
    await fs.writeFile(path.join(source, 'models', 'real.sql'), 'select 1');
    await fs.symlink('real.sql', path.join(source, 'models', 'alias.sql'));
    await fs.symlink(secret, path.join(source, 'lightdash.config.yml'));
    await fs.symlink(secret, path.join(source, 'models', 'leak.sql'));
    await fs.mkdir(path.join(source, 'analytics'));
    await fs.writeFile(path.join(source, 'shared.yml'), 'shared: true');
    await fs.symlink(
        '../shared.yml',
        path.join(source, 'analytics', 'lightdash.config.yml'),
    );
    await commitAll('first');
});

afterEach(async () => {
    await fs.rm(directory, { recursive: true, force: true });
});

const lstat = (relativePath: string) =>
    fs.lstat(path.join(checkout, relativePath)).catch(() => null);

it.each(['without', 'with'] as const)(
    'strips symlinks that leave the checkout on clone and pull %s a signal',
    async (mode) => {
        const repository = new GitRepository(
            simpleGit({
                allowEnvironment: GIT_REPOSITORY_ENVIRONMENT,
                unsafe: { allowUnsafeConfigPaths: true },
            }),
            checkout,
            `file://${source}`,
            'source',
            'main',
            { PATH: process.env.PATH ?? '' },
        );
        const refresh = () =>
            mode === 'with'
                ? repository.refresh(new AbortController().signal)
                : repository.refresh();

        await refresh();
        expect(await lstat('lightdash.config.yml')).toBeNull();
        expect(await lstat(path.join('models', 'leak.sql'))).toBeNull();
        expect(
            await fs.readFile(
                path.join(checkout, 'models', 'alias.sql'),
                'utf8',
            ),
        ).toBe('select 1');
        // A subdirectory project may link to a file elsewhere in the repository.
        expect(
            await readProjectFile(
                path.join(checkout, 'analytics'),
                'lightdash.config.yml',
            ),
        ).toBe('shared: true');

        await fs.writeFile(path.join(source, 'models', 'real.sql'), 'select 2');
        await fs.symlink(secret, path.join(source, 'models', 'second.sql'));
        await commitAll('second');

        await refresh();
        expect(await lstat(path.join('models', 'second.sql'))).toBeNull();
        expect(await lstat(path.join('models', 'leak.sql'))).toBeNull();
        expect(
            await fs.readFile(
                path.join(checkout, 'models', 'real.sql'),
                'utf8',
            ),
        ).toBe('select 2');
    },
    30000,
);
