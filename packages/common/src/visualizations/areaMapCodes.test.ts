import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { US_STATE_CODES, WORLD_ISO3_CODES } from './areaMapCodes';

const geojsonDir = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../frontend/public/geojson',
);

const codesFrom = (fileName: string, property: string): string[] => {
    const data = JSON.parse(
        readFileSync(resolve(geojsonDir, fileName), 'utf8'),
    ) as {
        features?: Array<{ properties?: Record<string, unknown> }>;
    };
    const codes = new Set<string>();
    for (const feature of data.features ?? []) {
        const value = feature.properties?.[property];
        if (typeof value === 'string' || typeof value === 'number') {
            const text = String(value).trim();
            if (/^[A-Za-z]{2,3}$/.test(text)) codes.add(text.toUpperCase());
        }
    }
    return [...codes].sort();
};

describe('area map join keys', () => {
    it('matches the world GeoJSON property ISO3166-1-Alpha-3', () => {
        expect([...WORLD_ISO3_CODES].sort()).toEqual(
            codesFrom('countries.geojson', 'ISO3166-1-Alpha-3'),
        );
    });

    it('matches the US GeoJSON property code', () => {
        expect([...US_STATE_CODES].sort()).toEqual(
            codesFrom('us-states.geojson', 'code'),
        );
    });
});
