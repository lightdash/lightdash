import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    parseReplayExport,
    replaySavedCharts,
} from './replayChartRecommendations';

const fixture = readFileSync(
    resolve(
        dirname(fileURLToPath(import.meta.url)),
        'replayChartRecommendations.fixture.json',
    ),
    'utf8',
);

describe('replaySavedCharts', () => {
    it('replays the first saved version of each chart', () => {
        const { results, summary } = replaySavedCharts(
            parseReplayExport(fixture),
        );

        expect(results).toEqual([
            expect.objectContaining({
                savedQueryUuid: 'chart-line',
                createdAt: '2024-01-02T00:00:00.000Z',
                recommendedType: 'line',
                savedType: 'line',
                match: true,
                dependsOnResultRows: false,
            }),
            expect.objectContaining({
                savedQueryUuid: 'chart-bar',
                recommendedType: 'vertical_bar',
                savedType: 'horizontal_bar',
                match: false,
                dependsOnResultRows: true,
            }),
            expect.objectContaining({
                savedQueryUuid: 'chart-table',
                recommendedType: 'table',
                savedType: 'table',
                match: true,
                dependsOnResultRows: false,
            }),
        ]);
        expect(summary).toEqual({
            charts: 3,
            matches: 2,
            matchRate: 2 / 3,
            unflaggedCharts: 2,
            unflaggedMatches: 2,
            unflaggedMatchRate: 1,
            savedAsTable: 1,
            savedAsTableShare: 1 / 3,
        });
    });
});
