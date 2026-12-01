import {
    SchedulerFormat,
    ThresholdOperator,
    XlsxExportContent,
} from '@lightdash/common';
import { describe, expect, test } from 'vitest';
import {
    DEFAULT_VALUES,
    DEFAULT_VALUES_ALERT,
    transformFormValues,
} from './schedulerFormContext';

describe('transformFormValues', () => {
    test('keeps the csv attachment on when the only recipient is a Slack channel', () => {
        const result = transformFormValues(
            {
                ...DEFAULT_VALUES,
                format: SchedulerFormat.CSV,
                options: { ...DEFAULT_VALUES.options, asAttachment: true },
                emailTargets: [],
                slackTargets: ['C123'],
            },
            'chart',
        );

        expect(result.options).toMatchObject({ asAttachment: true });
    });

    test('keeps the xlsx attachment on for a Slack recipient', () => {
        const result = transformFormValues(
            {
                ...DEFAULT_VALUES,
                format: SchedulerFormat.XLSX,
                options: { ...DEFAULT_VALUES.options, asAttachment: true },
                emailTargets: [],
                slackTargets: ['C123'],
            },
            'chart',
        );

        expect(result.options).toMatchObject({ asAttachment: true });
    });

    test('forces the csv attachment off when there is nobody to attach it for', () => {
        const result = transformFormValues(
            {
                ...DEFAULT_VALUES,
                format: SchedulerFormat.CSV,
                options: { ...DEFAULT_VALUES.options, asAttachment: true },
                emailTargets: [],
                slackTargets: [],
            },
            'chart',
        );

        expect(result.options).toMatchObject({ asAttachment: false });
    });

    test('omits blank threshold values from the API payload', () => {
        const result = transformFormValues(
            {
                ...DEFAULT_VALUES_ALERT,
                thresholds: [
                    {
                        fieldId: 'orders_total',
                        operator: ThresholdOperator.GREATER_THAN,
                        value: '',
                    },
                ],
            },
            'chart',
        );

        expect(result.thresholds).toEqual([]);
    });

    test('keeps plain text on when the delivery has an email recipient', () => {
        const result = transformFormValues(
            {
                ...DEFAULT_VALUES,
                plainTextEmail: true,
                emailTargets: ['recipient@example.com'],
            },
            'dashboard',
        );

        expect(result.plainTextEmail).toBe(true);
    });

    test('forces plain text off when there is no email recipient to receive it', () => {
        const result = transformFormValues(
            {
                ...DEFAULT_VALUES,
                plainTextEmail: true,
                emailTargets: [],
                slackTargets: ['#analytics'],
            },
            'dashboard',
        );

        expect(result.plainTextEmail).toBe(false);
    });

    test('defaults new deliveries to fresh queries', () => {
        expect(DEFAULT_VALUES.useCachedResults).toBe(false);
        expect(
            transformFormValues(DEFAULT_VALUES, 'dashboard').useCachedResults,
        ).toBe(false);
    });

    test('passes the cached results opt-in through', () => {
        const result = transformFormValues(
            { ...DEFAULT_VALUES, useCachedResults: true },
            'dashboard',
        );

        expect(result.useCachedResults).toBe(true);
    });

    const chartImageValues = {
        ...DEFAULT_VALUES,
        format: SchedulerFormat.XLSX,
        options: {
            ...DEFAULT_VALUES.options,
            xlsxContent: XlsxExportContent.CHART_IMAGE,
        },
    };

    test.each(['chart', 'dashboard'] as const)(
        'sends the chart image choice for an xlsx %s delivery',
        (resourceType) => {
            const result = transformFormValues(chartImageValues, resourceType);

            expect(result.options).toMatchObject({
                xlsxContent: XlsxExportContent.CHART_IMAGE,
            });
        },
    );

    test('leaves the chart image choice out when charts export as data', () => {
        const result = transformFormValues(
            { ...DEFAULT_VALUES, format: SchedulerFormat.XLSX },
            'dashboard',
        );

        expect(result.options).toMatchObject({ xlsxContent: undefined });
    });

    test('leaves the chart image choice out of csv deliveries', () => {
        const result = transformFormValues(
            { ...chartImageValues, format: SchedulerFormat.CSV },
            'dashboard',
        );

        expect(result.options).toMatchObject({ xlsxContent: undefined });
    });

    test('leaves the chart image choice out of app deliveries', () => {
        const result = transformFormValues(chartImageValues, 'app');

        expect(result.options).toMatchObject({ xlsxContent: undefined });
    });
});

describe('transformFormValues - parameter control values', () => {
    const values = {
        ...DEFAULT_VALUES,
        parameters: { other: 'x' },
        parameterControlValues: { c1: 'US' },
    };

    test('stores a dashboard delivery values by control beside the ones by name', () => {
        expect(transformFormValues(values, 'dashboard')).toMatchObject({
            parameters: { other: 'x' },
            parameterControlValues: { c1: 'US' },
        });
    });

    test('sends an empty map as undefined, and never for a chart', () => {
        expect(
            transformFormValues(
                { ...values, parameterControlValues: {} },
                'dashboard',
            ),
        ).toHaveProperty('parameterControlValues', undefined);
        expect(transformFormValues(values, 'chart')).not.toHaveProperty(
            'parameterControlValues',
        );
    });
});
