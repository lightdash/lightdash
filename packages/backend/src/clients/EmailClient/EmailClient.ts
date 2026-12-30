import {
    AdminNotificationPayload,
    AdminNotificationType,
    assertUnreachable,
    CreateProjectMember,
    EmailSenderIdentity,
    getErrorMessage,
    InviteLink,
    InviteLinkPurpose,
    MissingConfigError,
    PasswordResetLink,
    ProjectMemberRole,
    sanitizeHtml,
    SchedulerFormat,
    SessionUser,
    SmptError,
    type DeliveryNotice,
    type PartialFailure,
} from '@lightdash/common';
import { marked } from 'marked';
import * as nodemailer from 'nodemailer';
import Mail from 'nodemailer/lib/mailer';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
import SMTPPool from 'nodemailer/lib/smtp-pool';
import path from 'path';
import { Readable } from 'stream';
import { LightdashConfig } from '../../config/parseConfig';
import Logger from '../../logging/logger';
import {
    buildFailureCountPhrase,
    toEmailFailureFields,
} from '../../utils/partialFailureUtils';
import { destroyS3Body } from '../Aws/s3Streams';
import { type FileStorageClient } from '../FileStorage/FileStorageClient';
import {
    buildPlainTextEmailBody,
    type PlainTextEmailMode,
} from './plainTextEmailBody';
import { renderEmailTemplate } from './renderEmailTemplate';

const RETRYABLE_ERROR_CODES = ['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND'];
const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

export type AccountSecurityChange =
    | 'email_changed'
    | 'password_added'
    | 'password_changed'
    | 'password_reset'
    | 'password_set_by_invite'
    | 'personal_access_token_created'
    | 'personal_access_token_rotated'
    | 'sign_in_method_added'
    | 'sign_in_method_removed'
    | 'signed_out_everywhere'
    | 'signed_out_by_admin';

const CONTACT_ADMIN_ADVICE =
    "If this wasn't you, contact your organization's Lightdash admin right away.";
// Single sign-on policies can turn off password resets
const RESET_PASSWORD_ADVICE =
    "If this wasn't you, reset your password from the sign-in page, if available, and contact your organization's Lightdash admin right away.";

const REMOVE_TOKEN_ADVICE =
    "If this wasn't you, delete the token in your Lightdash settings and contact your organization's Lightdash admin right away.";

const ACCOUNT_SECURITY_EMAILS: Record<
    AccountSecurityChange,
    { title: string; description: string; advice: string }
> = {
    email_changed: {
        title: 'Your Lightdash email address was changed',
        description: 'Your account no longer uses this email address.',
        advice: CONTACT_ADMIN_ADVICE,
    },
    password_added: {
        title: 'A password was added to your Lightdash account',
        description:
            'Your account did not have a password before. All your sessions were signed out.',
        advice: RESET_PASSWORD_ADVICE,
    },
    password_changed: {
        title: 'Your Lightdash password was changed',
        description: 'All your sessions were signed out.',
        advice: RESET_PASSWORD_ADVICE,
    },
    password_reset: {
        title: 'Your Lightdash password was reset',
        description:
            'A reset link sent to this email address was used to set a new password. All your sessions were signed out.',
        // Whoever used the link could read this mailbox
        advice: "If this wasn't you, someone may have access to your email. Secure your email account first, then reset your password from the sign-in page and contact your organization's Lightdash admin right away.",
    },
    password_set_by_invite: {
        title: 'A new password was set for your Lightdash account',
        description:
            'An invitation to join an organization was accepted with a new password.',
        advice: RESET_PASSWORD_ADVICE,
    },
    personal_access_token_created: {
        title: 'A personal access token was created for your Lightdash account',
        description: 'Anyone who has the token can use Lightdash as you.',
        advice: REMOVE_TOKEN_ADVICE,
    },
    personal_access_token_rotated: {
        title: 'A personal access token for your Lightdash account was replaced',
        description:
            'The old token no longer works. Anyone who has the new one can use Lightdash as you.',
        advice: REMOVE_TOKEN_ADVICE,
    },
    sign_in_method_added: {
        title: 'A sign-in method was added to your Lightdash account',
        description:
            'A single sign-on account, such as Google or Okta, was connected and can now be used to sign in.',
        advice: "If this wasn't you, remove the sign-in method in your Lightdash settings and contact your organization's Lightdash admin right away.",
    },
    sign_in_method_removed: {
        title: 'A sign-in method was removed from your Lightdash account',
        description:
            'A single sign-on account was disconnected from your Lightdash account.',
        advice: CONTACT_ADMIN_ADVICE,
    },
    signed_out_everywhere: {
        title: 'You were signed out of Lightdash everywhere',
        description:
            'All your sessions were signed out. Personal access tokens still work.',
        advice: CONTACT_ADMIN_ADVICE,
    },
    signed_out_by_admin: {
        title: 'An admin signed you out of Lightdash everywhere',
        description:
            'All your sessions were signed out. Personal access tokens still work. You can sign in again as usual.',
        advice: "If you have questions, contact your organization's Lightdash admin.",
    },
};

const getInviteExpirationLabel = (expiresAt: Date): string => {
    const hours = Math.max(
        1,
        Math.ceil((expiresAt.getTime() - Date.now()) / MILLISECONDS_PER_HOUR),
    );
    if (hours % 24 === 0) {
        const days = hours / 24;
        return `${days} ${days === 1 ? 'day' : 'days'}`;
    }
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
};

/**
 * Appends `?ref=<id>` (or `&ref=`) to the URL so support can paste the
 * correlation ID into Cloud Logging and land on the failing job directly,
 * instead of triangulating from project UUID + approximate timestamp.
 */
