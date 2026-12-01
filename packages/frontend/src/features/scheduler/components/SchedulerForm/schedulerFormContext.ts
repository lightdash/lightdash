import {
    isAppScheduler,
    isChartScheduler,
    isCreateSchedulerGoogleChatTarget,
    isCreateSchedulerMsTeamsTarget,
    isDashboardScheduler,
    isSchedulerCsvOptions,
    isSchedulerImageOptions,
    isSlackTarget,
    NotificationFrequency,
    SchedulerFormat,
    ThresholdOperator,
    XlsxExportContent,
    type CreateSchedulerAndTargetsWithoutIds,
    type CreateSchedulerTarget,
    type Dashboard,
    type DashboardFilterRule,
    type Filters,
    type ParametersValuesMap,
    type SchedulerParameterControlValues,
    type SchedulerAiAugmentation,
    type SchedulerAndTargets,
    type SchedulerAppState,
    type SchedulerCsvOptions,
    type SchedulerImageOptions,
    type SchedulerPdfOptions,
} from '@lightdash/common';
import { createFormContext } from '@mantine/form';
import { intersection } from 'es-toolkit/compat';
import { Limit, Values } from '../types';

export interface SchedulerFormValues {
    name: string;
    message: string | undefined;
    format: SchedulerFormat;
    cron: string;
    timezone: string | undefined;
    options: {
        formatted: Values;
        limit: Limit;
        customLimit: number;
        withPdf: boolean;
        pagePerTab: boolean;
        asAttachment: boolean;
        exportPivotedData: boolean;
        xlsxFileLayout: NonNullable<SchedulerCsvOptions['xlsxFileLayout']>;
        xlsxContent: XlsxExportContent;
    };
    emailTargets: string[];
    slackTargets: string[];
    msTeamsTargets: string[];
    googleChatTargets: string[];
    dashboardFilters?: DashboardFilterRule[];
    chartFilters?: Filters;
    parameters?: ParametersValuesMap;
    /** Dashboard deliveries: values by parameter control id, only where they differ from the saved ones */
    parameterControlValues?: SchedulerParameterControlValues;
    customViewportWidth?: number;
    selectedTabs?: string[] | null;
    /** App deliveries only: snapshot of the app's shareable URL state. */
    appState?: SchedulerAppState | null;
    thresholds?: Array<{
        fieldId: string;
        operator: ThresholdOperator;
        value: number | '';
    }>;
    includeLinks: boolean;
    plainTextEmail: boolean;
    useCachedResults: boolean;
    notificationFrequency?: NotificationFrequency;
    // Saved to the EE ai-augmentation sub-resource, not the scheduler body.
    aiAugmentation: SchedulerAiAugmentation | null;
}

const [SchedulerFormProvider, useSchedulerFormContext, useSchedulerForm] =
    createFormContext<SchedulerFormValues>();

export { SchedulerFormProvider, useSchedulerForm, useSchedulerFormContext };

export const DEFAULT_VALUES: SchedulerFormValues = {
    name: '',
    message: '',
    format: SchedulerFormat.CSV,
    cron: '0 9 * * 1',
    timezone: undefined,
    options: {
        formatted: Values.FORMATTED,
        limit: Limit.TABLE,
        customLimit: 1,
        withPdf: false,
        pagePerTab: false,
        asAttachment: false,
        exportPivotedData: true,
        xlsxFileLayout: 'zip',
        xlsxContent: XlsxExportContent.DATA,
    },
    emailTargets: [],
    slackTargets: [],
    msTeamsTargets: [],
    googleChatTargets: [],
    // undefined = not yet seeded from live dashboard filters; [] = user removed them all
    dashboardFilters: undefined,
    // undefined = not yet seeded from the chart's saved filters; {} = user removed them all
    chartFilters: undefined,
    parameters: undefined,
    parameterControlValues: undefined,
    customViewportWidth: undefined,
    selectedTabs: null,
    appState: null,
    thresholds: [],
    includeLinks: true,
    plainTextEmail: false,
    useCachedResults: false,
    aiAugmentation: null,
};

