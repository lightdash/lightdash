import {
    AI_AGENT_SKILL_FILE_NAME,
    AI_AGENT_SKILL_NAME_PATTERN,
    AI_AGENT_SKILL_RESOURCES_DIR,
    AI_AGENT_SKILLS_DISABLED_MESSAGE,
    getErrorMessage,
    validateAiAgentSkill,
    type AiAgentSkillFiles,
    type ApiSkillsAsCodeListResponse,
    type ApiSkillsAsCodeUpsertRequest,
    type ApiSkillsAsCodeUpsertResponse,
    type SkillAsCode,
} from '@lightdash/common';
import { promises as fs, type Dirent } from 'fs';
import * as path from 'path';
import { getAgentConnectionSelection } from '../credentials';
import GlobalState from '../globalState';
import * as styles from '../styles';
import { isSafePathSegment } from './contentAsCode/fileNames';
import { lightdashApi } from './dbt/apiClient';

export const SKILLS_FOLDER_NAME = 'skills';

const isEnoent = (error: unknown): boolean =>
    (error as NodeJS.ErrnoException).code === 'ENOENT';

const isSkillsDisabledError = (error: unknown): boolean =>
    getErrorMessage(error).includes(AI_AGENT_SKILLS_DISABLED_MESSAGE);

export const getSkillsFolder = (basePath: string): string =>
    path.join(basePath, SKILLS_FOLDER_NAME);

const listEntries = async (
    folder: string,
    keep: (entry: Dirent) => boolean,
): Promise<string[]> => {
    try {
        return (await fs.readdir(folder, { withFileTypes: true }))
            .filter(keep)
            .map((entry) => entry.name)
            .sort();
    } catch (error) {
        if (isEnoent(error)) return [];
        throw error;
    }
};

const listDirectories = (folder: string) =>
    listEntries(folder, (entry) => entry.isDirectory());

const listMarkdownFiles = (folder: string) =>
    listEntries(
        folder,
        (entry) => entry.isFile() && entry.name.endsWith('.md'),
    );

const readSkillFolder = async (
    folder: string,
    name: string,
): Promise<{ skill: SkillAsCode } | { failure: string }> => {
    const skillPath = path.join(folder, name);
    let skillMarkdown: string;
    try {
        skillMarkdown = await fs.readFile(
            path.join(skillPath, AI_AGENT_SKILL_FILE_NAME),
            'utf8',
        );
    } catch (error) {
        if (isEnoent(error)) {
            return {
                failure: `${SKILLS_FOLDER_NAME}/${name}: missing ${AI_AGENT_SKILL_FILE_NAME}`,
            };
        }
        throw error;
    }
    const resourcesPath = path.join(skillPath, AI_AGENT_SKILL_RESOURCES_DIR);
    const resourceEntries = await Promise.all(
        (await listMarkdownFiles(resourcesPath)).map(
            async (fileName) =>
                [
                    `${AI_AGENT_SKILL_RESOURCES_DIR}/${fileName}`,
                    await fs.readFile(
                        path.join(resourcesPath, fileName),
                        'utf8',
                    ),
                ] as const,
        ),
    );
    const files: AiAgentSkillFiles = Object.fromEntries([
        [AI_AGENT_SKILL_FILE_NAME, skillMarkdown],
        ...resourceEntries,
    ]);
    return { skill: { name, files } };
};

/** Reads every `skills/<name>/` folder: SKILL.md plus flat markdown under resources/. Other files are left alone. */
export const readSkillFolders = async (
    basePath: string,
): Promise<{ skills: SkillAsCode[]; failures: string[] }> => {
    const folder = getSkillsFolder(basePath);
    const results = await Promise.all(
        (await listDirectories(folder)).map((name) =>
            readSkillFolder(folder, name),
        ),
    );
    return {
        skills: results.flatMap((result) =>
            'skill' in result ? [result.skill] : [],
        ),
        failures: results.flatMap((result) =>
            'failure' in result ? [result.failure] : [],
        ),
    };
};

/** Writes the skill's files and removes resources it no longer has; anything else in the folder survives. */
const writeSkillFolder = async (
    folder: string,
    skill: SkillAsCode,
): Promise<void> => {
    const skillPath = path.join(folder, skill.name);
    const resourcesPath = path.join(skillPath, AI_AGENT_SKILL_RESOURCES_DIR);
    const resourceFiles = Object.keys(skill.files).filter((filePath) =>
        filePath.startsWith(`${AI_AGENT_SKILL_RESOURCES_DIR}/`),
    );
    await fs.mkdir(resourceFiles.length > 0 ? resourcesPath : skillPath, {
        recursive: true,
    });
    const stale = (await listMarkdownFiles(resourcesPath)).filter(
        (fileName) =>
            !resourceFiles.includes(
                `${AI_AGENT_SKILL_RESOURCES_DIR}/${fileName}`,
            ),
    );
    await Promise.all([
        ...stale.map((fileName) => fs.rm(path.join(resourcesPath, fileName))),
        ...Object.entries(skill.files).map(([filePath, content]) =>
            fs.writeFile(path.join(skillPath, filePath), content),
        ),
    ]);
};

const isSafeSkillFilePath = (filePath: string): boolean =>
    filePath === AI_AGENT_SKILL_FILE_NAME ||
    (filePath.startsWith(`${AI_AGENT_SKILL_RESOURCES_DIR}/`) &&
        isSafePathSegment(
            filePath.slice(AI_AGENT_SKILL_RESOURCES_DIR.length + 1),
        ));

