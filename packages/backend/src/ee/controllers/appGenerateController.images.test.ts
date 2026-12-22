import type { Request } from 'express';
import { PassThrough, Readable } from 'stream';
import { fromSession } from '../../auth/account/account';
import { defaultSessionUser } from '../../auth/account/account.mock';
import type { ServiceRepository } from '../../services/ServiceRepository';
import { AppGenerateController } from './appGenerateController';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const setup = () => {
    const image = () => ({
        body: Readable.from(PNG),
        contentType: 'image/png',
        sizeBytes: PNG.length,
    });
    const service = {
        getImage: vi.fn(async () => image()),
        getThumbnail: vi.fn(async () => image()),
    };
    const controller = new AppGenerateController({
        getAppGenerateService: () => service,
    } as unknown as ServiceRepository);

    const headers: Record<string, string> = {};
    const chunks: Buffer[] = [];
    const res = Object.assign(new PassThrough(), {
        status: () => res,
        setHeader: (name: string, value: string) => {
            headers[name] = value;
        },
    });
    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    const req = {
        res,
        account: fromSession(defaultSessionUser, 'session-cookie'),
    } as unknown as Request;

    return { controller, req, headers, body: () => Buffer.concat(chunks) };
};

describe('AppGenerateController image routes', () => {
    it.each([
        {
            route: 'attached image',
            open: (c: AppGenerateController, req: Request) =>
                c.getAppImage(req, 'project', 'app', 'image'),
        },
        {
            route: 'app thumbnail',
            open: (c: AppGenerateController, req: Request) =>
                c.getAppThumbnail(req, 'project', 'app'),
        },
        {
            route: 'version thumbnail',
            open: (c: AppGenerateController, req: Request) =>
                c.getAppVersionThumbnail(req, 'project', 'app', 2),
        },
    ])(
        'streams the $route as an image nothing caches or renders as a page',
        async ({ open }) => {
            const { controller, req, headers, body } = setup();

            await open(controller, req);

            expect(body()).toEqual(PNG);
            expect(headers).toEqual({
                'Content-Type': 'image/png',
                'Content-Length': String(PNG.length),
                'Cache-Control': 'private, no-store',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
                'Content-Disposition': 'inline',
            });
        },
    );
});
