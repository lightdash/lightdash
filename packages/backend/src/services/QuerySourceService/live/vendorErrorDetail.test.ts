import { ApiConnectorType } from '@lightdash/common';
import { toHubspotError } from './integrations/hubspot/api';
import { toLinkedInApiError } from './integrations/linkedInAds/api';
import { toPostHogError } from './integrations/postHog/api';
import { runPostHogQuery } from './integrations/postHog/run';
import { toPylonError } from './integrations/pylon/api';
import { toSupabaseError } from './integrations/supabase/api';
import type { LiveHttpResponse } from './types';

// What a vendor may send where its short error text goes: long, over
// several lines
const LONG_TEXT = `first line\nsecond line ${'x'.repeat(50_000)}`;
// Our own sentences run to a few hundred characters; the vendor's part is
// capped at 200
const MAX_MESSAGE_LENGTH = 800;

const respond = (status: number, body: unknown): LiveHttpResponse => ({
    status,
    headers: {},
    body,
});

const POSTHOG = {
    connector: ApiConnectorType.POSTHOG,
    projectId: '42',
} as const;

describe('vendor error text in a live source error', () => {
    it.each<[string, (status: number) => Error]>([
        [
            'HubSpot',
            (status) =>
                toHubspotError(
                    respond(status, { message: LONG_TEXT }),
                    undefined,
                    'admin',
                ),
        ],
        [
            'Pylon',
            (status) =>
                toPylonError(
                    respond(status, {
                        message: LONG_TEXT,
                        errors: [LONG_TEXT, { message: LONG_TEXT }],
                    }),
                ),
        ],
        [
            'Pylon, a text body',
            (status) => toPylonError(respond(status, LONG_TEXT)),
        ],
        [
            'LinkedIn Ads',
            (status) =>
                toLinkedInApiError(
                    respond(status, { message: LONG_TEXT }),
                    '1',
                ),
        ],
        [
            'PostHog',
            (status) =>
                toPostHogError(respond(status, { detail: LONG_TEXT }), POSTHOG),
        ],
        [
            'Supabase',
            (status) =>
                toSupabaseError(
                    respond(status, {
                        message: LONG_TEXT,
                        details: LONG_TEXT,
                        hint: LONG_TEXT,
                    }),
                ),
        ],
    ])('is one short line for %s on every status', (_label, toError) => {
        [400, 401, 403, 404, 429, 500].forEach((status) => {
            const { message } = toError(status);
            expect(message.length).toBeLessThan(MAX_MESSAGE_LENGTH);
            expect(message).not.toContain('\n');
        });
        // The vendor's words are still there, cut short
        expect(toError(400).message).toContain('first line second line');
    });

    it('is one short line when PostHog reports a failed query in a 200', async () => {
        const send = vi.fn(async () => respond(200, { error: LONG_TEXT }));
        const failure = await runPostHogQuery({
            settings: POSTHOG,
            request: 'SELECT 1',
            limit: 10,
            runtime: { send },
        } as never).catch((error: Error) => error);
        expect(failure).toBeInstanceOf(Error);
        const { message } = failure as Error;
        expect(message.length).toBeLessThan(MAX_MESSAGE_LENGTH);
        expect(message).not.toContain('\n');
    });
});

describe('a HubSpot 403', () => {
    const MISSING_SCOPE = respond(403, {
        status: 'error',
        message: 'This app hasn’t been granted all required scopes',
        category: 'MISSING_SCOPES',
        errors: [
            {
                message: 'One or more of the following scopes are required.',
                context: { requiredGranularScopes: ['crm.objects.leads.read'] },
            },
        ],
    });

    it('tells someone querying the source to ask an admin, without its scopes', () => {
        const { message } = toHubspotError(MISSING_SCOPE);
        expect(message).toContain('Ask an admin');
        expect(message).not.toContain('crm.');
    });

    it('names the scopes for someone who manages the source', () => {
        const { message } = toHubspotError(MISSING_SCOPE, undefined, 'admin');
        expect(message).toContain('crm.objects.deals.read');
    });
});
