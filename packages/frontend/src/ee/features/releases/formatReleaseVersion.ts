export const formatReleaseVersion = (version: string) =>
    version.replace(/-[a-z]+\.[a-z]+\.(\d+)\.g[0-9a-f]{12}$/, ' (build $1)');
