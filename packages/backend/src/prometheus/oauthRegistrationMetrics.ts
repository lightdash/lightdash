import prometheus from 'prom-client';

export const oauthDynamicApprovalResources = ['mcp', 'other'] as const;

export const oauthDynamicRegistrations = new prometheus.Counter({
    name: 'lightdash_oauth_dynamic_registrations_total',
    help: 'Successfully saved dynamic OAuth clients',
    registers: [],
});

export const oauthDynamicFirstApprovals = new prometheus.Counter({
    name: 'lightdash_oauth_dynamic_first_approvals_total',
    help: 'First approvals of dynamically registered OAuth clients',
    labelNames: ['resource'],
    registers: [],
});

export const oauthDynamicApprovalTime = new prometheus.Histogram({
    name: 'lightdash_oauth_dynamic_registration_to_approval_seconds',
    help: 'Time between dynamic client registration and first approval',
    labelNames: ['resource'],
    buckets: [15, 30, 60, 120, 300, 900, 3600, 86400],
    registers: [],
});

export const oauthDynamicExpiryRefusals = new prometheus.Counter({
    name: 'lightdash_oauth_dynamic_expiry_refusals_total',
    help: 'Signed-in authorization attempts refused because the client registration expired',
    registers: [],
});

export function initializeOauthRegistrationMetrics(): void {
    // Seed labelled series at zero so the first scrape is a baseline, not the first approval.
    for (const resource of oauthDynamicApprovalResources) {
        oauthDynamicFirstApprovals.inc({ resource }, 0);
        oauthDynamicApprovalTime.zero({ resource });
    }
}
