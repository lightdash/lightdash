import execa from 'execa';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { simpleGit } from 'simple-git';
import { GIT_REPOSITORY_ENVIRONMENT, GitRepository } from './gitRepository';

let directory: string;
let source: string;
let checkout: string;
let marker: string;

beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'git-config-'));
    source = path.join(directory, 'source');
    checkout = path.join(directory, 'checkout');
    marker = path.join(directory, 'hook-ran');
    const serverHome = path.join(directory, 'server-home');
    const planted = path.join(serverHome, '.config', 'git');
    await fs.mkdir(path.join(planted, 'hooks'), { recursive: true });
    await fs.mkdir(source);
    await fs.mkdir(checkout);
    await execa('git', ['init', '-b', 'main'], { cwd: source });
    await execa(
        'git',
        [
            '-c',
            'user.name=test',
            '-c',
            'user.email=test@example.test',
            'commit',
            '--allow-empty',
            '-m',
            'first',
        ],
        { cwd: source },
    );
    // What a file write into the server user's home leaves behind
    await fs.writeFile(
        path.join(planted, 'config'),
        `[core]\n    hooksPath = ${path.join(planted, 'hooks')}\n`,
    );
    await fs.writeFile(
        path.join(planted, 'hooks', 'post-checkout'),
        `#!/bin/sh\ntouch "${marker}"\n`,
        { mode: 0o755 },
    );
    vi.stubEnv('HOME', serverHome);
    vi.stubEnv('XDG_CONFIG_HOME', '');
});

afterEach(async () => {
    vi.unstubAllEnvs();
    await fs.rm(directory, { recursive: true, force: true });
});

const hookRan = () =>
    fs.lstat(marker).then(
        () => true,
        () => false,
    );

it('runs a hook planted in the server user git config when git reads that config', async () => {
    await simpleGit().clone(source, path.join(directory, 'control'));

    expect(await hookRan()).toBe(true);
});

it.each(['without', 'with'] as const)(
    'does not run that hook on clone and pull %s a signal',
    async (mode) => {
        const repository = new GitRepository(
            simpleGit({
                allowEnvironment: GIT_REPOSITORY_ENVIRONMENT,
                unsafe: { allowUnsafeConfigPaths: true },
            }),
            checkout,
            source,
            'test/repository',
            'main',
        );
        const refresh = () =>
            mode === 'with'
                ? repository.refresh(new AbortController().signal)
                : repository.refresh();

        await refresh();
        await refresh();

        expect(await hookRan()).toBe(false);
        await expect(
            fs.lstat(path.join(checkout, '.git')),
        ).resolves.toBeDefined();
    },
);
