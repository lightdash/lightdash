import { z } from 'zod';

export const SECURITY_CONTACTS_MAX_EMAILS = 10;
export const SECURITY_ALERT_MAX_RECIPIENTS = 10;

export const SLACK_CHANNEL_ID_REGEX = /^[CG][A-Z0-9]{8,20}$/;
export const SLACK_USER_ID_REGEX = /^[UW][A-Z0-9]{8,20}$/;

export type SecurityAlertMethod = 'slack_channel' | 'slack_group_dm' | 'email';

export type SecurityAlerting =
    | { method: 'slack_channel'; slackChannelId: string; useAtHere: boolean }
    // Slack user IDs, or addresses that could not be matched to a Slack user.
    | { method: 'slack_group_dm'; slackUsers: string[] }
    | { method: 'email'; emails: string[] };

export type SecurityContactsResults = {
    emails: string[];
    alerting: SecurityAlerting | null;
    // ISO date (YYYY-MM-DD) the alerting preference was last saved.
    lastConfirmedOn: string | null;
};
export type ApiSecurityContactsResponse = {
    status: 'ok';
    results: SecurityContactsResults;
};
export type UpdateSecurityContactsRequest = {
    emails: string[];
    alerting: SecurityAlerting | null;
};

const securityEmailSchema = z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email().max(254));

const SecurityAlertingRequestSchema: z.ZodType<SecurityAlerting> =
    z.discriminatedUnion('method', [
        z.strictObject({
            method: z.literal('slack_channel'),
            slackChannelId: z
                .string()
                .trim()
                .toUpperCase()
                .regex(SLACK_CHANNEL_ID_REGEX),
            useAtHere: z.boolean(),
        }),
        z.strictObject({
            method: z.literal('slack_group_dm'),
            slackUsers: z
                .array(
                    z.union([
                        z
                            .string()
                            .trim()
                            .toUpperCase()
                            .regex(SLACK_USER_ID_REGEX),
                        securityEmailSchema,
                    ]),
                )
                .min(1)
                .max(SECURITY_ALERT_MAX_RECIPIENTS),
        }),
        z.strictObject({
            method: z.literal('email'),
            emails: z
                .array(securityEmailSchema)
                .min(1)
                .max(SECURITY_ALERT_MAX_RECIPIENTS),
        }),
    ]);

// Replaces the advisory list (an empty array clears it) and the alerting preference.
export const UpdateSecurityContactsRequestSchema: z.ZodType<UpdateSecurityContactsRequest> =
    z.strictObject({
        emails: z.array(securityEmailSchema).max(SECURITY_CONTACTS_MAX_EMAILS),
        alerting: SecurityAlertingRequestSchema.nullable(),
    });

const SecurityAlertingResultSchema: z.ZodType<SecurityAlerting> =
    z.discriminatedUnion('method', [
        z.object({
            method: z.literal('slack_channel'),
            slackChannelId: z.string(),
            useAtHere: z.boolean(),
        }),
        z.object({
            method: z.literal('slack_group_dm'),
            slackUsers: z.array(z.string()),
        }),
        z.object({ method: z.literal('email'), emails: z.array(z.string()) }),
    ]);

// Defaults keep the page working against a contacts service that predates alerting.
export const SecurityContactsResultsSchema: z.ZodType<SecurityContactsResults> =
    z.object({
        emails: z.array(z.string()),
        alerting: SecurityAlertingResultSchema.nullable().default(null),
        lastConfirmedOn: z.string().nullable().default(null),
    });
export const SecurityContactsResponseSchema = z.object({
    status: z.literal('ok'),
    results: SecurityContactsResultsSchema,
});
