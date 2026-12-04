import {
    ApiConnectorType,
    ATTIO_OBJECTS_PATH,
    getAttioAttributesPath,
    getHubspotPropertiesPath,
    getSalesforceDescribePath,
    HUBSPOT_OWNERS_PATH,
    HUBSPOT_SCHEMAS_PATH,
    SALESFORCE_SOBJECTS_PATH,
    type ExternalConnectionApiSource,
} from '@lightdash/common';
import { getGa4MetadataPath } from '../integrations/ga4/api';
import { getPostHogPropertyDefinitionsPrefix } from '../integrations/postHog/api';
import { OPPORTUNITY_DESCRIBE } from '../integrations/salesforce/salesforce.fixtures';
import { type LiveHttpRequest } from '../types';

/** One live source of every integration, with what its vendor answers a Refresh. */
export const LIVE_SOURCES: {
    name: string;
    apiSource: ExternalConnectionApiSource;
    /** What the vendor answers each discovery call with, by path; `{}` otherwise. */
    answers: Record<string, unknown>;
}[] = [
    {
        name: 'Google Analytics',
        apiSource: { connector: ApiConnectorType.GA4, propertyId: '123' },
        answers: {
            [getGa4MetadataPath('123')]: {
                dimensions: [
                    {
                        apiName: 'customEvent:plan_type',
                        customDefinition: true,
                    },
                    {
                        apiName: 'customUser:accountTier',
                        customDefinition: true,
                    },
                ],
                metrics: [
                    {
                        apiName: 'customEvent:order_value',
                        customDefinition: true,
                    },
                    { apiName: 'keyEvents:sign_up' },
                ],
            },
        },
    },
    {
        name: 'Search Console',
        apiSource: {
            connector: ApiConnectorType.SEARCH_CONSOLE,
            siteUrl: 'sc-domain:example.com',
        },
        answers: {},
    },
    {
        name: 'YouTube Analytics',
        apiSource: {
            connector: ApiConnectorType.YOUTUBE_ANALYTICS,
            channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa',
        },
        answers: {},
    },
    {
        name: 'LinkedIn Ads',
        apiSource: {
            connector: ApiConnectorType.LINKEDIN_ADS,
            adAccountId: '507404993',
        },
        answers: {},
    },
    {
        name: 'PostHog',
        apiSource: { connector: ApiConnectorType.POSTHOG, projectId: '42' },
        answers: {
            [`${getPostHogPropertyDefinitionsPrefix('42')}?type=event`]: {
                next: null,
                results: [{ name: 'plan' }, { name: '$browser' }],
            },
            [`${getPostHogPropertyDefinitionsPrefix('42')}?type=person`]: {
                next: null,
                results: [{ name: 'email' }],
            },
        },
    },
    {
        name: 'Meta Ads',
        apiSource: { connector: ApiConnectorType.META_ADS, adAccountId: '123' },
        answers: {},
    },
    {
        name: 'Google Ads',
        apiSource: {
            connector: ApiConnectorType.GOOGLE_ADS,
            customerId: '1234567890',
            loginCustomerId: null,
        },
        answers: {},
    },
    {
        name: 'GitHub',
        apiSource: {
            connector: ApiConnectorType.GITHUB,
            owner: 'lightdash',
            repo: 'lightdash',
        },
        answers: {},
    },
    {
        name: 'Pylon',
        apiSource: { connector: ApiConnectorType.PYLON },
        answers: {
            // Every object answers with the same custom fields
            '/custom-fields': {
                data: [
                    {
                        slug: 'product_area',
                        label: 'Product area',
                        type: 'multiselect',
                    },
                    { slug: 'chat_widget.os', label: 'OS', type: 'text' },
                ],
            },
        },
    },
    {
        name: 'Sentry',
        apiSource: {
            connector: ApiConnectorType.SENTRY,
            organizationSlug: 'acme',
            projectSlugs: ['mobile-ios'],
        },
        answers: {},
    },
    {
        name: 'Statsig',
        apiSource: { connector: ApiConnectorType.STATSIG },
        answers: {},
    },
    {
        name: 'Attio',
        apiSource: { connector: ApiConnectorType.ATTIO },
        answers: {
            // Custom objects start off, so they build no explore here
            [ATTIO_OBJECTS_PATH]: { data: [] },
            [getAttioAttributesPath('deals')]: {
                data: [
                    { api_slug: 'name', title: 'Deal name', type: 'text' },
                    { api_slug: 'stage', title: 'Stage', type: 'status' },
                    { api_slug: 'value', title: 'Value', type: 'currency' },
                    { api_slug: 'count', title: 'Count', type: 'number' },
                ],
            },
            [getAttioAttributesPath('people')]: {
                data: [
                    {
                        api_slug: 'email_addresses',
                        title: 'Email addresses',
                        type: 'email-address',
                    },
                ],
            },
        },
    },
    {
        name: 'HubSpot',
        apiSource: { connector: ApiConnectorType.HUBSPOT },
        answers: {
            [getHubspotPropertiesPath('deals')]: {
                results: [
                    {
                        name: 'dealname',
                        label: 'Deal Name',
                        type: 'string',
                    },
                    {
                        name: 'dealstage',
                        label: 'Stage',
                        type: 'enumeration',
                    },
                    { name: 'amount', label: 'Amount', type: 'number' },
                    { name: 'count', label: 'Count', type: 'number' },
                ],
            },
            [getHubspotPropertiesPath('contacts')]: {
                results: [{ name: 'email', label: 'Email', type: 'string' }],
            },
            // No owners
            [HUBSPOT_OWNERS_PATH]: { results: [] },
            // No custom objects
            [HUBSPOT_SCHEMAS_PATH]: { results: [] },
        },
    },
    {
        name: 'Salesforce',
        apiSource: { connector: ApiConnectorType.SALESFORCE },
        answers: {
            // Discovered objects start off, so they build no explore here
            [SALESFORCE_SOBJECTS_PATH]: { sobjects: [] },
            [getSalesforceDescribePath('Opportunity')]: OPPORTUNITY_DESCRIBE,
            [getSalesforceDescribePath('Lead')]: {
                name: 'Lead',
                fields: [
                    {
                        name: 'Company',
                        label: 'Company',
                        type: 'string',
                        groupable: true,
                        filterable: true,
                    },
                ],
            },
        },
    },
];

/** Answers every call by its path, and the type it asks for when it names one. */
export const answerBy =
    (answers: Record<string, unknown>) => async (request: LiveHttpRequest) => {
        const type = request.query?.type;
        const key = type ? `${request.path}?type=${type}` : request.path;
        return {
            status: 200,
            headers: {},
            body: Object.hasOwn(answers, key) ? answers[key] : {},
        };
    };
