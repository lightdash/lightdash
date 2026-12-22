import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sanitizeDuckdbError } from './sanitizeDuckdbError';

describe('sanitizeDuckdbError', () => {
    it('redacts staged result paths, including host and process details', () => {
        const staged = join(
            tmpdir(),
            'composer-results-private-host_123-random',
            '0',
        );
        expect(
            sanitizeDuckdbError(
                `Permission Error: Cannot access file "${staged}"`,
            ),
        ).toBe('Permission Error: Cannot access file "[external source data]"');
    });

    it('redacts deleted pre-aggregate objects from native HTTP errors', () => {
        expect(
            sanitizeDuckdbError(
                "HTTP GET error reading 'https://storage.example.test/pre-aggregates/project/deleted.jsonl' (HTTP 404)",
            ),
        ).toBe("HTTP GET error reading '[external source data]' (HTTP 404)");
    });

    it('redacts every occurrence from a native 404 and its SQL excerpt', () => {
        const locator =
            's3://canary-bucket/external-sources/project/source/v7-revoked.parquet';
        const sanitized = sanitizeDuckdbError(
            `HTTP GET error reading '${locator}' (HTTP 404)\nLINE 1: read_parquet('${locator}')`,
        );
        expect(sanitized).not.toContain('canary-bucket');
        expect(sanitized).not.toContain('v7-revoked.parquet');
        expect(sanitized.match(/\[external source data\]/g)).toHaveLength(2);
    });
});
