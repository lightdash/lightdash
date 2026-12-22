import { Ability } from '@casl/ability';
import {
    LightdashPage,
    NotFoundError,
    PersistentDownloadFileAccessMode,
    SessionUser,
} from '@lightdash/common';
import express from 'express';
import jwt from 'jsonwebtoken';
import { PassThrough, Readable } from 'stream';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { FileController } from '../../../controllers/fileController';
import { type DbPersistentDownloadFile } from '../../../database/entities/persistentDownloadFile';
import { PersistentDownloadFileService } from '../../../services/PersistentDownloadFileService/PersistentDownloadFileService';
import { type ServiceRepository } from '../../../services/ServiceRepository';
import { SupportService } from './SupportService';

const ORGANIZATION_UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const PROJECT_UUID = '21eef0b9-5bae-40f3-851e-9554588e71a6';
const PROJECT_SLUG = 'analytics-project';
const CHART_UUID = 'cccccccc-dddd-4eee-8fff-000000000000';
const SITE_URL = lightdashConfigMock.siteUrl;
const SUPPORT_WEBHOOK = 'https://support-webhook.invalid/hook';
const NOW = new Date('2026-12-01T10:00:00.000Z');
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const user = {
    userUuid: '11111111-2222-4333-8444-555555555555',
    organizationUuid: ORGANIZATION_UUID,
    firstName: 'Test',
    lastName: 'User',
    role: 'admin',
    ability: new Ability([]),
    abilityRules: [],
} as unknown as SessionUser;

const SCREENSHOT = Buffer.from('fake png bytes');
const LOGS = ['console error one', 'console error two'];
const NETWORK = ['GET /api/v1/health 200'];
const CHART_CONFIG = { type: 'cartesian', config: { layout: {} } };
const COMPILED_SQL = 'SELECT 1 AS made_up';

type PostedBlock = {
    type: string;
    text?: { text: string };
    image_url?: string;
};

