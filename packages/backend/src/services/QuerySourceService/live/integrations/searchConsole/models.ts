import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    type LiveDefaultModel,
    type LiveModels,
} from '../../sdk';
import { SEARCH_CONSOLE_TABLES } from './catalog';

const SEARCH_CONSOLE_PERFORMANCE_MODEL: LiveDefaultModel = {
    name: 'performance',
    table: 'performance',
    label: 'Search performance',
    description:
        'Google Search clicks, impressions, click-through rate and average position for one Search Console site. Dates are in Pacific Time.',
    aiHint: 'Without a Date filter the query reads the last 28 days; the last two or three days are incomplete. Search type defaults to web; filter it to exactly one of web, image, video or news. Search appearance can only be used on its own, with no other dimension (filtering by other dimensions is fine). Google hides rare queries for privacy, so totals by Query are lower than site totals. Splitting or filtering by Page counts impressions per page, so totals by page can exceed site totals. CTR and Average position are not additive.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'Day of the search, in Pacific Time.',
            aiHint: 'Without a date filter the query reads the last 28 days. The last two or three days are incomplete.',
        },
        {
            column: 'query',
            label: 'Query',
            description: 'What people searched for on Google.',
            aiHint: 'Google hides rare queries for privacy, so totals by query are lower than site totals.',
        },
        {
            column: 'page',
            label: 'Page',
            description: 'URL of the page shown in the search result.',
            aiHint: 'Splitting or filtering by page counts impressions per page, so a result showing two of your pages counts twice.',
        },
        {
            column: 'country',
            label: 'Country',
            description:
                'Country of the searcher, as a three-letter code such as USA.',
        },
        {
            column: 'device',
            label: 'Device',
            description:
                'Device the search was made on: DESKTOP, MOBILE or TABLET.',
        },
        {
            column: 'search_appearance',
            label: 'Search appearance',
            description:
                'Search result feature the site appeared with, such as product snippets or videos.',
            aiHint: "Values are Google's codes, such as PRODUCT_SNIPPETS, VIDEO or AMP_BLUE_LINK. Usable only on its own, with no other selected dimension.",
        },
        {
            column: 'search_type',
            label: 'Search type',
            description:
                'Which Google results the numbers come from: web, image, video or news.',
            aiHint: 'Filter it to one type; without a filter it reads web.',
        },
    ],
    metrics: [
        {
            column: 'clicks',
            label: 'Clicks',
            type: MetricType.SUM,
            description:
                'Number of clicks from Google Search results to the site.',
        },
        {
            column: 'impressions',
            label: 'Impressions',
            type: MetricType.SUM,
            description:
                'Number of times a link to the site appeared in search results.',
        },
        {
            column: 'ctr',
            label: 'Click-through rate',
            type: MetricType.NUMBER,
            description: 'Clicks as a share of impressions.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '0.00%',
        },
        {
            column: 'position',
            label: 'Average position',
            type: MetricType.AVERAGE,
            description:
                'Average top position of the site in search results, where 1 is the top.',
            aiHint: 'Weighted by impressions; never sum it.',
            format: '0.0',
        },
    ],
};

export const SEARCH_CONSOLE_MODELS = [
    SEARCH_CONSOLE_PERFORMANCE_MODEL,
] as const;

export const [SEARCH_CONSOLE_PERFORMANCE_EXPLORE] = buildLiveExploreDefinitions(
    { tables: SEARCH_CONSOLE_TABLES },
    SEARCH_CONSOLE_MODELS,
);

export const SEARCH_CONSOLE_EXPLORES = [
    SEARCH_CONSOLE_PERFORMANCE_EXPLORE,
] as const;

export const searchConsoleModels: LiveModels = {
    declared: SEARCH_CONSOLE_MODELS,
};
