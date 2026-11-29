// Shared with e2e: keep it free of imports beyond node built-ins.
import { randomUUID } from 'crypto';

/**
 * Generate a globally unique name for test resources to prevent
 * collisions when test files run in parallel.
 */
export function uniqueName(base: string): string {
    return `${base} [${randomUUID().slice(0, 8)}]`;
}

const TEST_CONTENT_PREFIX = 'api-test';

/**
 * A unique name for a space, dashboard or role in the seed project or org.
 * vitest.global-setup.ts deletes what still has one before and after a run.
 */
export function testContentName(base: string): string {
    return uniqueName(`${TEST_CONTENT_PREFIX} ${base}`);
}

export const isTestContentName = (name: string): boolean =>
    name.startsWith(`${TEST_CONTENT_PREFIX} `) && /\[[0-9a-f]{8}\]$/.test(name);
