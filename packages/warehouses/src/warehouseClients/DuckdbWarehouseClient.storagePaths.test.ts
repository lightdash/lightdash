import { createServer, type Server } from 'http';
import { type AddressInfo } from 'net';
import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';

// Real DuckDB instance reading from a stand-in for the S3 API
describe('object-storage paths', () => {
    const objects: Record<string, string> = {
        '/bucket/first.jsonl': '{"n":1}\n{"n":2}\n',
        '/bucket/second.jsonl': '{"n":3}\n',
    };
    let server: Server;
    const read = (name: string) =>
        `SELECT n FROM read_json('s3://bucket/${name}', columns={"n": 'INTEGER'}, format='newline_delimited') ORDER BY n`;

    beforeAll(async () => {
        server = createServer((request, response) => {
            const body = objects[(request.url ?? '').split('?')[0]];
            if (body === undefined) {
                response.writeHead(404).end();
                return;
            }
            const range = /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? '');
            const start = range ? Number(range[1]) : 0;
            const end = range
                ? Math.min(Number(range[2]) + 1, body.length)
                : body.length;
            response.writeHead(range ? 206 : 200, {
                'Content-Length': end - start,
                'Accept-Ranges': 'bytes',
                ETag: '"etag"',
                'Last-Modified': 'Thu, 01 Jan 2026 00:00:00 GMT',
                ...(range
                    ? {
                          'Content-Range': `bytes ${start}-${end - 1}/${body.length}`,
                      }
                    : {}),
            });
            response.end(
                request.method === 'HEAD' ? undefined : body.slice(start, end),
            );
        });
        await new Promise<void>((resolve) => {
            server.listen(0, '127.0.0.1', resolve);
        });
    });

    afterAll(async () => {
        await new Promise((resolve) => {
            server.close(resolve);
        });
    });

    it('keeps trusted storage reads valid around escaped and tagged strings', async () => {
        const client = DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: `127.0.0.1:${(server.address() as AddressInfo).port}`,
                    region: 'us-east-1',
                    forcePathStyle: true,
                    useSsl: false,
                    accessKey: 'key',
                    secretKey: 'secret',
                    scope: ['s3://bucket/first.jsonl'],
                },
            },
            { objectStorageOnly: true },
        );
        try {
            const cases = [
                { literal: "'trusted'", marker: 'trusted' },
                { literal: String.raw`E'x\'--'`, marker: "x'--" },
                { literal: '$tag$--$tag$', marker: '--' },
                { literal: '$tag$/*$tag$', marker: '/*' },
            ];
            for (const { literal, marker } of cases) {
                // eslint-disable-next-line no-await-in-loop
                const { rows } = await client.runQuery(
                    `SELECT ${literal} AS marker, n FROM read_json('s3://bucket/first.jsonl', columns={"n": 'INTEGER'}, format='newline_delimited') ORDER BY n`,
                );
                expect(rows).toEqual([
                    { marker, n: 1 },
                    { marker, n: 2 },
                ]);
            }
        } finally {
            await client.close();
        }
    });

    it.each(['default', 'gcp_oauth'] as const)(
        'takes storage settings from the session, not the path (%s)',
        async (authMode) => {
            const requests: string[] = [];
            const otherHost = createServer((request, response) => {
                requests.push(request.url ?? '');
                response.writeHead(404).end();
            });
            await new Promise<void>((resolve) => {
                otherHost.listen(0, '127.0.0.1', resolve);
            });
            const createSharedClient = (scope: string[], token: string) => {
                const s3Config = {
                    endpoint: `127.0.0.1:${(server.address() as AddressInfo).port}`,
                    region: 'us-east-1',
                    forcePathStyle: true,
                    useSsl: false,
                    scope,
                };
                return DuckdbWarehouseClient.createForPreAggregate(
                    {
                        type: 'duckdb_s3',
                        s3Config:
                            authMode === 'gcp_oauth'
                                ? {
                                      ...s3Config,
                                      authMode,
                                      getAccessToken: async () => token,
                                  }
                                : {
                                      ...s3Config,
                                      authMode,
                                      accessKey: 'key',
                                      secretKey: 'secret',
                                  },
                    },
                    {
                        instanceCacheKey: `storage-settings-${authMode}`,
                        objectStorageOnly: true,
                    },
                );
            };
            const client = createSharedClient(['s3://bucket/first.jsonl'], 'a');
            // A refresh replaces the file and the token on the warm instance
            const refreshed = createSharedClient(
                ['s3://bucket/second.jsonl'],
                'b',
            );
            try {
                expect(
                    (await client.runQuery(read('first.jsonl'))).rows,
                ).toEqual([{ n: 1 }, { n: 2 }]);
                expect(
                    (await refreshed.runQuery(read('second.jsonl'))).rows,
                ).toEqual([{ n: 3 }]);
                for (const file of ['first.jsonl', 'second.jsonl']) {
                    // eslint-disable-next-line no-await-in-loop
                    await expect(
                        refreshed.runQuery(
                            `SELECT * FROM read_json('s3://bucket/${file}?s3_endpoint=127.0.0.1:${(otherHost.address() as AddressInfo).port}')`,
                        ),
                    ).rejects.toThrow(/404/);
                }
                expect(requests).toEqual([]);
            } finally {
                await client.close();
                await new Promise((resolve) => {
                    otherHost.close(resolve);
                });
            }
        },
    );
});
