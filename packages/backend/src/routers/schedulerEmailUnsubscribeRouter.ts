import { Router } from 'express';
import { createHash } from 'node:crypto';
import { unauthorisedInDemo } from '../controllers/authentication/middlewares';

export const schedulerEmailUnsubscribeRouter = Router();

const confirmationScript = `
const token = window.location.hash.slice(1);
if (token) {
    const form = document.getElementById('unsubscribe');
    form.elements.token.value = token;
    form.hidden = false;
    document.getElementById('missing-link').hidden = true;
    window.history.replaceState(null, '', window.location.pathname);
}
`;

const pageStyles = `
:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
main { max-width: 32rem; margin: 12vh auto 0; padding: 0 1.25rem; }
h1 { font-size: 1.5rem; }
p { line-height: 1.5; }
button { font: inherit; padding: 0.5rem 1rem; cursor: pointer; }
`;

const cspHash = (source: string): string =>
    `'sha256-${createHash('sha256').update(source).digest('base64')}'`;

const renderPage = (title: string, content: string): string => `<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
    <style>${pageStyles}</style>
</head>
<body>
    <main>
        <h1>${title}</h1>
        ${content}
    </main>
</body>
</html>`;

schedulerEmailUnsubscribeRouter.use((_req, res, next) => {
    res.set({
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': `default-src 'none'; script-src ${cspHash(confirmationScript)}; style-src ${cspHash(pageStyles)}; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    });
    next();
});

schedulerEmailUnsubscribeRouter.get('/', (_req, res) => {
    // Keep the token in the URL fragment so it stays out of HTTP request URLs.
    res.type('html').send(
        renderPage(
            'Unsubscribe from this delivery',
            `<p id="missing-link">Open the unsubscribe link from your delivery email.</p>
        <form id="unsubscribe" method="post" hidden>
            <p>Stop receiving future emails from this scheduled delivery.</p>
            <input type="hidden" name="token">
            <button type="submit">Unsubscribe</button>
        </form>
        <script>${confirmationScript}</script>`,
        ),
    );
});

schedulerEmailUnsubscribeRouter.post(
    '/',
    unauthorisedInDemo,
    async (req, res, next) => {
        try {
            const service = req.services.getSchedulerService();
            const schedulerUuid = await service.unsubscribeEmailTarget(
                req.body?.token,
            );
            if (!schedulerUuid) {
                res.status(404)
                    .type('html')
                    .send(
                        renderPage(
                            'Unsubscribe link unavailable',
                            '<p>This link is no longer valid. You may already have unsubscribed.</p>',
                        ),
                    );
                return;
            }

            const deliveryUrl = req.user
                ? await service.getUnsubscribedDeliveryUrl(
                      schedulerUuid,
                      req.user,
                  )
                : undefined;
            if (deliveryUrl) {
                res.redirect(303, deliveryUrl);
                return;
            }

            res.type('html').send(
                renderPage(
                    'Unsubscribed',
                    '<p>You’ll no longer receive emails from this scheduled delivery.</p>',
                ),
            );
        } catch (error) {
            next(error);
        }
    },
);
