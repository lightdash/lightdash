import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    type LiveDefaultModel,
    type LiveModels,
} from '../../sdk';
import { SENTRY_TABLES } from './catalog';

/**
 * Error events, grouped by Sentry. No field holds a user identifier: Users
 * affected is a count, and events are never listed one by one. Sentry's
 * totals can't be filtered on.
 */
const SENTRY_ERRORS_MODEL: LiveDefaultModel = {
    name: 'errors',
    table: 'errors',
    label: 'Errors',
    description:
        'This explore counts the error and crash events of one Sentry organization by project, release, issue and day. Dates are in UTC.',
    aiHint: 'Sentry groups and counts the events live. A query reads at most 999 groups. Without a Date filter, the query reads the last 30 full days. Sentry keeps 90 days. Issues and Users affected are distinct counts, so do not sum them across rows. To count issues by release, select Release and Issues. To read one app, filter Project.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'This is the day of the events, in UTC.',
            aiHint: 'Without a Date filter, the query reads the last 30 full days.',
        },
        {
            column: 'project',
            label: 'Project',
            description:
                'This is the slug of the Sentry project that the event belongs to. A project is an app or a service.',
        },
        {
            column: 'release',
            label: 'Release',
            description: 'This is the release of the app that sent the events.',
            aiHint: 'The app sends this release name, and it is often the app version. Join it to the app version in other data.',
        },
        {
            column: 'environment',
            label: 'Environment',
            description:
                'This is the environment that the event came from. An example is production.',
        },
        {
            column: 'level',
            label: 'Level',
            description:
                'This is the severity of the events. The values are fatal, error, warning, info and debug.',
        },
        {
            column: 'issue',
            label: 'Issue',
            description:
                'This is the short ID of the issue that Sentry put the events in. An example is MOBILE-1A.',
        },
        {
            column: 'title',
            label: 'Title',
            description:
                'This is the title of the events. It is usually the error type and the message.',
            aiHint: 'A filter matches a part of the title.',
        },
        {
            column: 'error_type',
            label: 'Error type',
            description:
                'This is the type of the error or exception. An example is EXC_BAD_ACCESS.',
        },
        {
            column: 'unhandled',
            label: 'Unhandled',
            description:
                'This says whether the app failed to handle the error. A crash is an unhandled error.',
        },
        {
            column: 'platform',
            label: 'Platform',
            description:
                'This is the platform of the app that sent the events. Examples are cocoa, java and javascript.',
        },
        {
            column: 'os_name',
            label: 'Operating system',
            description:
                'This is the name of the operating system. Examples are iOS and Android.',
        },
        {
            column: 'device_family',
            label: 'Device family',
            description:
                'This is the family of the device. Examples are iOS and Pixel.',
        },
    ],
    metrics: [
        {
            column: 'events',
            label: 'Events',
            type: MetricType.COUNT,
            description: 'This is the number of error events.',
        },
        {
            column: 'issues',
            label: 'Issues',
            type: MetricType.COUNT_DISTINCT,
            description:
                'This is the number of distinct issues that the events belong to.',
            aiHint: 'This is a distinct count. A sum of rows counts an issue one time for each row.',
        },
        {
            column: 'users_affected',
            label: 'Users affected',
            type: MetricType.COUNT_DISTINCT,
            description:
                'This is the number of distinct users who had one or more of the events.',
            aiHint: 'This is a distinct count. A sum of rows counts a user one time for each row.',
        },
    ],
};

/**
 * One row per issue. The assignee and the people who saw or commented on
 * an issue are left out. So is the culprit, which an app can set to any
 * text, such as a path with an account in it.
 */
