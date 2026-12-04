import { describe, expect, it } from 'vitest';
import {
    getSearchResultsCount,
    MAX_SEARCH_LOG_QUERY_LENGTH,
    normalizeSearchQuery,
    type SearchResults,
} from './search';

describe('search helpers', () => {
    it('normalizes whitespace, casing, and length', () => {
        expect(normalizeSearchQuery('  Revenue   By\n\tRegion  ')).toBe(
            'revenue by region',
        );
        expect(normalizeSearchQuery('   ')).toBe('');
        expect(
            normalizeSearchQuery('a'.repeat(MAX_SEARCH_LOG_QUERY_LENGTH + 25)),
        ).toHaveLength(MAX_SEARCH_LOG_QUERY_LENGTH);
    });

    it('counts total results across every search result bucket', () => {
        const results: SearchResults = {
            spaces: [{} as SearchResults['spaces'][number]],
            dashboards: [{} as SearchResults['dashboards'][number]],
            savedCharts: [
                {} as SearchResults['savedCharts'][number],
                {} as SearchResults['savedCharts'][number],
            ],
            sqlCharts: [],
            tables: [{} as SearchResults['tables'][number]],
            fields: [],
            pages: [],
            dashboardTabs: [{} as SearchResults['dashboardTabs'][number]],
            dataApps: [],
            documents: [],
            composerCharts: [{} as SearchResults['composerCharts'][number]],
        };

        expect(getSearchResultsCount(results)).toBe(7);
    });
});
