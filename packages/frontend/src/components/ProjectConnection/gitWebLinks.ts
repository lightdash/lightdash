import { DbtProjectType, type DbtProjectConfig } from '@lightdash/common';

export type GitWebLinks = {
    repository: string;
    branch?: string;
    folder?: string;
};

const hostOf = (hostDomain: string | undefined, fallback: string) =>
    (hostDomain?.trim() || fallback)
        .replace(/^https?:\/\//, '')
        .replace(/\/+$/, '');

const encodePath = (path: string) =>
    path
        .split('/')
        .filter((segment) => segment !== '')
        .map(encodeURIComponent)
        .join('/');

const withPath = (base: string, path: string | undefined) => {
    const encoded = path ? encodePath(path) : '';
    return encoded ? `${base}/${encoded}` : base;
};

export const gitWebLinks = (
    config: DbtProjectConfig | null | undefined,
): GitWebLinks | null => {
    if (!config) return null;
    switch (config.type) {
        case DbtProjectType.GITHUB:
        case DbtProjectType.GITLAB: {
            if (!config.repository) return null;
            const isGithub = config.type === DbtProjectType.GITHUB;
            const host = hostOf(
                config.host_domain,
                isGithub ? 'github.com' : 'gitlab.com',
            );
            const repository = `https://${host}/${encodePath(config.repository)}`;
            const tree = `${repository}${isGithub ? '' : '/-'}/tree`;
            if (!config.branch) return { repository };
            const branch = `${tree}/${encodeURIComponent(config.branch)}`;
            return {
                repository,
                branch,
                folder: withPath(branch, config.project_sub_path),
            };
        }
        case DbtProjectType.BITBUCKET: {
            const host = hostOf(config.host_domain, 'bitbucket.org');
            if (!config.repository || host !== 'bitbucket.org') return null;
            const repository = `https://${host}/${encodePath(config.repository)}`;
            if (!config.branch) return { repository };
            const branch = `${repository}/src/${encodeURIComponent(config.branch)}`;
            return {
                repository,
                branch,
                folder: withPath(branch, config.project_sub_path),
            };
        }
        case DbtProjectType.AZURE_DEVOPS: {
            if (!config.organization || !config.project || !config.repository) {
                return null;
            }
            const repository = `https://dev.azure.com/${encodeURIComponent(config.organization)}/${encodeURIComponent(config.project)}/_git/${encodeURIComponent(config.repository)}`;
            if (!config.branch) return { repository };
            const version = `version=GB${encodeURIComponent(config.branch)}`;
            const path = encodePath(config.project_sub_path ?? '');
            return {
                repository,
                branch: `${repository}?${version}`,
                folder: `${repository}?path=${encodeURIComponent(`/${path}`)}&${version}`,
            };
        }
        case DbtProjectType.DBT:
        case DbtProjectType.DBT_CLOUD_IDE:
        case DbtProjectType.NONE:
        case DbtProjectType.MANIFEST:
            return null;
        default:
            return null;
    }
};
