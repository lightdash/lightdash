import { ParameterError } from '@lightdash/common';
import { REDACTED_WEBHOOK_URL } from './redactWebhookUrl';
import { validatePublicHttpUrl } from './ssrfProtection';

describe('REDACTED_WEBHOOK_URL', () => {
    it('is rejected by webhook validation if posted back', async () => {
        await expect(
            validatePublicHttpUrl(REDACTED_WEBHOOK_URL, { context: 'webhook' }),
        ).rejects.toThrow(ParameterError);
    });
});
