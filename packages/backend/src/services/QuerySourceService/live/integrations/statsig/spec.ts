// What people expect to ask this integration and the dashboards they expect
// to build, and whether each is possible today. Flip `possible` in the same PR
// as the code that changes the answer.
import { type LiveIntegrationSpec, type LiveUseCases } from '../../sdk';

export const statsigUseCases: LiveUseCases = {
    questions: [
        {
            id: 'statsig-q-1',
            question:
                'Which experiments are running right now, who owns them and when were they created?',
            possible: true,
        },
        {
            id: 'statsig-q-2',
            question:
                'How many experiments did we create each month this year?',
            possible: false,
        },
        {
            id: 'statsig-q-3',
            question:
                'How many experiments are in each status (setup, active, decision made, abandoned)?',
            possible: false,
        },
        {
            id: 'statsig-q-4',
            question:
                'In the checkout experiment, did the test group beat control on the primary metric, and what is the confidence interval?',
            possible: true,
        },
        {
            id: 'statsig-q-5',
            question:
                'Which metrics moved significantly up or down in the onboarding experiment?',
            possible: true,
        },
        {
            id: 'statsig-q-6',
            question:
                'What are the p-value and the sequential-testing decision for each metric in the pricing experiment?',
            possible: true,
        },
        {
            id: 'statsig-q-7',
            question:
                'What topline impact does Statsig project if we ship the test group?',
            possible: true,
        },
        {
            id: 'statsig-q-8',
            question:
                'How many units were exposed to each group of the experiment, day by day?',
            possible: true,
        },
        {
            id: 'statsig-q-9',
            question:
                "How did the experiment's effect on revenue differ by country or platform?",
            possible: false,
        },
        {
            id: 'statsig-q-10',
            question:
                'Does the experiment have a sample ratio mismatch, and on which dimensions?',
            possible: false,
        },
        {
            id: 'statsig-q-11',
            question:
                'Across every experiment we ran last quarter, what share won on their primary metric?',
            possible: false,
        },
        {
            id: 'statsig-q-12',
            question: 'Which experiments use the conversion metric?',
            possible: false,
        },
        {
            id: 'statsig-q-13',
            question: 'Which feature gates are stale and safe to clean up?',
            possible: true,
        },
        {
            id: 'statsig-q-14',
            question:
                'How many gates are launched, in progress or disabled, by team?',
            possible: false,
        },
        {
            id: 'statsig-q-15',
            question: 'Which gates are checked most often right now?',
            possible: true,
        },
        {
            id: 'statsig-q-16',
            question:
                'How many exposures did each gate get in the past day and the past 7 days?',
            possible: false,
        },
        {
            id: 'statsig-q-17',
            question:
                'How did gate exposures trend day by day over the last 30 days?',
            possible: false,
        },
        {
            id: 'statsig-q-18',
            question:
                "Did the new search gate's rollout move any monitoring metrics, and by how much?",
            possible: false,
        },
        {
            id: 'statsig-q-19',
            question:
                'What were daily active users each day for the last 30 days?',
            possible: true,
        },
        {
            id: 'statsig-q-20',
            question:
                'What was the daily value of our purchase metric over the last month?',
            possible: true,
        },
        {
            id: 'statsig-q-21',
            question:
                'What were daily active users by country or platform last week?',
            possible: false,
        },
        {
            id: 'statsig-q-22',
            question:
                'How many active users did each customer account have each day this month?',
            possible: false,
        },
        {
            id: 'statsig-q-23',
            question:
                'Which features (gates) has each user been exposed to, and how often?',
            possible: false,
        },
        {
            id: 'statsig-q-24',
            question:
                'How many times did each user trigger the export event per day?',
            possible: false,
        },
        {
            id: 'statsig-q-25',
            question:
                'What share of users went from sign-up to first purchase this month?',
            possible: false,
        },
        {
            id: 'statsig-q-26',
            question:
                'Which users triggered the add_to_cart event in the last hour?',
            possible: false,
        },
        {
            id: 'statsig-q-27',
            question: 'Which events were logged most in the last 90 days?',
            possible: false,
        },
    ],
    dashboards: [
        {
            id: 'statsig-d-1',
            name: 'Experiment readout',
            purpose:
                'A product manager or analyst opens it while an experiment runs and at decision time to see whether the test group wins.',
            charts: [
                {
                    id: 'statsig-d-1-c-1',
                    title: 'Primary metric scorecard',
                    detail: 'percent change and confidence interval per primary metric, test against control',
                    possible: true,
                },
                {
                    id: 'statsig-d-1-c-2',
                    title: 'Exposures per group',
                    detail: 'cumulative exposures per group per day',
                    possible: true,
                },
                {
                    id: 'statsig-d-1-c-3',
                    title: 'Effect by dimension',
                    detail: 'percent change of one metric by country, platform or other dimension',
                    possible: false,
                },
                {
                    id: 'statsig-d-1-c-4',
                    title: 'Secondary and guardrail metrics',
                    detail: 'table of means, change, p-value and statsigness',
                    possible: true,
                },
                {
                    id: 'statsig-d-1-c-5',
                    title: 'Sample ratio checks',
                    detail: 'dimensions flagged for exposure imbalance',
                    possible: false,
                },
            ],
        },
        {
            id: 'statsig-d-2',
            name: 'Experimentation program',
            purpose:
                'A head of product or growth reviews the pace and outcome of experimentation monthly.',
            charts: [
                {
                    id: 'statsig-d-2-c-1',
                    title: 'Experiments by status',
                    detail: 'experiment count by status',
                    possible: false,
                },
                {
                    id: 'statsig-d-2-c-2',
                    title: 'Experiments created per month',
                    detail: 'experiment count by created month and team',
                    possible: false,
                },
                {
                    id: 'statsig-d-2-c-3',
                    title: 'Running experiments',
                    detail: 'list with owner, hypothesis, allocation and planned duration',
                    possible: true,
                },
                {
                    id: 'statsig-d-2-c-4',
                    title: 'Win rate',
                    detail: 'share of finished experiments with a significant primary-metric win',
                    possible: false,
                },
            ],
        },
        {
            id: 'statsig-d-3',
            name: 'Feature flag hygiene',
            purpose:
                'An engineering lead checks rollouts and cleans up flags every sprint.',
            charts: [
                {
                    id: 'statsig-d-3-c-1',
                    title: 'Gates by status and type',
                    detail: 'gate count by status and type (temporary, permanent, stale)',
                    possible: false,
                },
                {
                    id: 'statsig-d-3-c-2',
                    title: 'Stale gates',
                    detail: 'list of stale gates with reason, owner and last change',
                    possible: true,
                },
                {
                    id: 'statsig-d-3-c-3',
                    title: 'Busiest gates',
                    detail: 'checks per hour by gate',
                    possible: true,
                },
                {
                    id: 'statsig-d-3-c-4',
                    title: 'Exposures last 7 days',
                    detail: 'past-day and past-7-day exposures by gate',
                    possible: false,
                },
                {
                    id: 'statsig-d-3-c-5',
                    title: 'Exposure trend',
                    detail: 'gate exposures per day over 30 days',
                    possible: false,
                },
            ],
        },
        {
            id: 'statsig-d-4',
            name: 'Product usage by account',
            purpose:
                "A SaaS team watches usage internally, then embeds the same view so each customer's admins see their own users.",
            charts: [
                {
                    id: 'statsig-d-4-c-1',
                    title: 'Daily active users',
                    detail: 'DAU metric value per day',
                    possible: true,
                },
                {
                    id: 'statsig-d-4-c-2',
                    title: 'Active users by platform',
                    detail: 'DAU per day split by platform',
                    possible: false,
                },
                {
                    id: 'statsig-d-4-c-3',
                    title: 'Active users per account',
                    detail: 'active users per customer account per day',
                    possible: false,
                },
                {
                    id: 'statsig-d-4-c-4',
                    title: 'Feature adoption per account',
                    detail: 'users exposed to each gate per account',
                    possible: false,
                },
                {
                    id: 'statsig-d-4-c-5',
                    title: 'Top events',
                    detail: 'event count by event name over 30 days',
                    possible: false,
                },
            ],
        },
    ],
};

export const statsigSpec: LiveIntegrationSpec = {
    auth: {
        description:
            'No vendor review is needed. A Console API key from Project Settings, API Keys reads one project, sent in the STATSIG-API-KEY header. A project Console API key can also write, so a personal Console API key on a read-only role is safer. There is no OAuth for the Console API, and server or client SDK keys do not work.',
        testWith: 'test_account',
        needs: ['gmail'],
        token: true,
        oauth: 'none',
    },
    useCases: statsigUseCases,
};