const setup = ({ failTextUploads = false } = {}) => {
    const objects = new Map<string, Buffer>();
    const store = (key: string, bytes: Buffer) => {
        objects.set(key, bytes);
        return `https://bucket.invalid/${key}?X-Amz-Signature=raw`;
    };
    const fileStorageClient = {
        uploadImage: vi.fn(async (image: Buffer, id: string) =>
            store(`${id}.png`, image),
        ),
        uploadTxt: vi.fn(async (txt: Buffer, id: string) => {
            if (failTextUploads) throw new Error('storage unavailable');
            return store(`${id}.txt`, txt);
        }),
        getFileStream: vi.fn(async (key: string) => ({
            stream: Readable.from([objects.get(key)!]),
            contentDisposition: null,
        })),
    };

    const records = new Map<string, DbPersistentDownloadFile>();
    const persistentDownloadFileService = new PersistentDownloadFileService({
        analytics: { track: vi.fn() } as never,
        lightdashConfig: {
            ...lightdashConfigMock,
            persistentDownloadUrls: {
                ...lightdashConfigMock.persistentDownloadUrls,
                enabled: true,
            },
        },
        persistentDownloadFileModel: {
            create: async (data: {
                nanoid: string;
                s3Key: string;
                fileType: string;
                organizationUuid: string;
                projectUuid: string | null;
                createdByUserUuid: string | null;
                accessMode: PersistentDownloadFileAccessMode;
                storage: DbPersistentDownloadFile['storage'];
                expiresAt: Date;
            }) => {
                records.set(data.nanoid, {
                    nanoid: data.nanoid,
                    s3_key: data.s3Key,
                    file_type: data.fileType,
                    organization_uuid: data.organizationUuid,
                    project_uuid: data.projectUuid,
                    created_by_user_uuid: data.createdByUserUuid,
                    access_mode: data.accessMode,
                    storage: data.storage,
                    created_at: new Date(),
                    expires_at: data.expiresAt,
                });
            },
            get: async (nanoid: string) => {
                const row = records.get(nanoid);
                if (!row) throw new NotFoundError('Cannot find file');
                return row;
            },
        } as never,
        fileStorageClient: fileStorageClient as never,
        uploadsFileStorageClient: null,
        projectModel: { getSummary: vi.fn() },
        getProjectService: () => ({ assertAnalyticsProjectAccess: vi.fn() }),
    });

    const projectModel = {
        getUuidBySlug: vi.fn().mockResolvedValue(PROJECT_UUID),
        get: vi.fn(async (projectUuid: string) => {
            if (projectUuid !== PROJECT_UUID) throw new NotFoundError('');
            return { projectUuid, name: 'Analytics project' };
        }),
    };
    const unfurlService = {
        parseUrl: vi.fn(async (url: string) =>
            url.includes('/saved/')
                ? { lightdashPage: LightdashPage.CHART, chartUuid: CHART_UUID }
                : { lightdashPage: undefined },
        ),
    };

    const service = new SupportService({
        dashboardModel: {} as never,
        savedChartModel: {
            get: vi.fn().mockResolvedValue({
                name: 'Made-up chart',
                chartConfig: CHART_CONFIG,
                metricQuery: {},
                tableName: 'orders',
            }),
        } as never,
        spaceModel: {} as never,
        projectModel: projectModel as never,
        fileStorageClient: fileStorageClient as never,
        persistentDownloadFileService,
        organizationModel: {
            get: vi.fn().mockResolvedValue({
                organizationUuid: ORGANIZATION_UUID,
                name: 'Test organization',
            }),
        } as never,
        unfurlService: unfurlService as never,
        projectService: {
            compileQuery: vi.fn().mockResolvedValue({ query: COMPILED_SQL }),
        } as never,
        lightdashConfig: {
            ...lightdashConfigMock,
            slack: { supportUrl: SUPPORT_WEBHOOK },
            k8s: { podNamespace: 'test' },
        } as never,
        analytics: { track: vi.fn() } as never,
    });

    const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue({ status: 200 } as Response);
    fetchSpy.mockClear();
    const share = async (
        referer: string,
        body: { image?: string; logs: string[]; network: string[] },
    ) => {
        await service.shareWithSupport(
            user,
            { canImpersonate: false, ...body },
            {
                referer,
                origin: SITE_URL,
                'lightdash-version': '0.0.0',
                'sentry-trace': 'trace',
                'user-agent': 'test-agent',
            },
        );
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(fetchSpy.mock.calls[0][0]).toBe(SUPPORT_WEBHOOK);
        const payload: string = fetchSpy.mock.calls[0][1]!.body as string;
        expect(payload).not.toContain('bucket.invalid');
        return JSON.parse(payload) as { blocks: PostedBlock[] };
    };

    const fileController = new FileController({
        getPersistentDownloadFileService: () => persistentDownloadFileService,
    } as unknown as ServiceRepository);
    // Opens a link the way Slack or a support engineer would: no account.
    const open = async (link: string) => {
        const url = new URL(link);
        const headers: Record<string, string> = {};
        const res = new PassThrough();
        Object.assign(res, {
            setHeader: (name: string, value: string) => {
                headers[name] = value;
            },
        });
        const req = {
            res,
            ip: '127.0.0.1',
            headers: {},
            account: undefined,
        } as unknown as express.Request;
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        await fileController.getFile(
            url.pathname.split('/').pop()!,
            req,
            url.searchParams.get('downloadToken') ?? undefined,
        );
        expect(headers.Location).toBeUndefined();
        return Buffer.concat(chunks);
    };

    return { share, open, records, projectModel };
};

const FILE_LINK_REGEX = new RegExp(
    `${SITE_URL}/api/v1/file/[\\w-]{21}\\?downloadToken=[\\w.-]+`,
    'g',
);

// The message lines that can carry a stored file, with links reduced to their shape.
const fileLines = (blocks: PostedBlock[]) =>
    blocks
        .map((block) =>
            block.image_url
                ? `image: ${block.image_url}`
                : (block.text?.text ?? ''),
        )
        .filter((line) =>
            /^(image:|\*(JS logs|Network logs|Chart config|SQL):)/.test(line),
        )
        .map((line) => line.replace(FILE_LINK_REGEX, '<file link>'));

const fileLinks = (message: { blocks: unknown[] }) =>
    JSON.stringify(message).match(FILE_LINK_REGEX) ?? [];

