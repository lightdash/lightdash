import { Ability } from '@casl/ability';
import {
    DashboardTileTypes,
    FilterOperator,
    type PossibleAbilities,
} from '@lightdash/common';
import express, {
    type ErrorRequestHandler,
    type RequestHandler,
} from 'express';
import http from 'http';
import type { AddressInfo } from 'net';
import { buildAccount } from '../auth/account/account.mock';
import { RegisterRoutes } from '../generated/routes';
import { getFiltersWithTileSlugs } from '../services/CoderService/dashboardReferences';
import { type ServiceRepository } from '../services/ServiceRepository';

vi.mock('./authentication', async (importOriginal) => {
    const original = await importOriginal<typeof import('./authentication')>();
    const pass: RequestHandler = (_request, _response, next) => next();
    return {
        ...original,
        allowApiKeyAuthentication: pass,
        isAuthenticated: pass,
    };
});

const projectUuid = '3675b69e-8324-4110-bdca-059031aa8da3';
const tileTarget = {
    fieldId: 'orders_country',
    tableName: 'orders',
    sources: {
        orders: { fieldId: 'orders_country', tableName: 'orders' },
        payments: false,
    },
};

const upsertDashboard = vi.fn(async () => ({}));
let server: http.Server;
let port: number;

beforeAll(async () => {
    const account = buildAccount();
    account.user.ability = new Ability<PossibleAbilities>([
        { action: 'manage', subject: 'all' },
    ]);
    const app = express();
    app.use(express.json());
    app.use((request, _response, next) => {
        request.account = account;
        request.services = {
            getCoderService: () => ({ upsertDashboard }),
        } as unknown as ServiceRepository;
        next();
    });
    RegisterRoutes(app);
    const errors: ErrorRequestHandler = (error, _request, response, _next) => {
        response
            .status(error.status ?? error.statusCode ?? 500)
            .json({ error: error.message, fields: error.fields });
    };
    app.use(errors);
    server = app.listen(0);
    await new Promise<void>((resolve) => {
        server.once('listening', () => resolve());
    });
    port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
    await new Promise<void>((resolve) => {
        server.close(() => resolve());
    });
});

const post = (path: string, body: unknown): Promise<number> =>
    new Promise((resolve, reject) => {
        const data = JSON.stringify(body);
        const req = http.request(
            {
                port,
                path,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(data),
                },
            },
            (res) => {
                res.resume();
                res.on('end', () => resolve(res.statusCode ?? 0));
            },
        );
        req.on('error', reject);
        req.end(data);
    });

describe('dashboard as code with per-source tile fields', () => {
    it('keeps them through request validation and on download', async () => {
        const filter = {
            target: { fieldId: 'orders_country', tableName: 'orders' },
            operator: FilterOperator.EQUALS,
            values: ['FR'],
            label: undefined,
            tileTargets: { 'merged-chart': tileTarget },
        };
        const status = await post(
            `/api/v1/projects/${projectUuid}/code/dashboards/sales`,
            {
                name: 'Sales',
                slug: 'sales',
                spaceSlug: 'shared',
                version: 1,
                tabs: [],
                tiles: [],
                filters: { dimensions: [filter], metrics: [] },
                updatedAt: '2026-01-01T00:00:00.000Z',
            },
        );

        expect(status).toBe(200);
        expect(upsertDashboard).toHaveBeenCalledWith(
            expect.anything(),
            projectUuid,
            'sales',
            expect.objectContaining({
                filters: expect.objectContaining({
                    dimensions: [
                        expect.objectContaining({
                            tileTargets: { 'merged-chart': tileTarget },
                        }),
                    ],
                }),
            }),
            expect.anything(),
        );

        const downloaded = getFiltersWithTileSlugs({
            filters: {
                dimensions: [
                    {
                        ...filter,
                        id: 'f',
                        tileTargets: { 'tile-1': tileTarget },
                    },
                ],
                metrics: [],
                tableCalculations: [],
            },
            tiles: [
                {
                    uuid: 'tile-1',
                    type: DashboardTileTypes.SAVED_CHART,
                    properties: { chartSlug: 'merged-chart' },
                },
            ],
        } as unknown as Parameters<typeof getFiltersWithTileSlugs>[0]);
        expect(downloaded.dimensions[0].tileTargets).toEqual({
            'merged-chart': tileTarget,
        });
    });
});
