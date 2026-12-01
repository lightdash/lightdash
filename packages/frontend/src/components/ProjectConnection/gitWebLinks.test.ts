import { DbtProjectType, type DbtProjectConfig } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { gitWebLinks } from './gitWebLinks';

const config = (value: Record<string, unknown>) =>
    value as unknown as DbtProjectConfig;

describe('gitWebLinks', () => {
    it('links a GitHub repository, branch and folder', () => {
        expect(
            gitWebLinks(
                config({
                    type: DbtProjectType.GITHUB,
                    repository: 'lightdash/lightdash',
                    branch: 'main',
                    project_sub_path: '/examples/jaffle shop',
                }),
            ),
        ).toEqual({
            repository: 'https://github.com/lightdash/lightdash',
            branch: 'https://github.com/lightdash/lightdash/tree/main',
            folder: 'https://github.com/lightdash/lightdash/tree/main/examples/jaffle%20shop',
        });
    });

    it('uses the saved host for GitHub Enterprise and self-hosted GitLab', () => {
        expect(
            gitWebLinks(
                config({
                    type: DbtProjectType.GITHUB,
                    repository: 'data/dbt',
                    branch: 'prod',
                    project_sub_path: '/',
                    host_domain: 'https://github.acme.internal/',
                }),
            ),
        ).toEqual({
            repository: 'https://github.acme.internal/data/dbt',
            branch: 'https://github.acme.internal/data/dbt/tree/prod',
            folder: 'https://github.acme.internal/data/dbt/tree/prod',
        });
        expect(
            gitWebLinks(
                config({
                    type: DbtProjectType.GITLAB,
                    repository: 'data/dbt',
                    branch: 'main',
                    project_sub_path: 'models',
                    host_domain: 'gitlab.acme.internal',
                }),
            )?.folder,
        ).toBe('https://gitlab.acme.internal/data/dbt/-/tree/main/models');
    });

    it('links Bitbucket Cloud and leaves self-hosted Bitbucket unlinked', () => {
        expect(
            gitWebLinks(
                config({
                    type: DbtProjectType.BITBUCKET,
                    repository: 'team/dbt',
                    branch: 'main',
                    project_sub_path: '/dbt',
                }),
            )?.folder,
        ).toBe('https://bitbucket.org/team/dbt/src/main/dbt');
        expect(
            gitWebLinks(
                config({
                    type: DbtProjectType.BITBUCKET,
                    repository: 'team/dbt',
                    branch: 'main',
                    host_domain: 'bitbucket.acme.internal',
                }),
            ),
        ).toBeNull();
    });

    it('links an Azure DevOps repository at its branch and folder', () => {
        expect(
            gitWebLinks(
                config({
                    type: DbtProjectType.AZURE_DEVOPS,
                    organization: 'acme',
                    project: 'data',
                    repository: 'dbt',
                    branch: 'main',
                    project_sub_path: '/models',
                }),
            ),
        ).toEqual({
            repository: 'https://dev.azure.com/acme/data/_git/dbt',
            branch: 'https://dev.azure.com/acme/data/_git/dbt?version=GBmain',
            folder: 'https://dev.azure.com/acme/data/_git/dbt?path=%2Fmodels&version=GBmain',
        });
    });

    it('has no links for sources outside git', () => {
        expect(
            gitWebLinks(config({ type: DbtProjectType.DBT_CLOUD_IDE })),
        ).toBeNull();
        expect(gitWebLinks(undefined)).toBeNull();
    });
});
