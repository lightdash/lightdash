import { ForbiddenError, LightdashError } from '@lightdash/common';
import { GoogleAuth } from 'google-auth-library';
import prometheus from 'prom-client';
import { type LightdashConfig } from '../../config/parseConfig';
import Logger from '../../logging/logger';

const googleAuth = new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
});

const verificationMetricName = 'lightdash_recaptcha_verifications_total';
const verificationOutcomes = ['passed', 'rejected', 'unavailable'] as const;
const recaptchaActions = [
    'password_reset',
    'password_login',
    'login_email_otp_request',
    'login_options',
    'signup_email_otp_request',
    'signup_password',
    'organization_create',
] as const;
type RecaptchaAction = (typeof recaptchaActions)[number];

function getVerificationCounter(): prometheus.Counter<'action' | 'outcome'> {
    const metric = prometheus.register.getSingleMetric(verificationMetricName);
    return metric instanceof prometheus.Counter
        ? metric
        : new prometheus.Counter({
              name: verificationMetricName,
              help: 'Total reCAPTCHA verification attempts by action and outcome',
              labelNames: ['action', 'outcome'],
          });
}

export function initializeRecaptchaMetrics(): void {
    const counter = getVerificationCounter();
    // Seed the deployed actions so their first verification has a scrape baseline.
    for (const action of recaptchaActions) {
        for (const outcome of verificationOutcomes) {
            counter.inc({ action, outcome }, 0);
        }
    }
}

function recordVerification(
    action: string,
    outcome: (typeof verificationOutcomes)[number],
): void {
    try {
        getVerificationCounter().inc({ action, outcome });
    } catch {
        Logger.warn('Failed to record reCAPTCHA verification metric', {
            action,
        });
    }
}

type Assessment = {
    tokenProperties?: { valid?: boolean; hostname?: string; action?: string };
    riskAnalysis?: { score?: number };
};

export async function verifyRecaptcha({
    hostname,
    projectId,
    siteKey,
    token,
    expectedAction,
    minimumScore,
}: {
    hostname: string;
    projectId: string;
    siteKey: string;
    token: string | undefined;
    expectedAction: string;
    minimumScore: number;
}): Promise<void> {
    const verificationFailed = 'Verification failed. Please try again.';
    if (typeof token !== 'string' || !token.trim()) {
        recordVerification(expectedAction, 'rejected');
        throw new ForbiddenError(verificationFailed);
    }

    let assessment: Assessment;
    try {
        const response = await googleAuth.request<Assessment>({
            url: `https://recaptchaenterprise.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/assessments`,
            method: 'POST',
            data: { event: { token, siteKey, expectedAction } },
            timeout: 5000,
            retry: false,
        });
        assessment = response.data;
    } catch {
        recordVerification(expectedAction, 'unavailable');
        Logger.warn('reCAPTCHA assessment unavailable', { expectedAction });
        throw new LightdashError({
            name: 'RecaptchaUnavailable',
            statusCode: 503,
            message:
                'Verification is temporarily unavailable. Please try again.',
            data: {},
        });
    }

    const score = assessment?.riskAnalysis?.score;
    if (
        assessment?.tokenProperties?.valid !== true ||
        assessment.tokenProperties.hostname !== hostname ||
        assessment.tokenProperties.action !== expectedAction ||
        typeof score !== 'number' ||
        !Number.isFinite(score) ||
        score < minimumScore
    ) {
        recordVerification(expectedAction, 'rejected');
        throw new ForbiddenError(verificationFailed);
    }
    recordVerification(expectedAction, 'passed');
}

export async function verifyRecaptchaIfEnabled(
    config: Pick<LightdashConfig, 'auth' | 'siteUrl'>,
    token: string | undefined,
    expectedAction: RecaptchaAction,
): Promise<void> {
    const { recaptcha } = config.auth;
    if (!recaptcha?.enabled) {
        return;
    }
    await verifyRecaptcha({
        siteKey: recaptcha.siteKey,
        projectId: recaptcha.projectId,
        token,
        expectedAction,
        minimumScore: 0.5,
        hostname: new URL(config.siteUrl).hostname,
    });
}
