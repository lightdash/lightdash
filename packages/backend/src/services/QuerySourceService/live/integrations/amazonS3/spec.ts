// What people expect to ask this integration and the dashboards they expect
// to build, and whether each is possible today. Flip `possible` in the same PR
// as the code that changes the answer.
import { type LiveIntegrationSpec, type LiveUseCases } from '../../sdk';

export const amazonS3UseCases: LiveUseCases = {
    questions: [
        {
            id: 'amazon-s3-q-1',
            question:
                'What is the revenue per day in the exported orders file?',
            possible: true,
        },
        {
            id: 'amazon-s3-q-2',
            question: 'How many events are in the latest Parquet export?',
            possible: true,
        },
        {
            id: 'amazon-s3-q-3',
            question: 'Every daily file in a folder as one table',
            possible: false,
        },
    ],
    dashboards: [
        {
            id: 'amazon-s3-d-1',
            name: 'Partner exports',
            purpose:
                'An operations lead charts the files a partner drops in a bucket.',
            charts: [
                {
                    id: 'amazon-s3-d-1-c-1',
                    title: 'Orders by region',
                    detail: 'Bar chart of the row count per region in the orders CSV.',
                    possible: true,
                },
            ],
        },
    ],
};

export const amazonS3Spec: LiveIntegrationSpec = {
    auth: {
        description:
            'No vendor review. An IAM access key with s3:ListBucket and s3:GetObject on the bucket; MinIO and R2 keys work the same.',
        testWith: 'test_account',
        needs: ['card'],
        token: true,
        oauth: 'none',
    },
    useCases: amazonS3UseCases,
};
