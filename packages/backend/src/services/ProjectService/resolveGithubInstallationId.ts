import { DbtProjectConfig, DbtProjectType } from '@lightdash/common';

/**
 * Returns a GitHub App connection with its `installation_id` set to the
 * organization's current installation, or cleared when it has none.
 *
 * The App mints a token for any of its installations, so a project-supplied id
 * would let one organization clone another's repositories. The org-level
 * `github_app_installations` row is the only trusted source; it also replaces
 * ids left stale by an uninstall and reinstall of the App.
 *
 * Pure: callers fetch the current installation id and pass it in.
 */
export const applyCurrentGithubInstallationId = (
    dbtConnection: DbtProjectConfig,
    currentInstallationId: string | undefined,
): DbtProjectConfig => {
    if (
        dbtConnection.type === DbtProjectType.GITHUB &&
        dbtConnection.authorization_method === 'installation_id' &&
        currentInstallationId !== dbtConnection.installation_id
    ) {
        return {
            ...dbtConnection,
            installation_id: currentInstallationId,
        };
    }
    return dbtConnection;
};