const SENTRY_ISSUES_MODEL: LiveDefaultModel = {
    name: 'issues',
    table: 'issues',
    label: 'Issues',
    description:
        'This explore lists the issues of one Sentry organization that had events in the last 90 days, one row for each issue. An issue is a group of errors or crashes. Dates are in UTC.',
    aiHint: 'Sentry issue search answers live, one row for each issue. A query reads at most 999 issues. This explore has no metrics. To count issues by release, project or day, use the Errors explore. Events and Users are totals for the last 90 days. To list the issues with events in a release, filter Release. To list new issues, filter First seen. A Title filter takes one value.',
    dimensions: [
        {
            column: 'short_id',
            label: 'Issue',
            description:
                'This is the short ID of the issue. An example is MOBILE-1A.',
        },
        {
            column: 'title',
            label: 'Title',
            description:
                'This is the title of the issue. It is usually the error type and the message.',
            aiHint: 'A filter matches a part of the title.',
        },
        {
            column: 'level',
            label: 'Level',
            description:
                'This is the severity of the issue. The values are fatal, error, warning, info and debug.',
        },
        {
            column: 'status',
            label: 'Status',
            description:
                'This is the status of the issue. The values are unresolved, resolved and ignored.',
            aiHint: 'Sentry shows an ignored issue as archived. Filter by unresolved, resolved or ignored.',
        },
        {
            column: 'substatus',
            label: 'Substatus',
            description:
                'This says why the issue has its status. Examples are new, ongoing, escalating and regressed.',
        },
        {
            column: 'priority',
            label: 'Priority',
            description:
                'This is the priority that Sentry gave the issue. The values are high, medium and low.',
        },
        {
            column: 'project',
            label: 'Project',
            description:
                'This is the slug of the Sentry project that the issue belongs to. A project is an app or a service.',
        },
        {
            column: 'environment',
            label: 'Environment',
            description:
                'These are the environments that the issue had events in. An example is production.',
            aiHint: 'Use this field as a filter only. The filter keeps the issues with events in the environment. The column is empty when selected.',
        },
        {
            column: 'release',
            label: 'Release',
            description: 'These are the releases that the issue had events in.',
            aiHint: 'Use this field as a filter only. The filter keeps the issues with events in the release. The column is empty when selected.',
        },
        {
            column: 'platform',
            label: 'Platform',
            description:
                'This is the platform of the app that sent the events. Examples are cocoa, java and javascript.',
        },
        {
            column: 'category',
            label: 'Category',
            description:
                'This is the kind of issue. Examples are error, performance and feedback.',
        },
        {
            column: 'unhandled',
            label: 'Unhandled',
            description:
                'This says whether the issue has an error that the app failed to handle. A crash is an unhandled error.',
        },
        {
            column: 'first_seen',
            label: 'First seen',
            description:
                'This is the day of the first event of the issue, in UTC.',
        },
        {
            column: 'last_seen',
            label: 'Last seen',
            description:
                'This is the day of the latest event of the issue, in UTC.',
        },
        {
            column: 'events',
            label: 'Events',
            description:
                'This is the number of events of the issue in the last 90 days.',
        },
        {
            column: 'users',
            label: 'Users',
            description:
                'This is the number of distinct users that the issue affected in the last 90 days.',
        },
        {
            column: 'url',
            label: 'URL',
            description: 'This is the link to the issue in Sentry.',
        },
    ],
    metrics: [],
};

/** Release health: sessions and crash-free rates, as Sentry totals them. */
const SENTRY_SESSIONS_MODEL: LiveDefaultModel = {
    name: 'sessions',
    table: 'sessions',
    label: 'Sessions',
    description:
        'This explore reads release health from one Sentry organization. It gives sessions, users and crash-free rates by project, release, environment and day. Dates are in UTC.',
    aiHint: 'Sentry release health answers live. Without a Date filter, the query reads the last 30 full days. Sentry keeps 90 days. Crash-free rates and Users are not additive, so select them at the grain you need, for example by Release. A day or a group with no sessions returns no row. Only a project whose app reports sessions has data. To read one app, filter Project.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'This is the day of the sessions, in UTC.',
            aiHint: 'Without a Date filter, the query reads the last 30 full days.',
        },
        {
            column: 'project',
            label: 'Project',
            description:
                'This is the slug of the Sentry project that the session belongs to. A project is an app or a service.',
        },
        {
            column: 'release',
            label: 'Release',
            description:
                'This is the release of the app that the sessions ran on.',
            aiHint: 'The app sends this release name, and it is often the app version. Join it to the app version in other data.',
        },
        {
            column: 'environment',
            label: 'Environment',
            description:
                'This is the environment that the session came from. An example is production.',
        },
        {
            column: 'session_status',
            label: 'Session status',
            description:
                'This says how the sessions ended. The values are healthy, errored, unhandled, crashed and abnormal.',
            aiHint: 'Select it alone or with Date. A crash-free rate already compares the statuses, so do not select a rate with it. Filter Release, Project or Environment, and do not select them with it.',
        },
    ],
    metrics: [
        {
            column: 'sessions',
            label: 'Sessions',
            type: MetricType.SUM,
            description: 'This is the number of sessions.',
        },
        {
            column: 'users',
            label: 'Users',
            type: MetricType.COUNT_DISTINCT,
            description:
                'This is the number of distinct users with one or more sessions.',
            aiHint: 'This is a distinct count. A sum of rows counts a user one time for each row.',
        },
        {
            column: 'crash_free_sessions',
            label: 'Crash-free sessions',
            type: MetricType.NUMBER,
            format: '0.00%',
            description:
                'This is the share of sessions that did not end in a crash.',
            aiHint: 'This is a rate, and it is not additive. Do not sum or average it across rows. Select it at the grain you need.',
        },
        {
            column: 'crash_free_users',
            label: 'Crash-free users',
            type: MetricType.NUMBER,
            format: '0.00%',
            description: 'This is the share of users who had no crash.',
            aiHint: 'This is a rate, and it is not additive. Do not sum or average it across rows. Select it at the grain you need.',
        },
    ],
};

export const SENTRY_MODELS = [
    SENTRY_ERRORS_MODEL,
    SENTRY_ISSUES_MODEL,
    SENTRY_SESSIONS_MODEL,
] as const;

export const [
    SENTRY_ERRORS_EXPLORE,
    SENTRY_ISSUES_EXPLORE,
    SENTRY_SESSIONS_EXPLORE,
] = buildLiveExploreDefinitions({ tables: SENTRY_TABLES }, SENTRY_MODELS);

export const SENTRY_EXPLORES = [
    SENTRY_ERRORS_EXPLORE,
    SENTRY_ISSUES_EXPLORE,
    SENTRY_SESSIONS_EXPLORE,
] as const;

export const sentryModels: LiveModels = { declared: [...SENTRY_MODELS] };
