// What people expect to ask this integration and the dashboards they expect
// to build, and whether each is possible today. Flip `possible` in the same PR
// as the code that changes the answer.
import { type LiveIntegrationSpec, type LiveUseCases } from '../../sdk';

export const sharepointUseCases: LiveUseCases = {
    questions: [
        {
            id: 'sharepoint-q-1',
            question:
                'What is the forecast per region in the finance workbook?',
            possible: true,
        },
        {
            id: 'sharepoint-q-2',
            question: 'How many open items are in the tracker on SharePoint?',
            possible: true,
        },
        {
            id: 'sharepoint-q-3',
            question: 'What changed in the workbook since yesterday?',
            possible: false,
        },
    ],
    dashboards: [
        {
            id: 'sharepoint-d-1',
            name: 'Finance workbook',
            purpose:
                'A finance team charts the Excel workbook it edits on SharePoint, without an ELT sync.',
            charts: [
                {
                    id: 'sharepoint-d-1-c-1',
                    title: 'Forecast by region',
                    detail: 'Bar chart of the sum of the forecast column per region.',
                    possible: true,
                },
            ],
        },
    ],
};

export const sharepointSpec: LiveIntegrationSpec = {
    auth: {
        description:
            'The customer registers an app in their own Entra tenant with app-only Sites.Read.All (site search needs it) and grants admin consent; no Lightdash-wide app, so no publisher verification.',
        testWith: 'real_account',
        needs: ['real_person'],
        token: true,
        oauth: 'none',
    },
    useCases: sharepointUseCases,
};
