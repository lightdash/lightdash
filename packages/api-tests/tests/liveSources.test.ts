import {
    SEED_PROJECT,
    type ExplorePrefixCheck,
    type LiveSourceListItem,
} from '@lightdash/common';
import type { Body } from '../helpers/api-client';
import { login, loginAsViewer } from '../helpers/auth';

const liveSources = `/api/v1/ee/projects/${SEED_PROJECT.project_uuid}/live-sources`;

describe('Live sources API', () => {
    let admin: Awaited<ReturnType<typeof login>>;
    let viewer: Awaited<ReturnType<typeof loginAsViewer>>;

    beforeAll(async () => {
        admin = await login();
        viewer = await loginAsViewer();
    });

    it('lists only live sources to an admin', async () => {
        const response =
            await admin.get<Body<LiveSourceListItem[]>>(liveSources);
        expect(response.status).toBe(200);
        response.body.results.forEach((source) => {
            expect(source.kind).toBe('live_source');
        });
    });

    it('refuses the list to someone who cannot manage live sources', async () => {
        const response = await viewer.get(liveSources, {
            failOnStatusCode: false,
        });
        expect(response.status).toBe(403);
    });

    it('matches fixed paths before a live source uuid', async () => {
        const prefix = await admin.get<Body<ExplorePrefixCheck>>(
            `${liveSources}/explore-prefix?connector=posthog&prefix=apitestprefix`,
        );
        expect(prefix.status).toBe(200);
        expect(prefix.body.results.prefix).toBe('apitestprefix');

        const usage = await admin.get<Body<unknown[]>>(
            `${liveSources}/api-usage`,
        );
        expect(usage.status).toBe(200);
        expect(Array.isArray(usage.body.results)).toBe(true);
    });
});