function appendCorrelationRef(url: string, correlationId?: string): string {
    if (!correlationId) return url;
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}ref=${encodeURIComponent(correlationId)}`;
}

function isNodemailerSmtpError(
    error: unknown,
): error is SMTPConnection.SMTPError {
    return error instanceof Error;
}

function isRetryableSmtpError(error: unknown): boolean {
    return (
        isNodemailerSmtpError(error) &&
        ((error.code &&
            // Check if the error code is in the list of retryable error codes
            RETRYABLE_ERROR_CODES.includes(error.code)) ||
            // Check if the error message contains any of the retryable error codes
            RETRYABLE_ERROR_CODES.some((code) =>
                error.message.includes(code),
            ) ||
            // It can be either `Connection timeout` or `Timeout`
            error.message.toLowerCase().includes('timeout'))
    );
}

// The message is left out: a mail server can echo the content it rejected.
function describeSmtpError(error: unknown): string {
    if (!isNodemailerSmtpError(error)) return 'name: unknown';
    return [
        `name: ${error.name}`,
        ...(error.code ? [`code: ${error.code}`] : []),
        ...(error.responseCode ? [`responseCode: ${error.responseCode}`] : []),
    ].join(', ');
}

// Timeout configurations based on Nodemailer defaults, adjusted for scheduler compatibility
export const SMTP_CONNECTION_CONFIG = {
    connectionTimeout: 120000, // 2 minutes - max time to establish connection (default)
    greetingTimeout: 30000, // 30 seconds - max time to wait for greeting (default)
    socketTimeout: 180000, // 3 minutes - reduced from default to allow retry logic within default scheduler timeout (10min)
} as const;

export type AttachmentUrl = {
    path: string;
    filename: string;
    /** Clean label shown to recipients (app deliveries); filename stays the download name. */
    chartName?: string;
    localPath: string;
    truncated: boolean;
};

// A file attached from storage, opened again on every send attempt.
type StoredAttachment = {
    filename: string;
    contentType: string;
    s3Key: string;
};

type EmailClientArguments = {
    lightdashConfig: Pick<LightdashConfig, 'smtp' | 'siteUrl' | 'query'>;
    fileStorageClient: Pick<FileStorageClient, 'getFileStream'>;
};

type DeliveryMailOptions = Mail.Options & {
    storedAttachments?: StoredAttachment[];
};

type EmailTemplate = {
    template: string;
    context: Record<string, unknown>;
    attachments?: (Mail.Attachment | AttachmentUrl)[] | undefined;
};

export default class EmailClient {
    lightdashConfig: Pick<LightdashConfig, 'smtp' | 'siteUrl' | 'query'>;

    transporter: nodemailer.Transporter | undefined;

    private initPromise: Promise<void> | undefined;

    private readonly fileStorageClient: Pick<
        FileStorageClient,
        'getFileStream'
    >;

    constructor({ lightdashConfig, fileStorageClient }: EmailClientArguments) {
        this.lightdashConfig = lightdashConfig;
        this.fileStorageClient = fileStorageClient;

        if (this.lightdashConfig.smtp) {
            this.initPromise = this.createTransporter();
        }
    }

    private static createFileAttachment(
        attachment: AttachmentUrl,
        format?: SchedulerFormat,
    ): Mail.Attachment {
        const contentType =
            format === SchedulerFormat.XLSX
                ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                : 'text/csv';

        const fileExtension =
            format === SchedulerFormat.XLSX
                ? SchedulerFormat.XLSX
                : SchedulerFormat.CSV;

        const fileName = attachment.filename.endsWith(fileExtension)
            ? attachment.filename
            : `${attachment.filename}.${fileExtension}`;

        return {
            filename: fileName,
            path: attachment.localPath || attachment.path,
            contentType,
        };
    }

    // Lazy, so a file is only read from storage when the message is built.
    private openStoredFile(s3Key: string): Readable {
        const { fileStorageClient } = this;
        let opened = false;
        let body: Readable | undefined;
        const file: Readable = new Readable({
            read() {
                if (opened) {
                    body?.resume();
                    return;
                }
                opened = true;
                fileStorageClient.getFileStream(s3Key).then(
                    ({ stream }) => {
                        body = stream;
                        if (file.destroyed) {
                            destroyS3Body(stream);
                            return;
                        }
                        stream.on('data', (chunk) => {
                            if (!file.push(chunk)) stream.pause();
                        });
                        stream.on('end', () => file.push(null));
                        stream.on('error', (error) => file.destroy(error));
                    },
                    (error) => file.destroy(error),
                );
            },
            destroy(error, callback) {
                if (body && !body.readableEnded) destroyS3Body(body);
                callback(error);
            },
        });
        return file;
    }

    private async createTransporter(): Promise<void> {
        if (!this.lightdashConfig.smtp) return;

        Logger.debug(`Create email transporter`);

        let auth: SMTPPool.Options['auth'];

        if (this.lightdashConfig.smtp.useAuth) {
            if (this.lightdashConfig.smtp.auth.accessToken) {
                auth = {
                    type: 'OAuth2',
                    user: this.lightdashConfig.smtp.auth.user,
                    accessToken: this.lightdashConfig.smtp.auth.accessToken,
                };
            } else {
                auth = {
                    user: this.lightdashConfig.smtp.auth.user,
                    pass: this.lightdashConfig.smtp.auth.pass,
                };
            }
        }

        const options: SMTPPool.Options = {
            host: this.lightdashConfig.smtp.host,
            port: this.lightdashConfig.smtp.port,
            secure: this.lightdashConfig.smtp.port === 465, // false for any port beside 465, other ports use STARTTLS instead.
            ...(auth ? { auth } : {}),
            requireTLS: this.lightdashConfig.smtp.secure, // Forces STARTTTLS. Recommended when port is not 465.
            tls: this.lightdashConfig.smtp.allowInvalidCertificate
                ? { rejectUnauthorized: false }
                : undefined,
            pool: true, // Enable pooled connections
            maxConnections: 5, // Maximum number of connections (default is 5)
            maxMessages: 100, // Maximum number of messages per connection (default is 100)
            connectionTimeout: SMTP_CONNECTION_CONFIG.connectionTimeout,
            greetingTimeout: SMTP_CONNECTION_CONFIG.greetingTimeout,
            socketTimeout: SMTP_CONNECTION_CONFIG.socketTimeout,
        };

        this.transporter = nodemailer.createTransport(options, {
            from: `"${this.lightdashConfig.smtp.sender.name}" <${this.lightdashConfig.smtp.sender.email}>`,
        });
        this.transporter.verify((error) => {
            if (error) {
                throw new SmptError(
                    `Failed to verify email transporter. ${error}`,
                    {
                        error,
                    },
                );
            } else {
                Logger.debug(`Email transporter verified with success`);
            }
        });

        // Custom nodemailer plugin for Handlebars template compilation
        this.transporter.use('compile', (mail, callback) => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mailData = mail.data as any;
            if (mailData.template) {
                try {
                    mailData.html = renderEmailTemplate(
                        mailData.template,
                        mailData.context || {},
                    );
                    callback();
                } catch (err) {
                    callback(err as Error);
                }
            } else {
                callback();
            }
        });
    }

    private static readonly STATIC_CID_IMAGES = [
        {
            filename: 'lightdash-logo.png',
            cid: 'lightdash-logo',
            contextKey: 'logoSrc',
            hostPath: '/lightdash-logo.png',
        },
        {
            filename: 'twitter.png',
            cid: 'twitter-logo',
            contextKey: 'twitterSrc',
            hostPath: '/twitter.png',
        },
        {
            filename: 'github.png',
            cid: 'github-logo',
            contextKey: 'githubSrc',
            hostPath: '/github.png',
        },
        {
            filename: 'linkedin.png',
            cid: 'linkedin-logo',
            contextKey: 'linkedinSrc',
            hostPath: '/linkedin.png',
        },
    ] as const;

    /**
     * Translates a resolved per-organization sender identity (email
     * whitelabelling) into nodemailer `from` / `replyTo` overrides. A null
     * identity — or a null `from` within it — leaves the instance default From
     * untouched.
     */
    private static senderMailFields(
        sender?: EmailSenderIdentity | null,
    ): Pick<Mail.Options, 'from' | 'replyTo'> {
        if (!sender) return {};
        return {
            ...(sender.from ? { from: sender.from } : {}),
            ...(sender.replyTo ? { replyTo: sender.replyTo } : {}),
        };
    }

    private async deliverMail(
        emailOptions: DeliveryMailOptions,
    ): Promise<void> {
        if (this.initPromise) {
            await this.initPromise;
        }
        if (this.transporter) {
            const maxRetries = 3;
            const baseDelay = 1000; // 1 second
            const { storedAttachments = [], ...mailOptions } = emailOptions;

            /* eslint-disable no-await-in-loop */
            for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
                // Opened per attempt, since a stream can only be sent once.
                const files = storedAttachments.map(
                    ({ filename, contentType, s3Key }) => ({
                        filename,
                        contentType,
                        content: this.openStoredFile(s3Key),
                    }),
                );
                try {
                    let info: { messageId: string };
                    try {
                        info = await this.transporter.sendMail(
                            files.length > 0
                                ? {
                                      ...mailOptions,
                                      attachments: [
                                          ...files,
                                          ...(mailOptions.attachments ?? []),
                                      ],
                                  }
                                : mailOptions,
                        );
                    } finally {
                        files.forEach(({ content }) => content.destroy());
                    }
                    Logger.debug(`Email sent: ${info.messageId}`);
                    return; // Success, exit retry loop
                } catch (error) {
                    const isLastAttempt = attempt === maxRetries;
                    // A stored file is reopened, so a failed read or a message the pool requeued can retry.
                    const isRetryableError =
                        isRetryableSmtpError(error) ||
                        (files.length > 0 &&
                            isNodemailerSmtpError(error) &&
                            error.code === 'ESTREAM');

                    if (isLastAttempt || !isRetryableError) {
                        const isFileError =
                            error instanceof Error &&
                            error.message.includes('ENOENT');
                        const errorMessage = isFileError
                            ? 'There was an unexpected error when processing the attached file. Please contact your admin or support team.'
                            : getErrorMessage(error);
                        throw new SmptError(
                            `Failed to send email after ${attempt} attempts. ${errorMessage}`,
                            {
                                error, // log the original error
                            },
                        );
                    }

                    // On the last retry attempt, try recreating the transporter to handle stale connections
                    if (
                        attempt === maxRetries - 1 &&
                        isNodemailerSmtpError(error) &&
                        (error.code === 'ECONNRESET' ||
                            error.message.includes('ECONNRESET'))
                    ) {
                        Logger.warn(
                            'Recreating email transporter due to connection reset',
                        );
                        try {
                            await this.recreateTransporter();
                        } catch (recreateError) {
                            Logger.error(
                                `Failed to recreate transporter (${describeSmtpError(recreateError)})`,
                            );
                        }
                    }

                    // Calculate exponential backoff delay
                    const delay = baseDelay * 2 ** (attempt - 1);
                    Logger.warn(
                        `Email sending failed (attempt ${attempt}/${maxRetries}), retrying in ${delay}ms (${describeSmtpError(error)})`,
                    );

                    await new Promise((resolve) => {
                        setTimeout(resolve, delay);
                    });
                }
            }
        }
    }

    private async sendEmail(
        options: DeliveryMailOptions & EmailTemplate,
    ): Promise<void> {
        const useCid = this.lightdashConfig.smtp?.inlineImageCid === true;
        const host = this.lightdashConfig.siteUrl;

        const imageSources: Record<string, string> = {};
        for (const img of EmailClient.STATIC_CID_IMAGES) {
            imageSources[img.contextKey] = useCid
                ? `cid:${img.cid}`
                : `${host}${img.hostPath}`;
        }

        const emailOptions: DeliveryMailOptions & EmailTemplate = {
            ...options,
            context: { ...options.context, ...imageSources },
            attachments: [
                ...(Array.isArray(options.attachments)
                    ? options.attachments
                    : []),
                ...(useCid
                    ? EmailClient.STATIC_CID_IMAGES.map((img) => ({
                          filename: img.filename,
                          path: path.join(
                              __dirname,
                              `./templates/${img.filename}`,
                          ),
                          cid: img.cid,
                          contentDisposition: 'inline' as const,
                      }))
                    : []),
            ],
        };

        return this.deliverMail(emailOptions);
    }

    /**
     * Sends a text-only email. No template is attached, so the compile plugin
     * leaves `html` unset and nodemailer emits a single text/plain part
     * (multipart/mixed once files are attached) — recipients never fall back to
     * an HTML alternative. The branding images are skipped for the same reason.
     */
    private async sendPlainTextEmail(
        options: DeliveryMailOptions & { text: string },
    ): Promise<void> {
        return this.deliverMail(options);
    }

    public canSendEmail() {
        return !!this.transporter;
    }

    public async closeConnections(): Promise<void> {
        if (this.transporter) {
            try {
                this.transporter.close();
                Logger.debug('Email transporter connections closed');
            } catch (error) {
                Logger.warn(`Error closing email transporter: ${error}`);
            }
        }
    }

    public async recreateTransporter(): Promise<void> {
        await this.closeConnections();

        if (this.lightdashConfig.smtp) {
            Logger.debug('Recreating email transporter');
            this.initPromise = this.createTransporter();
            await this.initPromise;
        }
    }

    public async sendPasswordRecoveryEmail(link: PasswordResetLink) {
        return this.sendEmail({
            to: link.email,
            subject: 'Reset your password',
            template: 'recoverPassword',
            context: {
                url: link.url,
                host: this.lightdashConfig.siteUrl,
            },
            text: `Forgotten your password? No worries! Just click on the link below within the next 24 hours to create a new one: ${link.url}`,
        });
    }

    public async sendGoogleSheetsErrorNotificationEmail(
        recipient: string,
        schedulerName: string,
        schedulerUrl: string,
        errorMessage?: string,
        disabledSync: boolean = true,
        correlationId?: string,
    ) {
        // Sync failure but not disabled - will be retried
        if (!this.canSendEmail()) {
            Logger.error(
                'Cannot send Google Sheets sync failure email - email transporter not configured',
                {
                    recipient: recipient ? '***@***' : undefined,
                    schedulerName,
                },
            );

            throw new Error('Email transporter not configured');
        }

        const urlWithRef = appendCorrelationRef(schedulerUrl, correlationId);

        // Sync has been disabled
        if (disabledSync) {
            return this.sendEmail({
                to: recipient,
                subject: `Google Sheets sync: "${schedulerName}" disabled due to error`,
                template: 'googleSheetsSyncDisabledNotification',
                context: {
                    host: this.lightdashConfig.siteUrl,
                    subject: 'Google Sheets Sync disabled',
                    description: `There's an error with your Google Sheets "${schedulerName}" sync. We've disabled it to prevent further errors.${errorMessage ? ` Error: ${errorMessage}` : ''}`,
                    schedulerUrl: urlWithRef,
                },
                text: `Your Google Sheets ${schedulerName} sync has been disabled due to an error${errorMessage ? `: ${errorMessage}` : ''}`,
            });
        }

        const safeName = sanitizeHtml(schedulerName);
        const message = `
            <p>Your Google Sheets sync <strong>"${safeName}"</strong> failed.</p>
            <br />
            <br />
            <br />
            ${
                errorMessage
                    ? `<p><strong>Error:</strong> ${sanitizeHtml(
                          errorMessage,
                      )}</p><br /><br />`
                    : ''
            }
            <p>Please check your <a href="${urlWithRef}">Google Sheets sync settings</a> and verify your Google Sheets connection and permissions.</p>
        `;

        return this.sendEmail({
            to: recipient,
            subject: `Failed to sync Google Sheet - "${schedulerName}"`,
            template: 'genericNotification',
            context: {
                host: this.lightdashConfig.siteUrl,
                title: 'Google Sheet sync failure',
                message,
            },
            text: `Warning: Your Google Sheets sync "${schedulerName}" failed. ${
                errorMessage ? `Error: ${errorMessage}.` : ''
            } Please check your settings at ${urlWithRef}`,
        });
    }

    public async sendScheduledDeliveryFailureEmail(
        recipient: string,
        schedulerName: string,
        schedulerUrl: string,
        errorMessage: string,
        correlationId?: string,
    ) {
        if (!this.canSendEmail()) {
            Logger.error(
                'Cannot send scheduled delivery failure email - email transporter not configured',
                {
                    recipient: recipient ? '***@***' : undefined,
                    schedulerName,
                },
            );
            throw new Error('Email transporter not configured');
        }

        const urlWithRef = appendCorrelationRef(schedulerUrl, correlationId);

        const safeName = sanitizeHtml(schedulerName);
        const message = `
            <p>Your scheduled delivery <strong>"${safeName}"</strong> failed to send.</p>
            <br />
            <br />
            <br />
            <p><strong>Error:</strong> ${sanitizeHtml(errorMessage)}</p>
            <br />
            <br />
            <p>Please check your <a href="${urlWithRef}">scheduled delivery settings</a> and try again.</p>
        `;

        return this.sendEmail({
            to: recipient,
            subject: `Failed to send scheduled delivery - "${schedulerName}"`,
            template: 'genericNotification',
            context: {
                host: this.lightdashConfig.siteUrl,
                title: 'Scheduled delivery failure',
                message,
            },
            text: `Warning: Your scheduled delivery "${schedulerName}" failed to send. Error: ${errorMessage}. Please check your settings at ${urlWithRef}`,
        });
    }

    public async sendDeliveryFailureNotificationToRecipient(
        recipient: string,
        contentName: string | null,
        contactSentence: string | null,
    ) {
        if (!this.canSendEmail()) {
            throw new MissingConfigError('Email transporter not configured');
        }

        const baseSentenceHtml = contentName
            ? `The scheduled delivery for <strong>"${sanitizeHtml(
                  contentName,
              )}"</strong> failed to run, and the delivery owner has been notified.`
            : 'A scheduled delivery failed to run, and the delivery owner has been notified.';
        const baseSentenceText = contentName
            ? `The scheduled delivery for "${contentName}" failed to run, and the delivery owner has been notified.`
            : 'A scheduled delivery failed to run, and the delivery owner has been notified.';
        const appendedHtml = contactSentence
            ? ` ${sanitizeHtml(contactSentence)}`
            : '';
        const appendedText = contactSentence ? ` ${contactSentence}` : '';

        return this.sendEmail({
            to: recipient,
            subject: contentName
                ? `Scheduled delivery failed - "${contentName}"`
                : 'Scheduled delivery failed',
            template: 'genericNotification',
            context: {
                host: this.lightdashConfig.siteUrl,
                title: 'Scheduled delivery failure',
                message: `<p>${baseSentenceHtml}${appendedHtml}</p>`,
            },
            text: `${baseSentenceText}${appendedText}`,
        });
    }

    public async sendScheduledDeliveryTargetFailureEmail(
        recipient: string,
        schedulerName: string,
        schedulerUrl: string,
        deliveryType: 'slack' | 'email' | 'msteams' | 'googlechat',
        failedTargets: { target: string; error?: string }[],
        totalTargets: number,
    ) {
        if (!this.canSendEmail()) {
            Logger.error(
                'Cannot send delivery target failure email - email transporter not configured',
                {
                    recipient: recipient ? '***@***' : undefined,
                    schedulerName,
                },
            );
            throw new Error('Email transporter not configured');
        }

        const failedCount = failedTargets.length;
        const isPartial = failedCount < totalTargets;

        const deliveryTypeLabel =
            deliveryType === 'msteams' ? 'Microsoft Teams' : deliveryType;

        const targetList = failedTargets
            .map(
                (t) =>
                    `<li>${sanitizeHtml(t.target)}${
                        t.error ? ` error: ${sanitizeHtml(t.error)}` : ''
                    }</li>`,
            )
            .join('');

        const safeName = sanitizeHtml(schedulerName);
        const message = `
            <p>Your scheduled delivery <strong>"${safeName}"</strong> failed to deliver to ${failedCount} of ${totalTargets} ${deliveryTypeLabel} target${
                totalTargets > 1 ? 's' : ''
            }.</p>
            <br />
            <br />
            <p><strong>Failed targets:</strong></p> 
            <ul>${targetList}</ul>
            <br />
            <p>Please check your <a href="${schedulerUrl}" target="_blank">scheduled delivery settings</a>.</p>
        `;

        return this.sendEmail({
            to: recipient,
            subject: `${
                isPartial ? 'Partial delivery failure' : 'Delivery failed'
            } - "${schedulerName}"`,
            template: 'genericNotification',
            context: {
                host: this.lightdashConfig.siteUrl,
                title: isPartial
                    ? 'Partial delivery failure'
                    : 'Scheduled delivery failure',
                message,
            },
            text: `Warning: Your scheduled delivery "${schedulerName}" failed to deliver to ${failedCount} ${deliveryTypeLabel} target${
                failedCount > 1 ? 's' : ''
            }. Check settings at ${schedulerUrl}`,
        });
    }

    public async sendInviteEmail(
        userThatInvited: Pick<
            SessionUser,
            'firstName' | 'lastName' | 'email' | 'organizationName'
        >,
        invite: InviteLink,
    ) {
        const inviteUrl = `${invite.inviteUrl}?from=email`;
        const expirationLabel = getInviteExpirationLabel(invite.expiresAt);
        switch (invite.purpose) {
            case InviteLinkPurpose.Member:
                return this.sendEmail({
                    to: invite.email,
                    subject: `You've been invited to join Lightdash`,
                    template: 'invitation',
                    context: {
                        orgName: userThatInvited.organizationName,
                        inviteUrl,
                        host: this.lightdashConfig.siteUrl,
                        expirationLabel,
                    },
                    text: `Your teammates at ${userThatInvited.organizationName} are using Lightdash to discover and share data insights. Click on the link below within the next ${expirationLabel} to join your team and start exploring your data! ${inviteUrl}`,
                });
            case InviteLinkPurpose.Setup: {
                const inviterName =
                    `${userThatInvited.firstName} ${userThatInvited.lastName}`.trim() ||
                    userThatInvited.email ||
                    'A teammate';
                return this.sendEmail({
                    to: invite.email,
                    subject: `${inviterName} needs your help setting up Lightdash for ${userThatInvited.organizationName}`,
                    template: 'setupInvitation',
                    context: {
                        inviterName,
                        orgName: userThatInvited.organizationName,
                        inviteUrl,
                        host: this.lightdashConfig.siteUrl,
                        expirationLabel,
                    },
                    text: `${inviterName} is setting up Lightdash for ${userThatInvited.organizationName} and needs someone with data-warehouse access to connect their data. Lightdash is the Agentic BI platform for modern data teams — build and manage analytics straight from the tools you already use, with AI handling the busywork. Built on dbt. Loved by developers. Actually used by businesses. Accept the invite and we'll take you straight to connecting ${userThatInvited.organizationName}'s data warehouse — the last step before your team can start asking questions of their data. This link is valid for the next ${expirationLabel}. ${inviteUrl}`,
                });
            }
            default:
                return assertUnreachable(
                    invite.purpose,
                    `Unknown invite link purpose: ${invite.purpose}`,
                );
        }
    }

    public async sendProjectAccessEmail(
        userThatInvited: Pick<SessionUser, 'firstName' | 'lastName'>,
        projectMember:
            | CreateProjectMember
            | { email: string; customRoleName: string },
        projectName: string,
        projectUrl: string,
    ) {
        let roleAction = '';
        if ('customRoleName' in projectMember) {
            roleAction = ``;
        } else {
            switch (projectMember.role) {
                case ProjectMemberRole.VIEWER:
                    roleAction = 'view';
                    break;
                case ProjectMemberRole.INTERACTIVE_VIEWER:
                    roleAction = 'explore';
                    break;
                case ProjectMemberRole.EDITOR:
                case ProjectMemberRole.DEVELOPER:
                    roleAction = 'edit';
                    break;
                case ProjectMemberRole.ADMIN:
                    roleAction = 'manage';
                    break;
                default:
                    const nope: never = projectMember.role;
            }
        }

        return this.sendEmail({
            to: projectMember.email,
            subject: `${userThatInvited.firstName} ${userThatInvited.lastName} invited you to ${projectName}`,
            template: 'projectAccess',
            context: {
                inviterName: `${userThatInvited.firstName} ${userThatInvited.lastName}`,
                projectUrl,
                host: this.lightdashConfig.siteUrl,
                projectName,
                roleAction,
            },
            text: `${userThatInvited.firstName} ${userThatInvited.lastName} has invited you to ${roleAction} this project: ${projectUrl}`,
        });
    }

    public async sendImageNotificationEmail(
        recipient: string,
        subject: string,
        title: string,
        description: string,
        message: string | undefined,
        date: string,
        frequency: string,
        imageUrl: string | undefined,
        url: string,
        schedulerUrl: string,
        includeLinks: boolean,
        pdfS3Key?: string,
        expirationDays?: number,
        deliveryType: string = 'Scheduled delivery',
        imageBuffer?: Buffer,
        sender?: EmailSenderIdentity | null,
        plainText?: PlainTextEmailMode,
        fitImageToWidth: boolean = false,
    ) {
        const pdf: StoredAttachment | undefined = pdfS3Key
            ? {
                  filename: `${title}.pdf`,
                  contentType: 'application/pdf',
                  s3Key: pdfS3Key,
              }
            : undefined;

        if (plainText) {
            return this.sendPlainTextEmail({
                ...EmailClient.senderMailFields(sender),
                to: recipient,
                subject,
                text: buildPlainTextEmailBody({
                    title,
                    message,
                    cadence: plainText.cadence,
                    // The chart image only exists inside the HTML body, so it
                    // is offered as a link unless a PDF carries it.
                    downloads:
                        !pdf && imageUrl
                            ? [{ filename: `${title}.png`, url: imageUrl }]
                            : [],
                    noResults: false,
                }),
                storedAttachments: pdf ? [pdf] : undefined,
            });
        }

        const useCidImage =
            this.lightdashConfig.smtp?.inlineImageCid === true &&
            imageBuffer !== undefined;

        const attachments: Array<{
            filename: string;
            path?: string;
            content?: Buffer;
            contentType?: string;
            cid?: string;
            contentDisposition?: 'inline' | 'attachment';
        }> = [];

        if (useCidImage) {
            attachments.push({
                filename: 'chart-image.png',
                content: imageBuffer,
                cid: 'chart-image',
                contentDisposition: 'inline',
            });
        }

        return this.sendEmail({
            ...EmailClient.senderMailFields(sender),
            to: recipient,
            subject,
            template: 'imageNotification',
            context: {
                title,
                hasMessage: !!message,
                message: message && sanitizeHtml(marked(message)),
                fitImageToWidth,
                imageUrl: useCidImage ? 'cid:chart-image' : imageUrl,
                description,
                date,
                frequency,
                url,
                host: this.lightdashConfig.siteUrl,
                schedulerUrl,
                expirationDays,
                expirationDaysLabel:
                    expirationDays !== undefined
                        ? `${expirationDays} ${expirationDays === 1 ? 'day' : 'days'}`
                        : undefined,
                deliveryType,
                includeLinks,
            },
            text: title,
            attachments: attachments.length > 0 ? attachments : undefined,
            storedAttachments: pdf ? [pdf] : undefined,
        });
    }

    public async sendChartCsvNotificationEmail(
        recipient: string,
        subject: string,
        title: string,
        description: string,
        message: string | undefined,
        date: string,
        frequency: string,
        attachment: AttachmentUrl,
        url: string,
        schedulerUrl: string,
        includeLinks: boolean,
        expirationDays?: number,
        asAttachment?: boolean,
        format?: SchedulerFormat,
        sender?: EmailSenderIdentity | null,
        plainText?: PlainTextEmailMode,
    ) {
        const csvUrl = attachment.path;
        const noResults = attachment.path === '#no-results';
        const attachments =
            asAttachment &&
            (attachment.localPath || attachment.path) &&
            !noResults
                ? [EmailClient.createFileAttachment(attachment, format)]
                : undefined;

        if (plainText) {
            return this.sendPlainTextEmail({
                ...EmailClient.senderMailFields(sender),
                to: recipient,
                subject,
                text: buildPlainTextEmailBody({
                    title,
                    message,
                    cadence: plainText.cadence,
                    downloads:
                        attachments || noResults
                            ? []
                            : [
                                  {
                                      filename: attachment.filename,
                                      url: csvUrl,
                                  },
                              ],
                    noResults,
                }),
                attachments,
            });
        }

        return this.sendEmail({
            ...EmailClient.senderMailFields(sender),
            to: recipient,
            subject,
            template: 'chartCsvNotification',
            context: {
                title,
                description,
                hasMessage: !!message,
                message: message && sanitizeHtml(marked(message)),
                date,
                frequency,
                url,
                csvUrl,
                truncated: attachment.truncated,
                noResults: attachment.path === '#no-results',
                maxCells: this.lightdashConfig.query.csvCellsLimit,
                host: this.lightdashConfig.siteUrl,
                schedulerUrl,
                expirationDays,
                expirationDaysLabel:
                    expirationDays !== undefined
                        ? `${expirationDays} ${expirationDays === 1 ? 'day' : 'days'}`
                        : undefined,
                includeLinks,
                hasAttachment: attachments && attachments.length > 0,
                attachmentCount: attachments?.length || 0,
            },
            text: title,
            attachments,
        });
    }

    public async sendDashboardCsvNotificationEmail(
        recipient: string,
        subject: string,
        title: string,
        description: string,
        message: string | undefined,
        date: string,
        frequency: string,
        attachments: AttachmentUrl[],
        url: string,
        schedulerUrl: string,
        includeLinks: boolean,
        expirationDays?: number,
        asAttachment?: boolean,
        format?: SchedulerFormat,
        failures?: PartialFailure[],
        notices?: DeliveryNotice[],
        sender?: EmailSenderIdentity | null,
        isApp: boolean = false,
        plainText?: PlainTextEmailMode,
    ) {
        // App deliveries carry the query label; dashboards fall back to the
        // (timestamped) download filename.
        const withDisplayName = (attachment: AttachmentUrl) => ({
            ...attachment,
            displayName: attachment.chartName ?? attachment.filename,
        });

        const csvUrls = attachments
            .filter((attachment) => !attachment.truncated)
            .map(withDisplayName);

        const truncatedCsvUrls = attachments
            .filter((attachment) => attachment.truncated)
            .map(withDisplayName);

        const attachableCsvUrls = csvUrls.filter(
            (attachment) =>
                (attachment.localPath || attachment.path) &&
                attachment.path !== '#no-results',
        );

        const emailAttachments = asAttachment
            ? attachableCsvUrls.map((attachment) =>
                  EmailClient.createFileAttachment(attachment, format),
              )
            : undefined;

        const allChartsFailed =
            csvUrls.length === 0 && failures && failures.length > 0;

        if (plainText) {
            const attached = new Set(asAttachment ? attachableCsvUrls : []);
            return this.sendPlainTextEmail({
                ...EmailClient.senderMailFields(sender),
                to: recipient,
                subject,
                text: buildPlainTextEmailBody({
                    title,
                    message,
                    cadence: plainText.cadence,
                    downloads: [...csvUrls, ...truncatedCsvUrls]
                        .filter(
                            (csvAttachment) =>
                                csvAttachment.path !== '#no-results' &&
                                !attached.has(csvAttachment),
                        )
                        .map((csvAttachment) => ({
                            filename: csvAttachment.displayName,
                            url: csvAttachment.path,
                        })),
                    noResults: csvUrls.length === 0,
                }),
                attachments: emailAttachments,
            });
        }

        return this.sendEmail({
            ...EmailClient.senderMailFields(sender),
            to: recipient,
            subject,
            template: 'dashboardCsvNotification',
            context: {
                title,
                description,
                resultsHeadline: isApp
                    ? 'The latest results for the queries in this app are ready to download!'
                    : 'The latest results for the charts in this dashboard are ready to download!',
                hasMessage: !!message,
                message: message && sanitizeHtml(marked(message)),
                date,
                frequency,
                csvUrls,
                truncatedCsvUrls,
                truncated: truncatedCsvUrls.length > 0,
                maxCells: this.lightdashConfig.query.csvCellsLimit,
                url,
                host: this.lightdashConfig.siteUrl,
                schedulerUrl,
                expirationDays,
                expirationDaysLabel:
                    expirationDays !== undefined
                        ? `${expirationDays} ${expirationDays === 1 ? 'day' : 'days'}`
                        : undefined,
                includeLinks,
                hasAttachments: emailAttachments && emailAttachments.length > 0,
                attachmentCount: emailAttachments?.length || 0,
                failures: failures?.map(toEmailFailureFields),
                failureCountPhrase: failures
                    ? buildFailureCountPhrase(failures)
                    : undefined,
                hasFailures: failures && failures.length > 0,
                notices,
                hasNotices: notices && notices.length > 0,
                allChartsFailed,
            },
            text: title,
            attachments: emailAttachments,
        });
    }

    async sendOneTimePasscodeEmail({
        recipient,
        passcode,
    }: {
        recipient: string;
        passcode: string;
    }): Promise<void> {
        const subject = 'Verify your email address';
        const text = `
        Verify your email address by entering the following passcode in Lightdash: ${passcode}
            `;
        return this.sendEmail({
            to: recipient,
            subject,
            template: 'oneTimePasscode',
            context: {
                passcode,
                title: subject,
                host: this.lightdashConfig.siteUrl,
            },
            text,
        });
    }

    async sendDomainVerificationEmail({
        recipient,
        passcode,
        domain,
    }: {
        recipient: string;
        passcode: string;
        domain: string;
    }): Promise<void> {
        const subject = `Verify your domain ${domain}`;
        const text = `Verify that your organization owns ${domain} by entering the following passcode in Lightdash: ${passcode}`;
        return this.sendEmail({
            to: recipient,
            subject,
            template: 'domainVerification',
            context: {
                passcode,
                domain,
                title: subject,
                host: this.lightdashConfig.siteUrl,
            },
            text,
        });
    }

    public async sendSchedulerModifiedByOtherUserEmail({
        recipient,
        modifyingUserName,
        schedulerName,
        actionVerb,
        timestamp,
        resourceUrl,
    }: {
        recipient: string;
        modifyingUserName: string;
        schedulerName: string;
        actionVerb: 'updated' | 'deleted' | 'enabled' | 'disabled';
        timestamp: string;
        resourceUrl: string | undefined;
    }) {
        const safeModifier = sanitizeHtml(modifyingUserName);
        const safeName = sanitizeHtml(schedulerName);
        const message = `
            <p style="margin: 0 0 12px 0;">
                <strong>${safeModifier}</strong>
                ${actionVerb} your scheduled delivery
                <strong>&ldquo;${safeName}&rdquo;</strong>
                on ${sanitizeHtml(timestamp)}.
            </p>${
                resourceUrl
                    ? `\n            <p style="margin: 0;"><a href="${resourceUrl}" style="color: #7262FF; text-decoration: underline;">View the scheduled delivery</a></p>`
                    : ''
            }
        `;
        return this.sendEmail({
            to: recipient,
            subject: `Your scheduled delivery "${schedulerName}" was ${actionVerb}`,
            template: 'genericNotification',
            context: {
                title: `Your scheduled delivery was ${actionVerb}`,
                message,
                host: this.lightdashConfig.siteUrl,
            },
            text: `${modifyingUserName} ${actionVerb} your scheduled delivery "${schedulerName}" on ${timestamp}.${
                resourceUrl ? ` View it at ${resourceUrl}` : ''
            }`,
        });
    }

    public async sendGenericNotificationEmail(
        to: string[],
        subject: string,
        title: string,
        message: string,
        attachments?: Mail.Attachment[],
        text = `${title}\n\n${message}`,
    ) {
        return this.sendEmail({
            to,
            subject,
            template: 'genericNotification',
            context: {
                title,
                message: sanitizeHtml(marked(message)),
                host: this.lightdashConfig.siteUrl,
            },
            text,
            attachments,
        });
    }

    /** Tells the owner of an account that a way to sign in to it changed. */
    public async sendAccountSecurityEmail({
        recipient,
        change,
        changedAt,
        personalAccessTokenUuid,
    }: {
        recipient: string;
        change: AccountSecurityChange;
        changedAt: Date;
        personalAccessTokenUuid?: string;
    }): Promise<void> {
        const { title, description, advice } = ACCOUNT_SECURITY_EMAILS[change];
        const { host } = new URL(this.lightdashConfig.siteUrl);
        const time = `${changedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
        const message = [
            `${description} The change was made on ${host} at ${time}.`,
            ...(personalAccessTokenUuid
                ? [`Token UUID: ${personalAccessTokenUuid}`]
                : []),
            advice,
        ].join('\n\n');
        return this.sendGenericNotificationEmail(
            [recipient],
            title,
            title,
            message,
        );
    }

    private static getAdminChangeNotificationText(
        payload: AdminNotificationPayload,
        isRemoval: boolean,
    ): string {
        const changedByName = payload.changedBy.isServiceAccount
            ? `Service Account: ${payload.changedBy.serviceAccountDescription}`
            : `${payload.changedBy.firstName} ${payload.changedBy.lastName}`;

        if (payload.targetUser) {
            const targetName = `${payload.targetUser.firstName} ${payload.targetUser.lastName}`;
            const action = isRemoval ? 'removed as admin' : 'added as admin';
            return `${targetName} was ${action} by ${changedByName}`;
        }

        if (payload.type === AdminNotificationType.CONNECTION_SETTINGS_CHANGE) {
            return `Connection settings updated by ${changedByName}`;
        }

        return `Settings changed by ${changedByName}`;
    }

    public async sendAdminChangeNotificationEmail(
        recipients: string[],
        payload: AdminNotificationPayload,
    ): Promise<void> {
        const subjectMap: Record<AdminNotificationType, string> = {
            [AdminNotificationType.ORG_ADMIN_ADDED]: 'Organization Admin Added',
            [AdminNotificationType.ORG_ADMIN_REMOVED]:
                'Organization Admin Removed',
            [AdminNotificationType.PROJECT_ADMIN_ADDED]: 'Project Admin Added',
            [AdminNotificationType.PROJECT_ADMIN_REMOVED]:
                'Project Admin Removed',
            [AdminNotificationType.CONNECTION_SETTINGS_CHANGE]:
                'Connection Settings Changed',
        };

        const templateMap: Record<AdminNotificationType, string> = {
            [AdminNotificationType.ORG_ADMIN_ADDED]: 'adminChangeNotification',
            [AdminNotificationType.ORG_ADMIN_REMOVED]:
                'adminChangeNotification',
            [AdminNotificationType.PROJECT_ADMIN_ADDED]:
                'adminChangeNotification',
            [AdminNotificationType.PROJECT_ADMIN_REMOVED]:
                'adminChangeNotification',
            [AdminNotificationType.CONNECTION_SETTINGS_CHANGE]:
                'connectionSettingsChange',
        };

        const projectContext = payload.projectName
            ? `${payload.projectName} - ${payload.organizationName}`
            : payload.organizationName;

        const isRemoval =
            payload.type === AdminNotificationType.ORG_ADMIN_REMOVED ||
            payload.type === AdminNotificationType.PROJECT_ADMIN_REMOVED;
        const isConnectionChange =
            payload.type === AdminNotificationType.CONNECTION_SETTINGS_CHANGE;

        return this.sendEmail({
            bcc: recipients,
            subject: `[Lightdash] ${
                subjectMap[payload.type]
            } - ${projectContext}`,
            template: templateMap[payload.type],
            context: {
                type: payload.type,
                organizationName: payload.organizationName,
                projectName: payload.projectName,
                changedBy: payload.changedBy,
                targetUser: payload.targetUser,
                timestamp: payload.timestamp.toISOString(),
                settingsUrl: payload.settingsUrl,
                host: this.lightdashConfig.siteUrl,
                isRemoval,
                isConnectionChange,
            },
            text: EmailClient.getAdminChangeNotificationText(
                payload,
                isRemoval,
            ),
        });
    }
}
