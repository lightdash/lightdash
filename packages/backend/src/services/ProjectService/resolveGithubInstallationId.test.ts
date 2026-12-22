import { DbtProjectType, type DbtProjectConfig } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { applyCurrentGithubInstallationId } from './resolveGithubInstallationId';

const appConnection = (
    installationId: string | undefined,
): DbtProjectConfig => ({
    type: DbtProjectType.GITHUB,
    authorization_method: 'installation_id',
    installation_id: installationId,
    repository: 'owner/repo',
    branch: 'main',
    project_sub_path: '/',
});

describe('applyCurrentGithubInstallationId', () => {
    it('replaces a stale id with the org installation', () => {
        expect(
            applyCurrentGithubInstallationId(appConnection('111'), '222'),
        ).toMatchObject({ installation_id: '222' });
    });

    it('clears a project-supplied id when the org has no installation', () => {
        expect(
            applyCurrentGithubInstallationId(appConnection('999'), undefined),
        ).toMatchObject({ installation_id: undefined });
    });

    it('leaves personal access token connections alone', () => {
        const pat: DbtProjectConfig = {
            type: DbtProjectType.GITHUB,
            authorization_method: 'personal_access_token',
            personal_access_token: 'pat',
            installation_id: '999',
            repository: 'owner/repo',
            branch: 'main',
            project_sub_path: '/',
        };
        expect(applyCurrentGithubInstallationId(pat, undefined)).toBe(pat);
    });
});
