// What people expect to ask this integration and the dashboards they expect
// to build, and whether each is possible today. Flip `possible` in the same PR
// as the code that changes the answer.
import { type LiveIntegrationSpec, type LiveUseCases } from '../../sdk';

export const googleDriveUseCases: LiveUseCases = {
    questions: [
        {
            id: 'google-drive-q-1',
            question: 'What is the total budget per region in the plan sheet?',
            possible: true,
        },
        {
            id: 'google-drive-q-2',
            question: 'How many rows does each tab of the tracker have?',
            possible: true,
        },
        {
            id: 'google-drive-q-3',
            question: 'Which deals in the pipeline sheet close this month?',
            possible: true,
        },
        {
            id: 'google-drive-q-4',
            question: 'Every file in a shared folder, as it changes',
            possible: false,
        },
    ],
    dashboards: [
        {
            id: 'google-drive-d-1',
            name: 'Plan versus actuals',
            purpose:
                'A finance lead charts a planning sheet the team edits by hand.',
            charts: [
                {
                    id: 'google-drive-d-1-c-1',
                    title: 'Budget by region',
                    detail: 'Bar chart of the sum of the budget column per region.',
                    possible: true,
                },
            ],
        },
    ],
};

export const googleDriveSpec: LiveIntegrationSpec = {
    auth: {
        description:
            "Google sign-in with the drive.file scope only, which reads the files the admin picks. It isn't a restricted scope, so Google needs no security assessment.",
        testWith: 'test_account',
        needs: ['gmail'],
        token: false,
        oauth: 'no_review',
    },
    useCases: googleDriveUseCases,
};