export const writeSkillFolders = async (
    basePath: string,
    skills: SkillAsCode[],
): Promise<number> => {
    // Names and file keys come from the server; only safe ones may become paths
    const safe = skills.filter((skill) => {
        if (
            AI_AGENT_SKILL_NAME_PATTERN.test(skill.name) &&
            Object.keys(skill.files).every(isSafeSkillFilePath)
        ) {
            return true;
        }
        GlobalState.log(
            styles.warning(
                getAgentConnectionSelection() !== null
                    ? '  ⚠ Skipped one skill: its name or one of its file paths is not safe to write.'
                    : `  ⚠ Skipped skill ${JSON.stringify(skill.name)}: its name or one of its file paths is not safe to write.`,
            ),
        );
        return false;
    });
    if (safe.length === 0) return 0;
    const folder = getSkillsFolder(basePath);
    await fs.mkdir(folder, { recursive: true });
    await Promise.all(safe.map((skill) => writeSkillFolder(folder, skill)));
    return safe.length;
};

export const downloadSkills = async ({
    names,
    customPath,
    basePath,
}: {
    names: string[];
    customPath?: string;
    basePath: string;
}): Promise<number> => {
    const query = new URLSearchParams(
        names.map((name) => ['names', name] as [string, string]),
    ).toString();
    let results: ApiSkillsAsCodeListResponse['results'];
    try {
        results = await lightdashApi<ApiSkillsAsCodeListResponse['results']>({
            method: 'GET',
            url: `/api/v1/aiAgents/skills/code${query ? `?${query}` : ''}`,
            body: undefined,
        });
    } catch (error) {
        if (!isSkillsDisabledError(error)) throw error;
        GlobalState.log(
            styles.warning(
                '  ⚠ Skipping skills: custom agent skills are not enabled for this organization.',
            ),
        );
        return 0;
    }
    results.missingNames.forEach((name) =>
        GlobalState.log(styles.warning(`  ⚠ No skill named "${name}"`)),
    );
    const written = await writeSkillFolders(basePath, results.skills);
    GlobalState.debug(
        `Wrote ${written} skills to ${getSkillsFolder(basePath)}${
            customPath ? ` (${customPath})` : ''
        }`,
    );
    return written;
};

const addCounts = (
    changes: Record<string, number>,
    counts: Record<string, number>,
): Record<string, number> =>
    Object.entries(counts).reduce(
        (acc, [key, value]) =>
            value > 0 ? { ...acc, [key]: (acc[key] ?? 0) + value } : acc,
        changes,
    );

export const upsertSkills = async ({
    names,
    deleteNames,
    basePath,
    changes,
}: {
    names: string[];
    deleteNames: string[];
    basePath: string;
    changes: Record<string, number>;
}): Promise<Record<string, number>> => {
    const { skills, failures } = await readSkillFolders(basePath);
    failures.forEach((failure) =>
        GlobalState.log(styles.error(`  ✖ ${failure}`)),
    );
    const selected = names.length
        ? skills.filter((skill) => names.includes(skill.name))
        : skills;
    names
        .filter((name) => !skills.some((skill) => skill.name === name))
        .forEach((name) =>
            GlobalState.log(
                styles.warning(`  ⚠ No skill folder named "${name}"`),
            ),
        );
    // The same validator the editor and the API run, so a broken folder is reported before the upload.
    const valid = selected.filter((skill) => {
        const result = validateAiAgentSkill({
            files: skill.files,
            folderName: skill.name,
        });
        result.errors.forEach((issue) =>
            GlobalState.log(
                styles.error(
                    `  ✖ ${SKILLS_FOLDER_NAME}/${skill.name}/${issue.path}: ${issue.message}`,
                ),
            ),
        );
        return result.valid;
    });
    const skippedInvalid = selected.length - valid.length;
    if (valid.length === 0 && deleteNames.length === 0) {
        return addCounts(changes, { 'Skills failed': skippedInvalid });
    }
    GlobalState.debug(`Uploading ${valid.length} skill folders`);
    let results: ApiSkillsAsCodeUpsertResponse['results'];
    try {
        results = await lightdashApi<ApiSkillsAsCodeUpsertResponse['results']>({
            method: 'POST',
            url: '/api/v1/aiAgents/skills/code',
            body: JSON.stringify({
                skills: valid,
                deleteNames,
            } satisfies ApiSkillsAsCodeUpsertRequest),
        });
    } catch (error) {
        if (isSkillsDisabledError(error)) {
            GlobalState.log(
                styles.warning(
                    `  ⚠ Skipped ${valid.length} skill folders: custom agent skills are not enabled for this organization.`,
                ),
            );
            return addCounts(changes, { 'Skills failed': skippedInvalid });
        }
        throw new Error(`Could not upload skills: ${getErrorMessage(error)}`);
    }
    results.warnings.forEach((warning) =>
        GlobalState.log(styles.warning(`  ⚠ ${warning}`)),
    );
    results.failed.forEach(({ name, message }) =>
        GlobalState.log(styles.error(`  ✖ ${name}: ${message}`)),
    );
    return addCounts(changes, {
        'Skills created': results.created.length,
        'Skills updated': results.updated.length,
        'Skills skipped': results.unchanged.length,
        'Skills deleted': results.deleted.length,
        'Skills failed': results.failed.length + skippedInvalid,
    });
};
