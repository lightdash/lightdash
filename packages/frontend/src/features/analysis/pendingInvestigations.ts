const STORAGE_KEY = 'analysis:pending-investigations';
// Past the longest investigation deadline: a job this old has finished or
// been aborted, and its result arrives with the stored analysis instead.
const MAX_AGE_MS = 15 * 60 * 1000;

type PendingInvestigation = { jobId: string; startedAt: number };
type PendingInvestigations = Record<string, PendingInvestigation>;

const keyOf = (analysisId: string, anomalyId: string) =>
    `${analysisId}:${anomalyId}`;

// Storage can be unavailable (private mode, blocked cookies): resuming is
// best effort, so every failure reads as "nothing pending".
const read = (): PendingInvestigations => {
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : {};
        if (typeof parsed !== 'object' || parsed === null) return {};
        const now = Date.now();
        return Object.fromEntries(
            Object.entries(parsed as PendingInvestigations).filter(
                ([, entry]) =>
                    typeof entry?.jobId === 'string' &&
                    typeof entry?.startedAt === 'number' &&
                    now - entry.startedAt < MAX_AGE_MS,
            ),
        );
    } catch {
        return {};
    }
};

const write = (pending: PendingInvestigations) => {
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
    } catch {
        // Best effort.
    }
};

/** Remembers a queued investigation so a reload can pick it back up. */
export const rememberPendingInvestigation = (
    analysisId: string,
    anomalyId: string,
    jobId: string,
) =>
    write({
        ...read(),
        [keyOf(analysisId, anomalyId)]: { jobId, startedAt: Date.now() },
    });

export const forgetPendingInvestigation = (
    analysisId: string,
    anomalyId: string,
) => {
    const pending = read();
    delete pending[keyOf(analysisId, anomalyId)];
    write(pending);
};

/** Job ids of this analysis's investigations still running, by anomaly id. */
export const pendingInvestigationJobs = (
    analysisId: string,
): Record<string, string> => {
    const prefix = `${analysisId}:`;
    return Object.fromEntries(
        Object.entries(read())
            .filter(([key]) => key.startsWith(prefix))
            .map(([key, entry]) => [key.slice(prefix.length), entry.jobId]),
    );
};
