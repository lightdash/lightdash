/** `Retry-After` as seconds from now: a number of seconds, or an HTTP date. */
export const parseRetryAfterSeconds = (
    value: string | undefined,
    now: Date,
): number | null => {
    if (!value) return null;
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
    const date = Date.parse(trimmed);
    return Number.isNaN(date)
        ? null
        : Math.max(0, Math.ceil((date - now.getTime()) / 1_000));
};
