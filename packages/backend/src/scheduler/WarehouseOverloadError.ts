import { getErrorMessage } from '@lightdash/common';

// Server-wide limits only: a query over its own limit ("(for query)") fails the same way on retry.
const WAREHOUSE_OVERLOAD_PATTERNS = [
    /(?:memory limit \((?:total|for user)\)|\((?:total|for user)\) memory limit) exceeded/i,
    /OvercommitTracker/,
    /too many simultaneous queries/i,
];

export const isWarehouseOverloadError = (error: unknown): boolean => {
    const message = getErrorMessage(error);
    return WAREHOUSE_OVERLOAD_PATTERNS.some((pattern) => pattern.test(message));
};
