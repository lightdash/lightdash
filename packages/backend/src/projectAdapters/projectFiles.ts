import { ParameterError, ParseError } from '@lightdash/common';
import fs from 'fs/promises';
import * as yaml from 'js-yaml';
import path from 'path';
import Logger from '../logging/logger';

const isMissingFileError = (error: unknown) =>
    error instanceof Error && 'code' in error && error.code === 'ENOENT';

const isPathWithin = (root: string, target: string) => {
    const relative = path.relative(root, target);
    return !(
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
    );
};

const resolveExistingPath = async (target: string): Promise<string | null> => {
    try {
        return await fs.realpath(target);
    } catch (error) {
        if (isMissingFileError(error)) return null;
        throw error;
    }
};

// A repository can commit symlinks, and both dbt and the backend follow them.
// Removes the ones that leave the checkout; returns their relative paths.
export const removeEscapingSymlinks = async (
    rootDirectory: string,
): Promise<string[]> => {
    const root = await resolveExistingPath(rootDirectory);
    if (root === null) return [];
    const walk = async (directory: string): Promise<string[]> => {
        const entries = await fs.readdir(directory, { withFileTypes: true });
        const removed = await Promise.all(
            entries.map(async (entry): Promise<string[]> => {
                const entryPath = path.join(directory, entry.name);
                if (entry.isSymbolicLink()) {
                    const target = await fs
                        .realpath(entryPath)
                        .catch(() => null);
                    if (target !== null && isPathWithin(root, target))
                        return [];
                    await fs.unlink(entryPath);
                    return [path.relative(root, entryPath)];
                }
                if (entry.isDirectory() && entry.name !== '.git')
                    return walk(entryPath);
                return [];
            }),
        );
        return removed.flat();
    };
    const removed = await walk(root);
    if (removed.length > 0) {
        Logger.warn(
            `Removed ${removed.length} symlink(s) that point outside the repository: ${removed
                .slice(0, 20)
                .join(', ')}`,
        );
    }
    return removed;
};

const ancestors = (directory: string): string[] => {
    const parent = path.dirname(directory);
    return parent === directory
        ? [directory]
        : [directory, ...ancestors(parent)];
};

// A project can sit in a subdirectory and link to files elsewhere in its
// repository, so the boundary is the checkout that holds it. Outside a
// checkout it is the project directory itself.
const findBoundaryDirectory = async (
    projectDirectory: string,
): Promise<string> => {
    const candidates = ancestors(path.resolve(projectDirectory));
    const isCheckout = await Promise.all(
        candidates.map((candidate) =>
            fs.lstat(path.join(candidate, '.git')).then(
                () => true,
                () => false,
            ),
        ),
    );
    return candidates[isCheckout.indexOf(true)] ?? candidates[0];
};

// Returns null when the file does not exist.
export const readProjectFile = async (
    projectDirectory: string,
    name: string,
): Promise<string | null> => {
    const boundary = await resolveExistingPath(
        await findBoundaryDirectory(projectDirectory),
    );
    if (boundary === null) return null;
    const filePath = await resolveExistingPath(
        path.join(projectDirectory, name),
    );
    if (filePath === null) return null;
    if (!isPathWithin(boundary, filePath)) {
        throw new ParameterError(
            `${name} must stay within the project repository`,
        );
    }
    try {
        return await fs.readFile(filePath, 'utf8');
    } catch (error) {
        if (isMissingFileError(error)) return null;
        throw error;
    }
};

const PACKAGES_INSTALL_PATH_KEY = 'packages_install_path';

// Folders dbt reads project files from. dbt walks each one, so a folder outside
// the checkout pulls in whatever other projects left there.
const DBT_SOURCE_PATH_KEYS = [
    'model_paths',
    'macro_paths',
    'seed_paths',
    'test_paths',
    'analysis_paths',
    'snapshot_paths',
    'docs_paths',
    'asset_paths',
    'source_paths',
    'data_paths',
];

