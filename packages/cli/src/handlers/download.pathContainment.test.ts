import { ContentAsCodeType } from '@lightdash/common';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { vi } from 'vitest';
import GlobalState from '../globalState';
import { lightdashApi } from './dbt/apiClient';
import { downloadContent, testHelpers } from './download';
import { downloadSkills } from './skillsAsCode';

vi.mock('../analytics/analytics', () => ({
    LightdashAnalytics: { track: vi.fn() },
}));

vi.mock('./dbt/apiClient', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./dbt/apiClient')>()),
    lightdashApi: vi.fn(),
}));

const { downloadAiAgents, downloadLiveSources, downloadScheduledContent } =
    testHelpers;

const listFiles = async (dir: string): Promise<string[]> =>
    (await fs.readdir(dir, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) =>
            path.relative(dir, path.join(entry.parentPath, entry.name)),
        )
        .sort();

const chart = (slug: string, spaceSlug = 'jaffle') => ({
    contentType: ContentAsCodeType.CHART,
    version: 1,
    slug,
    name: slug,
    spaceSlug,
    tableName: 'orders',
    chartConfig: { type: 'table', config: {} },
});

describe('download keeps server-provided names inside the chosen folder', () => {
    let root: string;
    let out: string;
    let warnings: string[];

    beforeEach(async () => {
        vi.mocked(lightdashApi).mockReset();
        warnings = [];
        const collect = (message: unknown) => {
            warnings.push(String(message));
        };
        vi.spyOn(console, 'info').mockImplementation(collect);
        vi.spyOn(GlobalState, 'log').mockImplementation(collect);
        vi.spyOn(GlobalState, 'debug').mockImplementation(() => undefined);
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'download-escape-'));
        out = path.join(root, 'out');
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(root, { recursive: true, force: true });
    });

    it('skips charts whose slug is not a file name and writes the rest', async () => {
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            charts: [
                chart('../../escaped'),
                chart('..\\..\\escaped'),
                chart('..'),
                chart('revenue'),
            ],
            languageMap: undefined,
            missingIds: [],
            total: 4,
            offset: 4,
        } as never);

        await downloadContent([], 'charts', 'project-uuid', 'jaffle', out);

        expect(await listFiles(root)).toEqual(['out/charts/revenue.yml']);
        expect(warnings).toMatchInlineSnapshot(`
          [
            "Skipped chart "../../escaped": the slug is not a safe file name. Change it in the app or with lightdash slug-update.",
            "Skipped chart "..\\\\..\\\\escaped": the slug is not a safe file name. Change it in the app or with lightdash slug-update.",
            "Skipped chart "..": the slug is not a safe file name. Change it in the app or with lightdash slug-update.",
          ]
        `);
    });

    it('skips a space whose path would leave the folder in the nested layout', async () => {
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            charts: [chart('revenue', '../../escaped'), chart('orders')],
            languageMap: undefined,
            missingIds: [],
            spaces: [
                { slug: '../../escaped', spaceName: 'Escaped' },
                { slug: 'jaffle', spaceName: 'Jaffle' },
            ],
            total: 2,
            offset: 2,
        } as never);

        await downloadContent(
            [],
            'charts',
            'project-uuid',
            'jaffle',
            out,
            false,
            true,
        );

        expect(await listFiles(root)).toEqual([
            'out/jaffle/jaffle/charts/orders.yml',
            'out/jaffle/jaffle/jaffle.space.yml',
        ]);
        expect(warnings).toMatchInlineSnapshot(`
          [
            "Skipped the charts in space "../../escaped": the space path is not a safe folder name.",
            "Skipped space "../../escaped": its path is not a safe folder name.",
          ]
        `);
    });

    it('skips scheduled content whose slug or resource slug would leave the folder', async () => {
        const delivery = (slug: string, resourceSlug: string) => ({
            contentType: ContentAsCodeType.SCHEDULED_DELIVERY,
            slug,
            name: slug,
            resource: { type: 'chart', slug: resourceSlug },
        });
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            scheduledDeliveries: [
                delivery('../../../../escaped', 'revenue'),
                delivery('weekly', '../../../escaped'),
                delivery('daily', 'revenue'),
            ],
            skipped: [],
        } as never);

        const total = await downloadScheduledContent(
            'project-uuid',
            [],
            ContentAsCodeType.SCHEDULED_DELIVERY,
            out,
        );

        expect(total).toBe(1);
        expect(await listFiles(root)).toEqual([
            'out/scheduled-deliveries/charts/revenue/daily.yml',
        ]);
        expect(warnings).toMatchInlineSnapshot(`
          [
            "Skipped scheduled delivery "../../../../escaped" of chart "revenue": one of their slugs is not a safe file name.",
            "Skipped scheduled delivery "weekly" of chart "../../../escaped": one of their slugs is not a safe file name.",
          ]
        `);
    });

    it('never writes or prunes model files outside the folder for a hostile live source slug', async () => {
        const outsideModel = path.join(root, 'escaped', 'keep.yml');
        await fs.mkdir(path.dirname(outsideModel), { recursive: true });
        await fs.writeFile(outsideModel, 'mine');
        // A ".." slug would make the download folder itself a models folder
        await fs.mkdir(out, { recursive: true });
        await fs.writeFile(path.join(out, 'mine.yml'), 'mine');
        const liveSource = (slug: string) => ({
            contentType: 'live_source',
            version: 1,
            slug,
            name: slug,
            integration: 'hubspot',
            origin: 'https://api.hubapi.com',
            authType: 'bearer_token',
            settings: {},
        });
        vi.mocked(lightdashApi)
            .mockResolvedValueOnce({
                liveSources: [
                    liveSource('../../escaped'),
                    liveSource('..'),
                    liveSource('hubspot'),
                ],
                missingSlugs: [],
                total: 3,
                offset: 3,
            } as never)
            .mockResolvedValueOnce({ models: [] } as never);

        const total = await downloadLiveSources('project-uuid', [], false, out);

        expect(total).toBe(1);
        expect(await listFiles(root)).toEqual([
            'escaped/keep.yml',
            'out/live-sources/hubspot.yml',
            'out/live-sources/hubspot/.versions.json',
            'out/mine.yml',
        ]);
        expect(warnings).toMatchInlineSnapshot(`
          [
            "Skipped live source "..": its slug is not a safe file name.",
            "Skipped live source "../../escaped": its slug is not a safe file name.",
            "Live source credentials are never downloaded. A live source an upload creates stays disconnected until it is connected in the app.",
          ]
        `);
    });

    it('never writes or prunes knowledge documents outside the folder for a hostile agent slug', async () => {
        const outsideDocument = path.join(
            root,
            'escaped',
            'knowledge-documents',
            'keep.md',
        );
        await fs.mkdir(path.dirname(outsideDocument), { recursive: true });
        await fs.writeFile(outsideDocument, 'mine');
        const agent = (slug: string) => ({
            contentType: ContentAsCodeType.AI_AGENT,
            version: 1,
            agentVersion: 2,
            slug,
            name: slug,
            knowledgeDocuments: [
                {
                    name: 'Glossary',
                    alwaysIncludeInContext: true,
                    mimeType: 'text/markdown',
                    content: '# Glossary\n',
                },
            ],
        });
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            agents: [agent('../../escaped'), agent('revenue')],
            missingIds: [],
            total: 2,
            offset: 2,
        } as never);

        const result = await downloadAiAgents('project-uuid', [], false, out);

        expect(result.downloaded).toBe(1);
        expect(await listFiles(root)).toEqual([
            'escaped/knowledge-documents/keep.md',
            'out/ai-agents/revenue.yml',
            'out/ai-agents/revenue/knowledge-documents/glossary.md',
        ]);
        expect(warnings).toMatchInlineSnapshot(`
          [
            "Skipped AI agent "../../escaped": its slug is not a safe file name.",
          ]
        `);
    });

    it('skips skills with a file path outside the skill folder', async () => {
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            skills: [
                {
                    name: 'revenue',
                    files: {
                        'SKILL.md': '# Revenue\n',
                        'resources/../../../../escaped.md': 'escaped',
                    },
                },
                {
                    name: 'orders',
                    files: {
                        'SKILL.md': '# Orders\n',
                        'resources/notes.md': 'notes',
                    },
                },
            ],
            missingNames: [],
        } as never);

        const total = await downloadSkills({ names: [], basePath: out });

        expect(total).toBe(1);
        expect(await listFiles(root)).toEqual([
            'out/skills/orders/SKILL.md',
            'out/skills/orders/resources/notes.md',
        ]);
        expect(warnings).toMatchInlineSnapshot(`
          [
            "  ⚠ Skipped skill "revenue": its name or one of its file paths is not safe to write.",
          ]
        `);
    });
    it('never puts a server slug a shell could expand into a pasteable command', async () => {
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            charts: [
                chart('../$(id -un)'),
                chart(`${'a'.repeat(250)}$(id -un)`),
            ],
            languageMap: undefined,
            missingIds: [],
            total: 2,
            offset: 2,
        } as never);

        await downloadContent([], 'charts', 'project-uuid', 'jaffle', out);

        expect(warnings).toHaveLength(2);
        expect(
            warnings.filter((warning) => warning.includes('--from')),
        ).toEqual([]);
    });
});