export const DEFAULT_VALUES_ALERT: SchedulerFormValues = {
    ...DEFAULT_VALUES,
    format: SchedulerFormat.IMAGE,
    cron: '0 10 * * *',
    thresholds: [
        {
            fieldId: '',
            operator: ThresholdOperator.GREATER_THAN,
            value: 0,
        },
    ],
    notificationFrequency: NotificationFrequency.ONCE,
};

export const getSelectedTabsForDashboardScheduler = (
    schedulerData: SchedulerAndTargets,
    isDashboardTabsAvailable: boolean,
    dashboard: Dashboard | undefined,
) => {
    return (
        isDashboardScheduler(schedulerData) && {
            selectedTabs: isDashboardTabsAvailable
                ? // null means "all tabs" - preserve that, otherwise filter out deleted tabs
                  schedulerData.selectedTabs === null
                    ? null
                    : intersection(
                          schedulerData.selectedTabs,
                          dashboard?.tabs.map((tab) => tab.uuid),
                      )
                : null,
        }
    );
};

export const getFormValuesFromScheduler = (
    schedulerData: SchedulerAndTargets,
): SchedulerFormValues => {
    const options = schedulerData.options;

    const formOptions = { ...DEFAULT_VALUES.options };

    if (isSchedulerCsvOptions(options)) {
        formOptions.formatted = options.formatted
            ? Values.FORMATTED
            : Values.RAW;
        formOptions.limit =
            options.limit === Limit.TABLE
                ? Limit.TABLE
                : options.limit === Limit.ALL
                  ? Limit.ALL
                  : Limit.CUSTOM;
        if (formOptions.limit === Limit.CUSTOM) {
            formOptions.customLimit = options.limit as number;
        }
        formOptions.asAttachment = options.asAttachment || false;
        formOptions.exportPivotedData = options.exportPivotedData !== false;
        formOptions.xlsxFileLayout = options.xlsxFileLayout ?? 'zip';
        formOptions.xlsxContent = options.xlsxContent ?? XlsxExportContent.DATA;
    } else if (isSchedulerImageOptions(options)) {
        formOptions.withPdf = options.withPdf || false;
        formOptions.pagePerTab = options.pagePerTab || false;
    }
    if (
        schedulerData.format === SchedulerFormat.PDF &&
        'pagePerTab' in options
    ) {
        formOptions.pagePerTab = options.pagePerTab || false;
    }

    const emailTargets: string[] = [];
    const slackTargets: string[] = [];
    const msTeamsTargets: string[] = [];
    const googleChatTargets: string[] = [];

    schedulerData.targets.forEach((target) => {
        if (isSlackTarget(target)) {
            slackTargets.push(target.channel);
        } else if (isCreateSchedulerGoogleChatTarget(target)) {
            googleChatTargets.push(target.googleChatWebhook);
        } else if (isCreateSchedulerMsTeamsTarget(target)) {
            msTeamsTargets.push(target.webhook);
        } else if ('recipient' in target) {
            emailTargets.push(target.recipient);
        }
    });

    return {
        name: schedulerData.name,
        message: schedulerData.message,
        format: schedulerData.format,
        cron: schedulerData.cron,
        timezone: schedulerData.timezone,
        options: formOptions,
        emailTargets: emailTargets,
        slackTargets: slackTargets,
        msTeamsTargets: msTeamsTargets,
        googleChatTargets: googleChatTargets,
        ...(isDashboardScheduler(schedulerData) && {
            dashboardFilters: schedulerData.filters,
            parameters: schedulerData.parameters,
            parameterControlValues: schedulerData.parameterControlValues,
            customViewportWidth: schedulerData.customViewportWidth,
            selectedTabs: schedulerData.selectedTabs,
        }),
        ...(isChartScheduler(schedulerData) && {
            chartFilters: schedulerData.filters,
            parameters: schedulerData.parameters,
        }),
        ...(isAppScheduler(schedulerData) && {
            appState: schedulerData.appState ?? null,
        }),
        thresholds: schedulerData.thresholds,
        notificationFrequency: schedulerData.notificationFrequency,
        includeLinks: schedulerData.includeLinks !== false,
        plainTextEmail: schedulerData.plainTextEmail === true,
        useCachedResults: schedulerData.useCachedResults === true,
        // Populated separately from the ai-augmentation sub-resource.
        aiAugmentation: null,
    };
};

