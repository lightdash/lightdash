import express from 'express';
import { JSDOM } from 'jsdom';
import fetch from 'node-fetch';
import { once } from 'node:events';
import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { createRestrictUnverifiedSessionMiddleware } from '../middlewares/restrictUnverifiedSession/restrictUnverifiedSession';
import { type SchedulerService } from '../services/SchedulerService/SchedulerService';
import { SCHEDULER_EMAIL_UNSUBSCRIBE_PATH } from '../utils/schedulerEmailUnsubscribe';
import { schedulerEmailUnsubscribeRouter } from './schedulerEmailUnsubscribeRouter';

describe('scheduled delivery unsubscribe route', () => {
    const unsubscribeEmailTarget =
        vi.fn<SchedulerService['unsubscribeEmailTarget']>();
    const getUnsubscribedDeliveryUrl =
        vi.fn<SchedulerService['getUnsubscribedDeliveryUrl']>();
    const user = {
        userUuid: 'user-id',
        isEmailVerified: false,
    } as Express.User;
    let server: Server;
    let url: string;

    beforeAll(async () => {
        const app = express();
        app.use(express.urlencoded({ extended: false }));
        app.use((req, _res, next) => {
            if (req.header('test-session')) req.user = user;
            req.services = {
                getSchedulerService: () => ({
                    unsubscribeEmailTarget,
                    getUnsubscribedDeliveryUrl,
                }),
            } as unknown as typeof req.services;
            next();
        });
        app.use(
            createRestrictUnverifiedSessionMiddleware({ hasEmailClient: true }),
        );
        app.use(
            SCHEDULER_EMAIL_UNSUBSCRIBE_PATH,
            schedulerEmailUnsubscribeRouter,
        );
        server = app.listen(0, '127.0.0.1');
        await once(server, 'listening');
        url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${SCHEDULER_EMAIL_UNSUBSCRIBE_PATH}`;
    });

    afterAll(() => server?.close());
    beforeEach(() => vi.resetAllMocks());

    const submit = (token: string, loggedIn = false) =>
        fetch(url, {
            method: 'POST',
            body: new URLSearchParams({ token }),
            redirect: 'manual',
            headers: loggedIn ? { 'test-session': 'true' } : {},
        });

    it('opens the email link without changing the subscription', async () => {
        const link = `${url}#email-token`;
        const response = await fetch(link);
        const dom = new JSDOM(await response.text(), {
            url: link,
            runScripts: 'outside-only',
        });
        const script = dom.window.document.querySelector('script');
        dom.window.eval(script?.textContent ?? '');

        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(response.headers.get('referrer-policy')).toBe('no-referrer');
        expect(dom.window.document.querySelector('input')?.value).toBe(
            'email-token',
        );
        expect(dom.window.document.querySelector('form')?.hidden).toBe(false);
        expect(dom.window.location.hash).toBe('');
        expect(unsubscribeEmailTarget).not.toHaveBeenCalled();
        dom.window.close();
    });

    it('confirms an unsubscribe without requiring a session', async () => {
        unsubscribeEmailTarget.mockResolvedValue('scheduler-id');
        const response = await submit('email-token');

        expect(response.status).toBe(200);
        expect(await response.text()).toContain('<h1>Unsubscribed</h1>');
        expect(unsubscribeEmailTarget).toHaveBeenCalledWith('email-token');
        expect(getUnsubscribedDeliveryUrl).not.toHaveBeenCalled();
    });

    it('redirects a signed-in user when the delivery is accessible', async () => {
        const deliveryUrl =
            'https://example.com/projects/project-id/saved/chart-id/view?scheduler_uuid=scheduler-id';
        unsubscribeEmailTarget.mockResolvedValue('scheduler-id');
        getUnsubscribedDeliveryUrl.mockResolvedValue(deliveryUrl);
        const response = await submit('email-token', true);

        expect(response.status).toBe(303);
        expect(response.headers.get('location')).toBe(deliveryUrl);
        expect(getUnsubscribedDeliveryUrl).toHaveBeenCalledWith(
            'scheduler-id',
            user,
        );
    });

    it('shows a generic response for unavailable links', async () => {
        unsubscribeEmailTarget.mockResolvedValue(null);
        const response = await submit('stale-token');

        expect(response.status).toBe(404);
        expect(await response.text()).toContain('Unsubscribe link unavailable');
        expect(getUnsubscribedDeliveryUrl).not.toHaveBeenCalled();
    });
});