// dbt renders these settings with Jinja, which the backend cannot evaluate.
// The one templated form accepted starts at the target directory, which
// Lightdash sets for every run and a project cannot change (see
// getDbtProcessEnvironment), so the default in the template is never used.
const TARGET_PATH_TEMPLATE =
    /^\{\{\s*env_var\(\s*(['"])DBT_TARGET_PATH\1\s*(?:,\s*(['"])[A-Za-z0-9_.-]*\2\s*)?\)\s*\}\}(.*)$/s;

const JINJA_MARKER = /\{[{%#]/;

const MAX_SYMLINK_DEPTH = 16;

// The path may not exist yet, so resolve symlinks on the part that does. A
// symlink whose target is missing is followed too: dbt would create the target.
const resolveThroughExistingAncestor = async (
    target: string,
    depth = 0,
): Promise<string> => {
    const existing = await resolveExistingPath(target);
    if (existing !== null) return existing;
    const link = await fs.readlink(target).catch(() => null);
    if (link !== null) {
        if (depth >= MAX_SYMLINK_DEPTH) {
            throw new ParameterError(
                'dbt_project.yml names a folder behind too many symlinks',
            );
        }
        return resolveThroughExistingAncestor(
            path.resolve(path.dirname(target), link),
            depth + 1,
        );
    }
    const parent = path.dirname(target);
    if (parent === target) return target;
    return path.join(
        await resolveThroughExistingAncestor(parent, depth),
        path.basename(target),
    );
};

const hasGitSegment = (root: string, target: string) =>
    path.relative(root, target).split(path.sep).includes('.git');

type DbtProjectPaths = { installPaths: string[]; sourcePaths: string[] };

const readDbtProjectPaths = async (
    projectDirectory: string,
): Promise<DbtProjectPaths> => {
    const none = { installPaths: [], sourcePaths: [] };
    const contents = await readProjectFile(projectDirectory, 'dbt_project.yml');
    if (contents === null) return none;
    let project: unknown;
    try {
        // dbt keeps the last of a repeated key, as the json option does
        project = yaml.load(contents, { json: true });
    } catch {
        throw new ParseError(
            'Invalid dbt_project.yml: the file is not valid YAML',
        );
    }
    if (typeof project !== 'object' || project === null) return none;
    // dbt has read these keys with hyphens or underscores
    const settings = Object.entries(project).map(
        ([key, value]): [string, unknown] => [key.replaceAll('-', '_'), value],
    );
    const strings = (keys: string[]) =>
        settings
            .filter(([key]) => keys.includes(key))
            .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
            .filter((value): value is string => typeof value === 'string');
    return {
        installPaths: strings([PACKAGES_INSTALL_PATH_KEY]),
        sourcePaths: strings(DBT_SOURCE_PATH_KEYS),
    };
};

// A project's dbt_project.yml chooses the folder `dbt deps` empties and copies
// packages into, and the folders dbt reads models and macros from. Pointed
// outside the checkout, the first replaces files in the server user's home and
// the second reads other projects' files. dbt has no flag or variable that
// overrides these settings, so they are checked before every dbt command.
// Installed packages choose their own model and macro folders, so theirs are
// checked too once `dbt deps` has run.
export const assertDbtProjectPathsAreContained = async ({
    projectDirectory,
    targetDirectory,
}: {
    projectDirectory: string;
    targetDirectory: string;
}): Promise<void> => {
    const target = await resolveThroughExistingAncestor(targetDirectory);
    const resolve = async (
        directory: string,
        value: string,
    ): Promise<{ resolved: string; inTarget: boolean } | null> => {
        const template = TARGET_PATH_TEMPLATE.exec(value);
        const rest = template ? template[3] : value;
        if (JINJA_MARKER.test(rest)) return null;
        const resolved = await resolveThroughExistingAncestor(
            template
                ? path.resolve(`${targetDirectory}${rest}`)
                : path.resolve(directory, rest),
        );
        if (isPathWithin(target, resolved)) return { resolved, inTarget: true };
        return template ? null : { resolved, inTarget: false };
    };
    const assertSourcePaths = async (
        directory: string,
        sourcePaths: string[],
    ) => {
        if (sourcePaths.length === 0) return;
        const boundary = await resolveThroughExistingAncestor(
            await findBoundaryDirectory(directory),
        );
        const contained = await Promise.all(
            sourcePaths.map(async (value) => {
                const location = await resolve(directory, value);
                return (
                    location !== null &&
                    (location.inTarget ||
                        isPathWithin(boundary, location.resolved))
                );
            }),
        );
        if (contained.includes(false)) {
            throw new ParameterError(
                'Folders such as model-paths and macro-paths in dbt_project.yml must be inside the project repository, written without Jinja',
            );
        }
    };

    const { installPaths, sourcePaths } =
        await readDbtProjectPaths(projectDirectory);
    const boundary = await resolveThroughExistingAncestor(
        await findBoundaryDirectory(projectDirectory),
    );
    const installLocations = await Promise.all(
        (installPaths.length > 0 ? installPaths : ['dbt_packages']).map(
            (value) => resolve(projectDirectory, value),
        ),
    );
    // dbt unpacks archives straight into this folder, and the backend runs git
    // in the checkout, so the folder cannot be the checkout or sit in `.git`.
    const installPathsContained = installLocations.every(
        (location) =>
            location !== null &&
            (location.inTarget ||
                (location.resolved !== boundary &&
                    isPathWithin(boundary, location.resolved) &&
                    !hasGitSegment(boundary, location.resolved))),
    );
    if (!installPathsContained) {
        throw new ParameterError(
            'packages-install-path in dbt_project.yml must be a folder inside the project repository, written without Jinja',
        );
    }
    await assertSourcePaths(projectDirectory, sourcePaths);

    const packageDirectories = (
        await Promise.all(
            installLocations.map(async (location) => {
                if (location === null) return [];
                const entries = await fs
                    .readdir(location.resolved, { withFileTypes: true })
                    .catch(() => []);
                return entries
                    .filter((entry) => !entry.isFile())
                    .map((entry) => path.join(location.resolved, entry.name));
            }),
        )
    ).flat();
    await Promise.all(
        packageDirectories.map(async (packageDirectory) => {
            // A local package is a symlink to its own folder
            const directory = await resolveExistingPath(packageDirectory);
            if (directory === null) return;
            await assertSourcePaths(
                directory,
                (await readDbtProjectPaths(directory)).sourcePaths,
            );
        }),
    );
};

// The installed js-yaml types omit these fields.
type YamlErrorDetails = {
    reason?: string;
    mark?: { line: number; column: number };
};

// js-yaml messages quote the lines around the error, so keep only the reason.
export const assertYamlParses = (name: string, contents: string): void => {
    try {
        yaml.load(contents);
    } catch (error) {
        if (error instanceof yaml.YAMLException) {
            const { reason, mark } = error as yaml.YAMLException &
                YamlErrorDetails;
            throw new ParseError(
                `Invalid ${name}: ${reason ?? 'the file is not valid YAML'}${
                    mark
                        ? ` at line ${mark.line + 1}, column ${mark.column + 1}`
                        : ''
                }`,
            );
        }
        throw error;
    }
};