// Emails receive the file as an attachment, Slack channels get it in the message thread.
export const hasFileAttachmentTargets = (
    values: Pick<SchedulerFormValues, 'emailTargets' | 'slackTargets'>,
): boolean =>
    (values.emailTargets?.length || 0) + (values.slackTargets?.length || 0) > 0;

export const transformFormValues = (
    values: SchedulerFormValues,
    resourceType: 'chart' | 'dashboard' | 'app' | undefined,
): CreateSchedulerAndTargetsWithoutIds => {
    let options = {};
    if ([SchedulerFormat.CSV, SchedulerFormat.XLSX].includes(values.format)) {
        options = {
            formatted: values.options.formatted === Values.FORMATTED,
            limit:
                values.options.limit === Limit.CUSTOM
                    ? values.options.customLimit
                    : values.options.limit,
            asAttachment: hasFileAttachmentTargets(values)
                ? values.options.asAttachment
                : false,
            exportPivotedData: values.options.exportPivotedData,
            xlsxFileLayout:
                values.format === SchedulerFormat.XLSX
                    ? values.options.xlsxFileLayout
                    : undefined,
            // Only chart and dashboard deliveries can render charts as images
            xlsxContent:
                values.format === SchedulerFormat.XLSX &&
                resourceType !== 'app' &&
                values.options.xlsxContent === XlsxExportContent.CHART_IMAGE
                    ? XlsxExportContent.CHART_IMAGE
                    : undefined,
        } satisfies SchedulerCsvOptions;
    } else if (values.format === SchedulerFormat.IMAGE) {
        options = {
            withPdf: values.options.withPdf,
            pagePerTab: values.options.withPdf
                ? values.options.pagePerTab
                : undefined,
        } satisfies SchedulerImageOptions;
    } else if (values.format === SchedulerFormat.PDF) {
        options = {
            pagePerTab: values.options.pagePerTab,
        } satisfies SchedulerPdfOptions;
    }

    const emailTargets = (values.emailTargets || []).map((email: string) => ({
        recipient: email,
    }));

    const slackTargets = (values.slackTargets || []).map(
        (channelId: string) => ({
            channel: channelId,
        }),
    );
    const msTeamsTargets = (values.msTeamsTargets || []).map(
        (webhook: string) => ({
            webhook: webhook,
        }),
    );
    const googleChatTargets = (values.googleChatTargets || []).map(
        (googleChatWebhook: string) => ({
            googleChatWebhook,
        }),
    );

    const targets: CreateSchedulerTarget[] = [
        ...emailTargets,
        ...slackTargets,
        ...msTeamsTargets,
        ...googleChatTargets,
    ];

    return {
        name: values.name,
        message: values.message,
        format: values.format,
        cron: values.cron,
        timezone: values.timezone || undefined,
        options,
        targets,
        appUuid: null,
        appName: null,
        ...(resourceType === 'dashboard' && {
            filters: values.dashboardFilters,
            parameters: values.parameters,
            parameterControlValues:
                Object.keys(values.parameterControlValues ?? {}).length > 0
                    ? values.parameterControlValues
                    : undefined,
            customViewportWidth: values.customViewportWidth,
            selectedTabs: values.selectedTabs,
        }),
        ...(resourceType === 'chart' && {
            filters: values.chartFilters,
            parameters: values.parameters,
        }),
        thresholds: values.thresholds?.filter(
            (
                threshold,
            ): threshold is typeof threshold & {
                value: number;
            } => typeof threshold.value === 'number',
        ),
        ...(resourceType === 'app' && {
            appState: values.appState ?? undefined,
        }),
        enabled: true,
        notificationFrequency:
            'notificationFrequency' in values
                ? (values.notificationFrequency as NotificationFrequency)
                : undefined,
        includeLinks: values.includeLinks !== false,
        // Plain text only affects email bodies, so it cannot be left on for a
        // delivery with no email recipients.
        plainTextEmail:
            (values.emailTargets?.length || 0) > 0 &&
            values.plainTextEmail === true,
        useCachedResults: values.useCachedResults === true,
    };
};
