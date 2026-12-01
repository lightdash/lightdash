const COMPILE_FIELDS: Record<string, string> = {
    type: 'warehouse type',
    account: 'account',
    project: 'project',
    catalog: 'catalog',
    database: 'database',
    dbname: 'database',
    dataset: 'dataset',
    schema: 'schema',
};

const normalise = (value: unknown): string =>
    value === undefined || value === null ? '' : String(value).trim();

export const compileAffectingChanges = (
    saved: object | undefined,
    current: object,
): string[] => {
    if (!saved) return [];
    const before = saved as Record<string, unknown>;
    const after = current as Record<string, unknown>;
    const labels = Object.entries(COMPILE_FIELDS)
        .filter(([key]) => key in before || key in after)
        .filter(([key]) => normalise(before[key]) !== normalise(after[key]))
        .map(([, label]) => label);
    return [...new Set(labels)];
};

export const describeChanges = (labels: string[]): string =>
    labels.length <= 1
        ? `the ${labels[0] ?? 'connection'}`
        : `the ${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
