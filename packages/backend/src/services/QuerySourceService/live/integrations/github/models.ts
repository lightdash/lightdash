import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    type LiveDefaultModel,
    type LiveModels,
} from '../../sdk';
import { GITHUB_TABLES } from './catalog';

const COUNT_AI_HINT =
    "Alone, it is GitHub search's total for the filters (one call, any size); split by dimensions, it counts the rows read, at most 1,000.";

const GITHUB_PULL_REQUESTS_MODEL: LiveDefaultModel = {
    name: 'pull_requests',
    table: 'pull_requests',
    label: 'Pull requests',
    description: 'Pull requests in one GitHub repository.',
    aiHint: "Read live from GitHub search. Count alone is GitHub's total for the filters; split by dimensions, it counts the pull requests read. A query reads at most 1,000 pull requests. Text filters match whole words. Dates are UTC days. For time to merge, list merged pull requests with Created time and Merged time, then compute the duration and any grouping in composer.",
    dimensions: [
        {
            column: 'number',
            label: 'Number',
            description: 'The pull request number in the repository.',
        },
        {
            column: 'title',
            label: 'Title',
            description: 'Title of the pull request.',
            aiHint: 'Text filters match whole words only (GitHub search).',
        },
        {
            column: 'url',
            label: 'URL',
            description: 'Link to the pull request on GitHub.',
        },
        {
            column: 'author',
            label: 'Author',
            description:
                'GitHub username of the person who opened the pull request.',
        },
        {
            column: 'assignee',
            label: 'Assignee',
            description:
                'GitHub username of the first person assigned to the pull request.',
            aiHint: 'Only the first assignee is shown; filtering by it matches any assignee.',
        },
        {
            column: 'labels',
            label: 'Labels',
            description: 'Labels on the pull request, separated by commas.',
            aiHint: '"Is" keeps pull requests that have the label.',
        },
        {
            column: 'comments',
            label: 'Comments',
            description: 'Number of comments.',
        },
        {
            column: 'created_at',
            label: 'Created',
            description: 'Day the pull request was opened, in UTC.',
        },
        {
            column: 'updated_at',
            label: 'Updated',
            description: 'Day the pull request last changed, in UTC.',
        },
        {
            column: 'closed_at',
            label: 'Closed',
            description: 'Day the pull request was closed, in UTC.',
        },
        {
            column: 'created_time',
            label: 'Created time',
            description: 'When the pull request was opened, in UTC.',
        },
        {
            column: 'updated_time',
            label: 'Updated time',
            description: 'When the pull request last changed, in UTC.',
        },
        {
            column: 'closed_time',
            label: 'Closed time',
            description: 'When the pull request was closed, in UTC.',
        },
        {
            column: 'search',
            label: 'Search text',
            description: 'Words to look for in the title or description.',
            aiHint: 'Filter only: matches whole words. Empty when selected.',
        },
        {
            column: 'state',
            label: 'State',
            description:
                'Whether the pull request is open, merged, or closed without merging.',
            aiHint: 'Filter with equals only.',
        },
        {
            column: 'draft',
            label: 'Draft',
            description: 'Whether the pull request is a draft.',
        },
        {
            column: 'merged_at',
            label: 'Merged',
            description: 'Day the pull request was merged, in UTC.',
        },
        {
            column: 'merged_time',
            label: 'Merged time',
            description: 'When the pull request was merged, in UTC.',
        },
    ],
    metrics: [
        {
            name: 'count',
            column: 'total_count',
            label: 'Count',
            type: MetricType.COUNT,
            description: 'Number of pull requests that match the filters.',
            aiHint: COUNT_AI_HINT,
        },
    ],
};

