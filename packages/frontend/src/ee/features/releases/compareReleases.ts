import {
    type PrivateRelease,
    type PrivateReleaseChange,
} from '@lightdash/common';

// A rolling build follows its numbered base. The SHA identifies it but has no ordering.
const versionOrder = new Intl.Collator('en', { numeric: true });
const versionNumber = (version: string) => version.split('.g')[0];

export const getNewerReleases = (
    releases: PrivateRelease[],
    installedVersion: string | null,
): PrivateRelease[] => {
    if (!installedVersion) return releases;
    const installedIndex = releases.findIndex(
        (r) => r.version === installedVersion,
    );
    if (installedIndex >= 0) return releases.slice(0, installedIndex);

    const installed = versionNumber(installedVersion);
    return releases.filter(
        (r) => versionOrder.compare(versionNumber(r.version), installed) > 0,
    );
};

export const canCompareRelease = (
    newer: PrivateRelease[],
    installedVersion: string | null,
    index: number,
): boolean => {
    const release = newer[index];
    if (
        !installedVersion ||
        !release?.previousVersion ||
        release.changes === null
    )
        return false;
    return (
        release.previousVersion === installedVersion ||
        newer.some((r, i) => i > index && r.version === release.previousVersion)
    );
};

export const compareReleases = (
    releases: PrivateRelease[],
    installedVersion: string | null,
    target: PrivateRelease,
): { fromVersion: string; changes: PrivateReleaseChange[] } | null => {
    const newer = getNewerReleases(releases, installedVersion);
    let index = newer.findIndex((r) => r.version === target.version);
    let fromVersion: string | null = null;
    const changes = new Map<string, PrivateReleaseChange>();
    while (canCompareRelease(newer, installedVersion, index)) {
        const release = newer[index];
        for (const change of release.changes ?? []) {
            const existing = changes.get(change.commit);
            if (
                !existing ||
                change.risk === 'flagged' ||
                (existing.risk === 'not_flagged' && change.risk === 'unknown')
            ) {
                changes.set(change.commit, change);
            }
        }
        fromVersion = release.previousVersion;
        if (fromVersion === installedVersion) break;
        index = newer.findIndex((r) => r.version === fromVersion);
    }
    return fromVersion
        ? { fromVersion, changes: Array.from(changes.values()) }
        : null;
};
