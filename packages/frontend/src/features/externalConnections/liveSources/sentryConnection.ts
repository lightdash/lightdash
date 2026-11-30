import {
    ApiConnectorType,
    getSentryPaths,
    isSentrySlug,
    SENTRY_MAX_PROJECTS,
    SENTRY_ORIGIN,
} from '@lightdash/common';
import { type TokenLiveSourceForm } from './tokenLiveSource';

// organization/project,project: a token reads every project of its
// organization, so the source names the ones it may read
const splitTarget = (target: string) => {
    const [organizationSlug = '', projects = ''] = target.split('/');
    return {
        organizationSlug,
        projectSlugs: projects.split(',').filter(Boolean),
    };
};

// A pasted Sentry URL gives its slug: acme.sentry.io or
// sentry.io/organizations/acme. A slash would spill into the projects.
const toOrganizationSlug = (value: string) => {
    const fromUrl =
        value.match(/([\w-]+)\.sentry\.io/i)?.[1] ??
        value.match(/organizations\/([\w-]+)/i)?.[1];
    return fromUrl ?? value.replaceAll('/', '');
};

export const SENTRY_TOKEN_FORM = {
    origin: SENTRY_ORIGIN,
    account: {
        label: 'Organization and projects',
        description: 'As organization/project,project',
        placeholder: 'acme/mobile-ios,mobile-android',
        invalidMessage:
            'Use the form organization/project. A slug has lowercase letters, digits or dashes, and not digits only. Name each project one time.',
        normalize: (value) => value.toLowerCase().replace(/\s+/g, ''),
        parts: {
            fields: [
                {
                    label: 'Organization',
                    description: 'The slug in your Sentry URL',
                    placeholder: 'acme',
                    kind: 'text',
                    invalidMessage:
                        'A slug has lowercase letters, digits, dashes or underscores',
                    clean: toOrganizationSlug,
                    isValid: (value) =>
                        isSentrySlug(value.trim().toLowerCase()),
                },
                {
                    label: 'Projects',
                    description: 'One or more project slugs',
                    placeholder: 'mobile-ios',
                    kind: 'tags',
                    clean: (value) => value.replaceAll('/', ''),
                    invalidMessage: `Add 1 to ${SENTRY_MAX_PROJECTS} project slugs`,
                    isValid: (value) => {
                        const slugs = value
                            .toLowerCase()
                            .split(',')
                            .filter(Boolean);
                        return (
                            slugs.length > 0 &&
                            slugs.length <= SENTRY_MAX_PROJECTS &&
                            slugs.every(isSentrySlug) &&
                            new Set(slugs).size === slugs.length
                        );
                    },
                },
            ],
            split: (target) => {
                const [organization = '', projects = ''] = target.split('/');
                return [organization, projects];
            },
            join: ([organization, projects]) =>
                organization || projects ? `${organization}/${projects}` : '',
        },
        isValid: (value) => {
            const { organizationSlug, projectSlugs } = splitTarget(value);
            return (
                value.split('/').length === 2 &&
                isSentrySlug(organizationSlug) &&
                projectSlugs.length > 0 &&
                projectSlugs.length <= SENTRY_MAX_PROJECTS &&
                projectSlugs.every(isSentrySlug) &&
                new Set(projectSlugs).size === projectSlugs.length &&
                projectSlugs.join(',') === value.split('/')[1]
            );
        },
    },
    tokenLabel: 'Auth token',
    tokenHint: 'From an internal integration',
    toApiSource: (target) => ({
        connector: ApiConnectorType.SENTRY,
        ...splitTarget(target),
    }),
    getAccountId: ({ apiSource }) =>
        apiSource?.connector === ApiConnectorType.SENTRY
            ? `${apiSource.organizationSlug}/${apiSource.projectSlugs.join(',')}`
            : '',
    getAccess: (target) => ({
        allowedMethods: ['GET'],
        allowedPathPrefixes: Object.values(
            getSentryPaths(splitTarget(target).organizationSlug),
        ),
        allowedContentTypes: ['application/json'],
    }),
    // The server writes the test request itself, for the projects named
    getTestRequest: (target) => ({
        method: 'GET',
        path: getSentryPaths(splitTarget(target).organizationSlug).events,
        query: {},
    }),
} satisfies TokenLiveSourceForm;
