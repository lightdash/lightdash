import { promises as fs } from 'fs';
import { createServer, type IncomingMessage, type Server } from 'http';
import * as yaml from 'js-yaml';
import { type AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';

const mocks = vi.hoisted(() => ({ home: '' }));
vi.mock('os', async (original) => ({
    ...(await original<typeof import('os')>()),
    homedir: () => mocks.home,
}));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const chartUuid = '11111111-1111-4111-8111-111111111111';
const token = 'ldpat_person';

type Seen = { path: string; authorization: string | undefined };
let instance: Server;
let storage: Server;
let instanceUrl: string;
let storageUrl: string;
let seen: { instance: Seen[]; storage: Seen[] };
let imageUrl: () => string;
const record = (list: Seen[], req: IncomingMessage) =>
    list.push({
        path: req.url ?? '',
        authorization: req.headers.authorization,
    });

const listen = async (server: Server) => {
    await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
    });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

beforeEach(async () => {
    vi.resetModules();
    for (const name of [
        'LIGHTDASH_AGENT_CONNECTION',
        'LIGHTDASH_API_KEY',
        'LIGHTDASH_URL',
        'CI',
    ])
        vi.stubEnv(name, undefined);
    seen = { instance: [], storage: [] };
    storage = createServer((req, res) => {
        record(seen.storage, req);
        res.writeHead(200, { 'Content-Type': 'image/png' }).end(png);
    });
    instance = createServer((req, res) => {
        record(seen.instance, req);
        if (req.method === 'POST') {
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(
                JSON.stringify({ status: 'ok', results: imageUrl() }),
            );
        } else if (req.url === '/api/v1/file/legacy-redirect') {
            res.writeHead(302, { Location: `${storageUrl}/raw.png` }).end();
        } else {
            res.writeHead(200, { 'Content-Type': 'image/png' }).end(png);
        }
    });
    instanceUrl = await listen(instance);
    storageUrl = await listen(storage);
    mocks.home = await fs.mkdtemp(path.join(tmpdir(), 'cli-export-image-'));
    const configPath = path.join(mocks.home, '.config/lightdash/config.yaml');
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(
        configPath,
        yaml.dump({ context: { apiKey: token, serverUrl: instanceUrl } }),
    );
});

afterEach(async () => {
    vi.unstubAllEnvs();
    instance.close();
    storage.close();
    await fs.rm(mocks.home, { recursive: true, force: true });
});

const exportImage = async () => {
    const output = path.join(mocks.home, 'chart.png');
    const { exportChartImageHandler } = await import('./exportChartImage');
    await exportChartImageHandler(chartUuid, { output });
    return fs.readFile(output);
};

it('sends credentials when the image link is on the logged-in instance', async () => {
    imageUrl = () => `${instanceUrl}/api/v1/file/abc?downloadToken=t`;

    await expect(exportImage()).resolves.toEqual(png);
    expect(seen.instance.at(-1)).toEqual({
        path: '/api/v1/file/abc?downloadToken=t',
        authorization: `ApiKey ${token}`,
    });
});

it('follows an instance redirect to storage without credentials', async () => {
    imageUrl = () => `${instanceUrl}/api/v1/file/legacy-redirect`;

    await expect(exportImage()).resolves.toEqual(png);
    expect(seen.instance.at(-1)?.authorization).toBe(`ApiKey ${token}`);
    expect(seen.storage).toEqual([
        { path: '/raw.png', authorization: undefined },
    ]);
});

it('sends no credentials to a storage link on another host', async () => {
    imageUrl = () => `${storageUrl}/raw.png?X-Amz-Signature=s`;

    await expect(exportImage()).resolves.toEqual(png);
    expect(seen.storage).toEqual([
        { path: '/raw.png?X-Amz-Signature=s', authorization: undefined },
    ]);
    expect(seen.instance.map(({ path: p }) => p)).toEqual([
        `/api/v1/saved/${chartUuid}/export`,
    ]);
});