const GITHUB_ISSUES_MODEL: LiveDefaultModel = {
    name: 'issues',
    table: 'issues',
    label: 'Issues',
    description:
        'Issues in one GitHub repository, not including pull requests.',
    aiHint: "Read live from GitHub search. Count alone is GitHub's total for the filters; split by dimensions, it counts the issues read. A query reads at most 1,000 issues. Text filters match whole words. Dates are UTC days.",
    dimensions: [
        {
            column: 'number',
            label: 'Number',
            description: 'The issue number in the repository.',
        },
        {
            column: 'title',
            label: 'Title',
            description: 'Title of the issue.',
            aiHint: 'Text filters match whole words only (GitHub search).',
        },
        {
            column: 'url',
            label: 'URL',
            description: 'Link to the issue on GitHub.',
        },
        {
            column: 'author',
            label: 'Author',
            description: 'GitHub username of the person who opened the issue.',
        },
        {
            column: 'assignee',
            label: 'Assignee',
            description:
                'GitHub username of the first person assigned to the issue.',
            aiHint: 'Only the first assignee is shown; filtering by it matches any assignee.',
        },
        {
            column: 'labels',
            label: 'Labels',
            description: 'Labels on the issue, separated by commas.',
            aiHint: '"Is" keeps issues that have the label.',
        },
        {
            column: 'comments',
            label: 'Comments',
            description: 'Number of comments.',
        },
        {
            column: 'created_at',
            label: 'Created',
            description: 'Day the issue was opened, in UTC.',
        },
        {
            column: 'updated_at',
            label: 'Updated',
            description: 'Day the issue last changed, in UTC.',
        },
        {
            column: 'closed_at',
            label: 'Closed',
            description: 'Day the issue was closed, in UTC.',
        },
        {
            column: 'created_time',
            label: 'Created time',
            description: 'When the issue was opened, in UTC.',
        },
        {
            column: 'updated_time',
            label: 'Updated time',
            description: 'When the issue last changed, in UTC.',
        },
        {
            column: 'closed_time',
            label: 'Closed time',
            description: 'When the issue was closed, in UTC.',
        },
        {
            column: 'search',
            label: 'Search text',
            description: 'Words to look for in the title or description.',
            aiHint: 'Filter only: matches whole words. Empty when selected.',
        },
        {
            column: 'state',
            label: 'State',
            description: 'Whether the issue is open or closed.',
            aiHint: 'Filter with equals only.',
        },
        {
            column: 'state_reason',
            label: 'State reason',
            description:
                'Why a closed issue was closed: completed, not_planned, duplicate or reopened.',
        },
    ],
    metrics: [
        {
            name: 'count',
            column: 'total_count',
            label: 'Count',
            type: MetricType.COUNT,
            description: 'Number of issues that match the filters.',
            aiHint: COUNT_AI_HINT,
        },
    ],
};

const GITHUB_CONTRIBUTORS_MODEL: LiveDefaultModel = {
    name: 'contributors',
    table: 'contributors',
    label: 'Contributors',
    description:
        "Weekly commits, lines added and lines deleted per author on the repository's default branch.",
    aiHint: "From GitHub's contributor statistics: covers only the top 100 contributors, weeks start on Sunday (UTC), and Lines added and Lines deleted are 0 for repositories with 10,000 or more commits. Without a Week filter it returns the full history; filter Week to choose the weeks. GitHub may compute statistics in the background on first request.",
    dimensions: [
        {
            column: 'author',
            label: 'Author',
            description: 'GitHub username of the commit author.',
        },
        {
            column: 'week',
            label: 'Week',
            description: 'Week of the commits, shown as its Sunday, in UTC.',
        },
    ],
    metrics: [
        {
            column: 'commits',
            label: 'Commits',
            type: MetricType.NUMBER,
            description: 'Number of commits on the default branch.',
        },
        {
            column: 'additions',
            label: 'Lines added',
            type: MetricType.NUMBER,
            description: 'Number of lines added.',
            aiHint: 'GitHub reports 0 for repositories with 10,000 or more commits.',
        },
        {
            column: 'deletions',
            label: 'Lines deleted',
            type: MetricType.NUMBER,
            description: 'Number of lines deleted.',
            aiHint: 'GitHub reports 0 for repositories with 10,000 or more commits.',
        },
    ],
};

export const GITHUB_MODELS = [
    GITHUB_PULL_REQUESTS_MODEL,
    GITHUB_ISSUES_MODEL,
    GITHUB_CONTRIBUTORS_MODEL,
];

export const GITHUB_EXPLORES = buildLiveExploreDefinitions(
    { tables: GITHUB_TABLES },
    GITHUB_MODELS,
);

export const [
    GITHUB_PULL_REQUESTS_EXPLORE,
    GITHUB_ISSUES_EXPLORE,
    GITHUB_CONTRIBUTORS_EXPLORE,
] = GITHUB_EXPLORES;

export const githubModels: LiveModels = { declared: [...GITHUB_MODELS] };