describe('SupportService.shareWithSupport', () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('posts seven-day file links that open without an account', async () => {
        const { share, open, records } = setup();

        const message = await share(
            `${SITE_URL}/projects/${PROJECT_UUID}/saved/${CHART_UUID}/view`,
            {
                image: `data:image/png;base64,${SCREENSHOT.toString('base64')}`,
                logs: LOGS,
                network: NETWORK,
            },
        );

        expect(fileLines(message.blocks)).toMatchInlineSnapshot(`
          [
            "*JS logs:* <<file link>|View logs>",
            "*Network logs:* <<file link>|View logs>",
            "image: <file link>",
            "*Chart config:* <<file link>|View chart config>",
            "*SQL:* <<file link>|View SQL>",
          ]
        `);

        const links = fileLinks(message);
        expect(links).toHaveLength(5);
        const contents = await Promise.all(
            links.map(async (link) => (await open(link)).toString('utf-8')),
        );
        expect(contents).toEqual([
            LOGS.join('\n'),
            NETWORK.join('\n'),
            SCREENSHOT.toString('utf-8'),
            JSON.stringify(CHART_CONFIG, null, 2),
            COMPILED_SQL,
        ]);

        const expiresAt = new Date(NOW.getTime() + SEVEN_DAYS_MS);
        expect([...records.values()]).toEqual(
            Array(5).fill(
                expect.objectContaining({
                    organization_uuid: ORGANIZATION_UUID,
                    project_uuid: PROJECT_UUID,
                    created_by_user_uuid: user.userUuid,
                    access_mode: PersistentDownloadFileAccessMode.SIGNED,
                    expires_at: expiresAt,
                }),
            ),
        );
        links.forEach((link) => {
            const token = jwt.decode(
                new URL(link).searchParams.get('downloadToken')!,
            ) as { exp: number };
            expect(token.exp * 1000).toBe(expiresAt.getTime());
        });

        const [first, second] = links.map((link) => new URL(link));
        const withoutToken = `${first.origin}${first.pathname}`;
        const withOtherToken = `${withoutToken}?${second.searchParams}`;
        await expect(open(withoutToken)).rejects.toThrow(NotFoundError);
        await expect(open(withOtherToken)).rejects.toThrow(NotFoundError);

        vi.setSystemTime(expiresAt.getTime() + 1000);
        await expect(open(links[0]!)).rejects.toThrow(NotFoundError);
    });

    it.each([
        ['a project UUID URL', `/projects/${PROJECT_UUID}/home`, PROJECT_UUID],
        ['a project slug URL', `/projects/${PROJECT_SLUG}/home`, PROJECT_UUID],
        ['a page outside any project', '/settings/profile', null],
    ])(
        'scopes files to the reporting organization from %s',
        async (_name, path, expectedProjectUuid) => {
            const { share, open, records, projectModel } = setup();

            const message = await share(`${SITE_URL}${path}`, {
                image: SCREENSHOT.toString('base64'),
                logs: LOGS,
                network: [],
            });

            const links = fileLinks(message);
            expect(links).toHaveLength(2);
            expect((await open(links[0]!)).toString('utf-8')).toBe(
                LOGS.join('\n'),
            );
            expect(await open(links[1]!)).toEqual(SCREENSHOT);
            expect(
                [...records.values()].map((row) => [
                    row.organization_uuid,
                    row.project_uuid,
                ]),
            ).toEqual([
                [ORGANIZATION_UUID, expectedProjectUuid],
                [ORGANIZATION_UUID, expectedProjectUuid],
            ]);
            expect(projectModel.get).toHaveBeenCalledTimes(
                expectedProjectUuid ? 1 : 0,
            );
        },
    );

    it('leaves out files that were not sent', async () => {
        const { share, records } = setup();

        const message = await share(`${SITE_URL}/projects/${PROJECT_UUID}`, {
            logs: [],
            network: [],
        });

        expect(fileLinks(message)).toEqual([]);
        expect(records.size).toBe(0);
        expect(fileLines(message.blocks)).toEqual([]);
    });

    it('still posts the report without links to logs that failed to upload', async () => {
        const { share, open, records } = setup({ failTextUploads: true });

        const message = await share(`${SITE_URL}/projects/${PROJECT_UUID}`, {
            image: SCREENSHOT.toString('base64'),
            logs: LOGS,
            network: NETWORK,
        });

        const links = fileLinks(message);
        expect(fileLines(message.blocks)).toEqual(['image: <file link>']);
        expect(records.size).toBe(1);
        expect(await open(links[0]!)).toEqual(SCREENSHOT);
    });
});
