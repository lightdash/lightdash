import { act, renderHook } from '@testing-library/react';
import {
    detectAnalysisAnomalies,
    InvestigationFailedError,
    lookupAnalysis,
    queueAnalysisInvestigation,
    resumeAnalysisInvestigation,
} from '../../analysis/api';
import type * as AnalysisApi from '../../analysis/api';
import { type QueryEvent } from '../hooks/useAppSdkBridge';
import { useDataAppAnalysis } from './useDataAppAnalysis';

vi.mock('../../analysis/api', async (importOriginal) => ({
    ...(await importOriginal<typeof AnalysisApi>()),
    detectAnalysisAnomalies: vi.fn(),
    lookupAnalysis: vi.fn(),
    queueAnalysisInvestigation: vi.fn(),
    resumeAnalysisInvestigation: vi.fn(),
}));

const readyQuery: QueryEvent = {
    id: 'req-1',
    timestamp: 1,
    label: 'Orders',
    exploreName: 'orders',
    dimensions: [],
    metrics: [],
    filters: null,
    sorts: [],
    tableCalculations: [],
    additionalMetrics: [],
    limit: 500,
    queryUuid: 'q-1',
    status: 'ready',
    rowCount: 1,
    durationMs: 1,
    error: null,
    rawMetricQuery: { exploreName: 'orders', metrics: ['orders_count'] },
};

const analysis = (appUuid: string) => ({
    analysisId: `analysis-${appUuid}`,
    target: { kind: 'app' as const, appUuid, appVersion: 1 },
    sources: [{ queryUuid: 'q-1', label: 'Orders' }],
    generatedAt: new Date(),
    headline: `Headline for ${appUuid}`,
    summary: 'Summary',
    anomalies: [],
    limitations: [],
    dataAsOf: null,
    investigations: [],
});

const render = (autoAnalyse = false) =>
    renderHook(
        ({ appUuid }: { appUuid: string }) =>
            useDataAppAnalysis({
                projectUuid: 'proj-1',
                appUuid,
                queries: [readyQuery],
                mountedQueryUuids: null,
                enabled: true,
                autoAnalyse,
            }),
        { initialProps: { appUuid: 'app-a' } },
    );

const settle = () =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(500);
    });

describe('useDataAppAnalysis', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.mocked(detectAnalysisAnomalies).mockImplementation(
            async (_lightdashApi, { target }) =>
                analysis(target.kind === 'app' ? target.appUuid : ''),
        );
        vi.mocked(lookupAnalysis).mockResolvedValue(null);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('makes no request at all until analysis is available', async () => {
        const { rerender } = renderHook(
            ({ enabled }: { enabled: boolean }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries: [readyQuery],
                    mountedQueryUuids: null,
                    enabled,
                    autoAnalyse: true,
                }),
            { initialProps: { enabled: false } },
        );
        await settle();
        expect(lookupAnalysis).not.toHaveBeenCalled();
        expect(detectAnalysisAnomalies).not.toHaveBeenCalled();

        rerender({ enabled: true });
        await settle();
        expect(lookupAnalysis).toHaveBeenCalledTimes(1);
        expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
    });

    it('sends instructions with lookup and detect, and re-looks-up when they change', async () => {
        const { result, rerender } = renderHook(
            ({ instructions }: { instructions: string | null }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries: [readyQuery],
                    mountedQueryUuids: null,
                    enabled: true,
                    instructions,
                }),
            { initialProps: { instructions: 'Use British English.' } },
        );
        await settle();
        expect(lookupAnalysis).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                instructions: 'Use British English.',
            }),
        );
        await act(async () => {
            await result.current.analyse();
        });
        expect(detectAnalysisAnomalies).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                instructions: 'Use British English.',
            }),
        );
        expect(result.current.state.status).toBe('ready');
        if (result.current.state.status === 'ready') {
            expect(result.current.state.stale).toBe(false);
        }

        // Changed instructions: a stored analysis of identical rows under the
        // old guidance must not be reused — the view is looked up anew and is
        // stale once that lookup finds nothing.
        rerender({ instructions: 'Amounts are EUR.' });
        await settle();
        expect(result.current.state).toMatchObject({
            status: 'ready',
            stale: true,
        });
        expect(lookupAnalysis).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ instructions: 'Amounts are EUR.' }),
        );
        expect(lookupAnalysis).toHaveBeenCalledTimes(2);
    });

    it('drops a lookup response that arrives after the view changed', async () => {
        const resolvers: ((v: unknown) => void)[] = [];
        vi.mocked(lookupAnalysis).mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolvers.push(resolve as (v: unknown) => void);
                }),
        );
        const { result, rerender } = renderHook(
            ({ queries }: { queries: QueryEvent[] }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries,
                    mountedQueryUuids: null,
                    enabled: true,
                }),
            { initialProps: { queries: [readyQuery] } },
        );
        await settle();
        rerender({
            queries: [{ ...readyQuery, id: 'req-2', queryUuid: 'q-2' }],
        });
        await settle();
        expect(resolvers).toHaveLength(2);
        // View A's lookup resolves after view B replaced it.
        await act(async () => {
            resolvers[0]({ analysis: analysis('app-a'), investigations: [] });
        });
        expect(result.current.state.status).toBe('idle');
        await act(async () => {
            resolvers[1]({ analysis: analysis('app-a'), investigations: [] });
        });
        expect(result.current.state.status).toBe('ready');
    });

    it('looks a view up again when its first response was discarded', async () => {
        const resolvers: ((v: null) => void)[] = [];
        vi.mocked(lookupAnalysis).mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolvers.push(resolve);
                }),
        );
        const other = { ...readyQuery, id: 'req-2', queryUuid: 'q-2' };
        const { result, rerender } = renderHook(
            ({ queries }: { queries: QueryEvent[] }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries,
                    mountedQueryUuids: null,
                    enabled: true,
                }),
            { initialProps: { queries: [readyQuery] } },
        );
        await settle();
        expect(lookupAnalysis).toHaveBeenCalledTimes(1);

        // The view changes and the first response lands before the new
        // view has started its own lookup.
        rerender({ queries: [other] });
        await act(async () => {
            resolvers[0](null);
        });
        rerender({ queries: [readyQuery] });
        expect(result.current.lookupPending).toBe(true);
        await settle();
        expect(lookupAnalysis).toHaveBeenCalledTimes(2);
        await act(async () => {
            resolvers[1](null);
        });
        expect(result.current.lookupPending).toBe(false);
    });

    it('looks up once after the view goes quiet', async () => {
        const { rerender } = renderHook(
            ({ queries }: { queries: QueryEvent[] }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries,
                    mountedQueryUuids: null,
                    enabled: true,
                }),
            { initialProps: { queries: [readyQuery] } },
        );
        await act(async () => {
            await vi.advanceTimersByTimeAsync(100);
        });
        rerender({
            queries: [
                readyQuery,
                {
                    ...readyQuery,
                    id: 'req-2',
                    queryUuid: 'q-2',
                    rawMetricQuery: {
                        exploreName: 'payments',
                        metrics: ['payments_total'],
                    },
                },
            ],
        });
        await settle();
        expect(lookupAnalysis).toHaveBeenCalledTimes(1);
        expect(lookupAnalysis).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                sources: [
                    { queryUuid: 'q-1', label: 'Orders' },
                    { queryUuid: 'q-2', label: 'Orders' },
                ],
            }),
        );
    });

    it('reports the lookup as pending until it answers with a miss', async () => {
        const { result } = render();
        expect(result.current.lookupPending).toBe(true);
        await settle();
        expect(result.current.state.status).toBe('idle');
        expect(result.current.lookupPending).toBe(false);
    });

    it('stops reporting the lookup as pending when it fails', async () => {
        vi.mocked(lookupAnalysis).mockRejectedValue(new Error('boom'));
        const { result } = render();
        expect(result.current.lookupPending).toBe(true);
        await settle();
        expect(result.current.state.status).toBe('idle');
        expect(result.current.lookupPending).toBe(false);
    });

    it('never reports a pending lookup while analysis is unavailable', async () => {
        const { result } = renderHook(() =>
            useDataAppAnalysis({
                projectUuid: 'proj-1',
                appUuid: 'app-a',
                queries: [readyQuery],
                mountedQueryUuids: null,
                enabled: false,
            }),
        );
        expect(result.current.lookupPending).toBe(false);
        await settle();
        expect(result.current.lookupPending).toBe(false);
    });

    it('opens with a stored analysis and its investigations when one exists', async () => {
        const stored = analysis('app-a');
        vi.mocked(lookupAnalysis).mockResolvedValue({
            analysis: stored,
            investigations: [
                {
                    investigationId: 'inv-1',
                    analysisId: stored.analysisId,
                    target: {
                        kind: 'app' as const,
                        appUuid: 'app-a',
                        appVersion: 1,
                    },
                    generatedAt: new Date(),
                    explanation: 'because',
                    anomaly: {
                        id: 'anom-1',
                        severity: 'high',
                        text: 't',
                        queryUuid: 'q-1',
                        fieldId: 'orders_count',
                        dimensionValues: {},
                        expected: null,
                        actual: '1',
                    },
                    agentUuid: 'agent-1',
                    threadUuid: 'thread-1',
                    queriesRun: 2,
                    partial: false,
                },
            ],
        });
        const { result } = render();
        await settle();
        expect(result.current.state.status).toBe('ready');
        expect(result.current.investigations['anom-1']?.status).toBe('ready');
        expect(detectAnalysisAnomalies).not.toHaveBeenCalled();
        expect(lookupAnalysis).toHaveBeenCalledTimes(1);

        // Analysing a view that already shows a current analysis regenerates.
        await act(async () => {
            await result.current.analyse();
        });
        expect(detectAnalysisAnomalies).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ force: true }),
        );
    });

    it('restores stored investigations when detect serves a cached analysis', async () => {
        const cached = analysis('app-a');
        vi.mocked(detectAnalysisAnomalies).mockResolvedValue({
            ...cached,
            investigations: [
                {
                    investigationId: 'inv-1',
                    analysisId: cached.analysisId,
                    target: {
                        kind: 'app' as const,
                        appUuid: 'app-a',
                        appVersion: 1,
                    },
                    generatedAt: new Date(),
                    explanation: 'because',
                    anomaly: {
                        id: 'anom-1',
                        severity: 'high',
                        text: 't',
                        queryUuid: 'q-1',
                        fieldId: 'orders_count',
                        dimensionValues: {},
                        expected: null,
                        actual: '1',
                    },
                    agentUuid: 'agent-1',
                    threadUuid: 'thread-1',
                    queriesRun: 2,
                    partial: false,
                },
            ],
        });
        const { result } = render();
        await settle();
        await act(async () => {
            await result.current.analyse();
        });
        expect(result.current.state.status).toBe('ready');
        expect(result.current.investigations['anom-1']?.status).toBe('ready');
    });

    it('stays idle on a lookup miss and does not force the first run', async () => {
        const { result } = render();
        await settle();
        expect(result.current.state.status).toBe('idle');
        await act(async () => {
            await result.current.analyse();
        });
        expect(detectAnalysisAnomalies).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ force: false }),
        );
    });

    it('runs detect on a lookup miss when the app analyses on load', async () => {
        const { result } = render(true);
        await settle();
        expect(lookupAnalysis).toHaveBeenCalledTimes(1);
        expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
        expect(detectAnalysisAnomalies).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                target: { kind: 'app', appUuid: 'app-a' },
                force: false,
            }),
        );
        expect(result.current.state.status).toBe('ready');
    });

    it('does not run detect on load when a stored analysis exists', async () => {
        vi.mocked(lookupAnalysis).mockResolvedValue({
            analysis: analysis('app-a'),
            investigations: [],
        });
        const { result } = render(true);
        await settle();
        expect(detectAnalysisAnomalies).not.toHaveBeenCalled();
        expect(result.current.state.status).toBe('ready');
    });

    it('re-runs detect once when the view changes and nothing is stored', async () => {
        const { result, rerender } = renderHook(
            ({ queries }: { queries: QueryEvent[] }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries,
                    mountedQueryUuids: null,
                    enabled: true,
                    autoAnalyse: true,
                }),
            { initialProps: { queries: [readyQuery] } },
        );
        await settle();
        expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
        rerender({
            queries: [
                readyQuery,
                { ...readyQuery, id: 'req-2', timestamp: 2, queryUuid: 'q-2' },
            ],
        });
        // The re-run is coming, so the viewer sees analysing immediately
        // instead of the old summary with a stale note.
        expect(result.current.state.status).toBe('analysing');
        await settle();
        expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(2);
        expect(result.current.state).toMatchObject({
            status: 'ready',
            stale: false,
        });
    });

    it('presents analysing while the changed view is still running its queries', async () => {
        vi.mocked(lookupAnalysis)
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({
                analysis: analysis('app-a'),
                investigations: [],
            });
        const { result, rerender } = renderHook(
            ({
                queries,
                mountedQueryUuids,
            }: {
                queries: QueryEvent[];
                mountedQueryUuids: string[];
            }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries,
                    mountedQueryUuids,
                    enabled: true,
                    autoAnalyse: true,
                }),
            {
                initialProps: {
                    queries: [readyQuery],
                    mountedQueryUuids: ['q-1'],
                },
            },
        );
        await settle();
        expect(result.current.state.status).toBe('ready');

        // Tab switch: the new view's query is still pending, so there is no
        // ready source yet — feedback must not wait for the warehouse.
        const pendingQuery: QueryEvent = {
            ...readyQuery,
            id: 'req-2',
            timestamp: 2,
            queryUuid: null,
            status: 'pending',
        };
        rerender({
            queries: [readyQuery, pendingQuery],
            mountedQueryUuids: [],
        });
        expect(result.current.state.status).toBe('analysing');

        // The query lands, the view settles, and the stored analysis loads.
        rerender({
            queries: [
                readyQuery,
                { ...pendingQuery, queryUuid: 'q-2', status: 'ready' },
            ],
            mountedQueryUuids: ['q-2'],
        });
        expect(result.current.state.status).toBe('analysing');
        await settle();
        expect(result.current.state).toMatchObject({
            status: 'ready',
            stale: false,
        });
        expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
    });

    describe('a view that re-runs its queries', () => {
        const rerun = { ...readyQuery, id: 'req-2', timestamp: 2 };
        const renderQueries = () =>
            renderHook(
                ({ queries }: { queries: QueryEvent[] }) =>
                    useDataAppAnalysis({
                        projectUuid: 'proj-1',
                        appUuid: 'app-a',
                        queries,
                        mountedQueryUuids: null,
                        enabled: true,
                    }),
                { initialProps: { queries: [readyQuery] } },
            );
        const analysed = async () => {
            const hook = renderQueries();
            await settle();
            await act(async () => {
                await hook.result.current.analyse();
            });
            expect(hook.result.current.state).toMatchObject({
                status: 'ready',
                stale: false,
            });
            return hook;
        };

        it('is not flagged stale while the queries are still running', async () => {
            const { result, rerender } = await analysed();
            rerender({
                queries: [
                    { ...rerun, status: 'running', queryUuid: null },
                ] as QueryEvent[],
            });
            expect(result.current.state).toMatchObject({
                status: 'ready',
                stale: false,
            });
        });

        it('is not flagged stale when the same rows come back', async () => {
            const { result, rerender } = await analysed();
            vi.mocked(lookupAnalysis).mockResolvedValue({
                analysis: analysis('app-a'),
                investigations: [],
            });
            rerender({ queries: [{ ...rerun, queryUuid: 'q-2' }] });
            expect(result.current.state).toMatchObject({
                stale: false,
                viewDiffers: true,
            });
            await settle();
            expect(result.current.state).toMatchObject({
                status: 'ready',
                stale: false,
                viewDiffers: false,
            });
        });

        it('is flagged stale once the lookup finds nothing for the new rows', async () => {
            const { result, rerender } = await analysed();
            rerender({ queries: [{ ...rerun, queryUuid: 'q-2' }] });
            // No warning yet, but the analysis is already off limits.
            expect(result.current.state).toMatchObject({
                stale: false,
                viewDiffers: true,
            });
            await settle();
            expect(result.current.state).toMatchObject({
                status: 'ready',
                stale: true,
                viewDiffers: true,
            });
        });
    });

    it('keeps the stale analysis when the changed view has nothing to analyse', async () => {
        const { result, rerender } = renderHook(
            ({ mountedQueryUuids }: { mountedQueryUuids: string[] }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries: [readyQuery],
                    mountedQueryUuids,
                    enabled: true,
                    autoAnalyse: true,
                }),
            { initialProps: { mountedQueryUuids: ['q-1'] } },
        );
        await settle();
        expect(result.current.state.status).toBe('ready');

        // A view with no queries never looks up, so analysing would hang.
        rerender({ mountedQueryUuids: [] });
        await settle();
        expect(result.current.state).toMatchObject({
            status: 'ready',
            stale: true,
        });
    });

    it('falls back to the stale analysis when the re-run lookup fails', async () => {
        const { result, rerender } = renderHook(
            ({ queries }: { queries: QueryEvent[] }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries,
                    mountedQueryUuids: null,
                    enabled: true,
                    autoAnalyse: true,
                }),
            { initialProps: { queries: [readyQuery] } },
        );
        await settle();
        expect(result.current.state.status).toBe('ready');

        vi.mocked(lookupAnalysis).mockRejectedValueOnce(
            new Error('lookup down'),
        );
        rerender({
            queries: [
                readyQuery,
                { ...readyQuery, id: 'req-2', timestamp: 2, queryUuid: 'q-2' },
            ],
        });
        expect(result.current.state.status).toBe('analysing');
        await settle();
        // No run is coming; the old summary with its stale note is honest.
        expect(result.current.state).toMatchObject({
            status: 'ready',
            stale: true,
        });
        expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
    });

    describe('investigations that outlive the panel state', () => {
        const PENDING_KEY = 'analysis:pending-investigations';
        const anomaly = {
            id: 'anom-1',
            severity: 'high' as const,
            text: 'Orders doubled',
            queryUuid: 'q-1',
            fieldId: 'orders_count',
            dimensionValues: {},
            expected: null,
        };
        const stored = { ...analysis('app-a'), anomalies: [anomaly] };
        const investigation = {
            investigationId: 'inv-1',
            analysisId: stored.analysisId,
            target: stored.target,
            generatedAt: new Date(),
            explanation: 'because',
            anomaly,
        };
        const pendingKey = `${stored.analysisId}:anom-1`;
        const pendingJobs = () =>
            JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? '{}');
        const rememberJob = (startedAt = Date.now()) =>
            window.localStorage.setItem(
                PENDING_KEY,
                JSON.stringify({ [pendingKey]: { jobId: 'job-1', startedAt } }),
            );
        // One controllable wait per call, oldest first.
        const waits: {
            resolve: (v: unknown) => void;
            reject: (e: unknown) => void;
        }[] = [];
        const renderQueries = () =>
            renderHook(
                ({ queries }: { queries: QueryEvent[] }) =>
                    useDataAppAnalysis({
                        projectUuid: 'proj-1',
                        appUuid: 'app-a',
                        queries,
                        mountedQueryUuids: null,
                        enabled: true,
                    }),
                { initialProps: { queries: [readyQuery] } },
            );
        const rerunQueries = [
            { ...readyQuery, id: 'req-2', timestamp: 2, queryUuid: 'q-2' },
        ];

        beforeEach(() => {
            window.localStorage.clear();
            waits.length = 0;
            vi.mocked(lookupAnalysis).mockResolvedValue({
                analysis: stored,
                investigations: [],
            } as never);
            vi.mocked(queueAnalysisInvestigation).mockResolvedValue('job-1');
            vi.mocked(resumeAnalysisInvestigation).mockImplementation(
                () =>
                    new Promise((resolve, reject) => {
                        waits.push({ resolve, reject });
                    }) as never,
            );
        });

        it('remembers the queued job and forgets it once it finishes', async () => {
            const { result } = render();
            await settle();
            await act(async () => {
                await result.current.investigate('anom-1', 'agent-1');
            });
            expect(pendingJobs()).toMatchObject({
                [pendingKey]: { jobId: 'job-1' },
            });
            expect(result.current.investigations['anom-1']).toEqual({
                status: 'running',
            });

            await act(async () => {
                waits[0].resolve(investigation);
            });
            expect(pendingJobs()).toEqual({});
            expect(result.current.investigations['anom-1']).toMatchObject({
                status: 'ready',
            });
            expect(resumeAnalysisInvestigation).toHaveBeenCalledTimes(1);
        });

        it('shows the finding as running after a reload, then its result', async () => {
            rememberJob();
            const { result } = render();
            await settle();
            expect(resumeAnalysisInvestigation).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({ jobId: 'job-1' }),
            );
            expect(result.current.investigations['anom-1']).toEqual({
                status: 'running',
            });

            await act(async () => {
                waits[0].resolve(investigation);
            });
            expect(result.current.investigations['anom-1']).toMatchObject({
                status: 'ready',
            });
            expect(pendingJobs()).toEqual({});
            expect(queueAnalysisInvestigation).not.toHaveBeenCalled();
        });

        it('does not wait on a job whose result already came with the analysis', async () => {
            rememberJob();
            vi.mocked(lookupAnalysis).mockResolvedValue({
                analysis: stored,
                investigations: [investigation],
            } as never);
            const { result } = render();
            await settle();
            expect(resumeAnalysisInvestigation).not.toHaveBeenCalled();
            expect(result.current.investigations['anom-1']).toMatchObject({
                status: 'ready',
            });
            expect(pendingJobs()).toEqual({});
        });

        it('ignores a remembered job past the investigation deadline', async () => {
            rememberJob(Date.now() - 16 * 60 * 1000);
            const { result } = render();
            await settle();
            expect(resumeAnalysisInvestigation).not.toHaveBeenCalled();
            expect(result.current.investigations['anom-1']).toBeUndefined();
        });

        it('keeps the finding running when a refresh lands on the same analysis', async () => {
            const { result, rerender } = renderQueries();
            await settle();
            await act(async () => {
                await result.current.investigate('anom-1', 'agent-1');
            });

            // Same rows, new query uuids: the lookup serves the same stored
            // analysis, with no finished investigation yet.
            rerender({ queries: rerunQueries });
            await settle();
            expect(lookupAnalysis).toHaveBeenCalledTimes(2);
            expect(result.current.investigations['anom-1']).toEqual({
                status: 'running',
            });
            // Still the one job, waited on once.
            expect(queueAnalysisInvestigation).toHaveBeenCalledTimes(1);
            expect(resumeAnalysisInvestigation).toHaveBeenCalledTimes(1);

            await act(async () => {
                waits[0].resolve(investigation);
            });
            expect(result.current.investigations['anom-1']).toMatchObject({
                status: 'ready',
            });
        });

        it('never shows a result under another analysis with the same anomaly id', async () => {
            const { result, rerender } = renderQueries();
            await settle();
            await act(async () => {
                await result.current.investigate('anom-1', 'agent-1');
            });

            vi.mocked(lookupAnalysis).mockResolvedValue({
                analysis: { ...stored, analysisId: 'analysis-other' },
                investigations: [],
            } as never);
            rerender({ queries: rerunQueries });
            await settle();
            expect(result.current.state).toMatchObject({
                status: 'ready',
                analysis: { analysisId: 'analysis-other' },
            });

            await act(async () => {
                waits[0].resolve(investigation);
            });
            expect(result.current.investigations['anom-1']).toBeUndefined();
        });

        it('keeps the job after a dropped request and waits on it again on retry', async () => {
            const { result } = render();
            await settle();
            await act(async () => {
                await result.current.investigate('anom-1', 'agent-1');
            });
            await act(async () => {
                waits[0].reject(new TypeError('Failed to fetch'));
            });
            expect(result.current.investigations['anom-1']).toMatchObject({
                status: 'error',
            });
            expect(pendingJobs()).toMatchObject({
                [pendingKey]: { jobId: 'job-1' },
            });

            await act(async () => {
                await result.current.investigate('anom-1', 'agent-1');
            });
            expect(queueAnalysisInvestigation).toHaveBeenCalledTimes(1);
            expect(resumeAnalysisInvestigation).toHaveBeenCalledTimes(2);
            expect(result.current.investigations['anom-1']).toEqual({
                status: 'running',
            });
        });

        it('forgets the job when the investigation itself failed', async () => {
            const { result } = render();
            await settle();
            await act(async () => {
                await result.current.investigate('anom-1', 'agent-1');
            });
            await act(async () => {
                waits[0].reject(new InvestigationFailedError('Job failed'));
            });
            expect(result.current.investigations['anom-1']).toEqual({
                status: 'error',
                message: 'Job failed',
            });
            expect(pendingJobs()).toEqual({});

            await act(async () => {
                await result.current.investigate('anom-1', 'agent-1');
            });
            expect(queueAnalysisInvestigation).toHaveBeenCalledTimes(2);
        });
    });

    it('drops a finished analysis when the app changes', async () => {
        const { result, rerender } = render();
        await act(async () => {
            await result.current.analyse();
        });
        expect(result.current.state.status).toBe('ready');

        rerender({ appUuid: 'app-b' });
        expect(result.current.state.status).toBe('idle');
        expect(result.current.investigations).toEqual({});
    });

    it('shows the analysis of the current view when an older detect resolves late', async () => {
        const resolvers: ((v: ReturnType<typeof analysis>) => void)[] = [];
        vi.mocked(detectAnalysisAnomalies).mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolvers.push(resolve);
                }),
        );
        const { result, rerender } = renderHook(
            ({ queries }: { queries: QueryEvent[] }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries,
                    mountedQueryUuids: null,
                    enabled: true,
                }),
            { initialProps: { queries: [readyQuery] } },
        );
        await settle();
        // Detect A on view A; the filters change; detect B on view B.
        act(() => {
            void result.current.analyse();
        });
        rerender({
            queries: [{ ...readyQuery, id: 'req-2', queryUuid: 'q-2' }],
        });
        await settle();
        act(() => {
            void result.current.analyse();
        });
        expect(resolvers).toHaveLength(2);
        expect(detectAnalysisAnomalies).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({
                sources: [{ queryUuid: 'q-2', label: 'Orders' }],
            }),
        );

        const late = { ...analysis('app-a'), headline: 'View A (late)' };
        const current = { ...analysis('app-a'), headline: 'View B' };
        await act(async () => resolvers[1](current));
        expect(result.current.state).toMatchObject({
            status: 'ready',
            stale: false,
            analysis: { headline: 'View B' },
        });
        await act(async () => resolvers[0](late));
        expect(result.current.state).toMatchObject({
            status: 'ready',
            stale: false,
            analysis: { headline: 'View B' },
        });
    });

    describe('analysis on load declared after the lookup', () => {
        const QUERIES = [readyQuery];
        const renderLate = () =>
            renderHook(
                ({ autoAnalyse }: { autoAnalyse: boolean }) =>
                    useDataAppAnalysis({
                        projectUuid: 'proj-1',
                        appUuid: 'app-a',
                        queries: QUERIES,
                        mountedQueryUuids: null,
                        enabled: true,
                        autoAnalyse,
                    }),
                { initialProps: { autoAnalyse: false } },
            );

        it('runs detect once when turned on after a lookup miss', async () => {
            const { result, rerender } = renderLate();
            await settle();
            expect(lookupAnalysis).toHaveBeenCalledTimes(1);
            expect(detectAnalysisAnomalies).not.toHaveBeenCalled();
            expect(result.current.state.status).toBe('idle');

            rerender({ autoAnalyse: true });
            await settle();
            expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
            expect(result.current.state.status).toBe('ready');

            // Toggling again for the same view never re-runs.
            rerender({ autoAnalyse: false });
            rerender({ autoAnalyse: true });
            await settle();
            expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
            expect(lookupAnalysis).toHaveBeenCalledTimes(1);
        });

        it('keeps a stored analysis when turned on after a lookup hit', async () => {
            vi.mocked(lookupAnalysis).mockResolvedValue({
                analysis: analysis('app-a'),
                investigations: [],
            });
            const { result, rerender } = renderLate();
            await settle();
            expect(result.current.state.status).toBe('ready');

            rerender({ autoAnalyse: true });
            await settle();
            expect(detectAnalysisAnomalies).not.toHaveBeenCalled();
            expect(result.current.state.status).toBe('ready');
        });
    });

    it('auto-runs once per view generation, not once per query event', async () => {
        const { rerender } = renderHook(
            ({ queries }: { queries: QueryEvent[] }) =>
                useDataAppAnalysis({
                    projectUuid: 'proj-1',
                    appUuid: 'app-a',
                    queries,
                    mountedQueryUuids: null,
                    enabled: true,
                    autoAnalyse: true,
                }),
            { initialProps: { queries: [readyQuery] } },
        );
        await settle();
        expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
        // Same generation: a re-emitted event and a pending sibling change
        // nothing the analysis keys on.
        rerender({ queries: [{ ...readyQuery, timestamp: 2 }] });
        await settle();
        rerender({
            queries: [
                { ...readyQuery, timestamp: 2 },
                {
                    ...readyQuery,
                    id: 'req-p',
                    queryUuid: null,
                    status: 'pending',
                },
            ],
        });
        await settle();
        expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
    });

    describe('expired sources', () => {
        const expired = {
            status: 'error',
            error: {
                statusCode: 410,
                name: 'DataAppSourcesExpiredError',
                message: 'expired',
                data: { code: 'sources_expired' },
            },
        };
        const reloadedQueries: QueryEvent[] = [
            { ...readyQuery, id: 'req-2', timestamp: 2, queryUuid: 'q-2' },
        ];

        it('reloads the app once, then analyses the fresh view', async () => {
            vi.mocked(detectAnalysisAnomalies)
                .mockRejectedValueOnce(expired)
                .mockImplementation(async (_lightdashApi, { target }) =>
                    analysis(target.kind === 'app' ? target.appUuid : ''),
                );
            const onSourcesExpired = vi.fn();
            const { result, rerender } = renderHook(
                ({ queries }: { queries: QueryEvent[] }) =>
                    useDataAppAnalysis({
                        projectUuid: 'proj-1',
                        appUuid: 'app-a',
                        queries,
                        mountedQueryUuids: null,
                        enabled: true,
                        onSourcesExpired,
                    }),
                { initialProps: { queries: [readyQuery] } },
            );
            await settle();
            await act(async () => {
                await result.current.analyse();
            });
            expect(onSourcesExpired).toHaveBeenCalledTimes(1);
            expect(result.current.state.status).toBe('idle');

            // The reload re-runs the app's queries under new uuids.
            rerender({ queries: reloadedQueries });
            await settle();
            expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(2);
            expect(detectAnalysisAnomalies).toHaveBeenLastCalledWith(
                expect.anything(),
                expect.objectContaining({
                    sources: [{ queryUuid: 'q-2', label: 'Orders' }],
                    force: false,
                }),
            );
            expect(result.current.state.status).toBe('ready');
        });

        it('gives up with a distinct error when the fresh view expires too', async () => {
            vi.mocked(detectAnalysisAnomalies).mockRejectedValue(expired);
            const onSourcesExpired = vi.fn();
            const { result, rerender } = renderHook(
                ({ queries }: { queries: QueryEvent[] }) =>
                    useDataAppAnalysis({
                        projectUuid: 'proj-1',
                        appUuid: 'app-a',
                        queries,
                        mountedQueryUuids: null,
                        enabled: true,
                        onSourcesExpired,
                    }),
                { initialProps: { queries: [readyQuery] } },
            );
            await settle();
            await act(async () => {
                await result.current.analyse();
            });
            rerender({ queries: reloadedQueries });
            await settle();
            expect(onSourcesExpired).toHaveBeenCalledTimes(1);
            expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(2);
            expect(result.current.state).toMatchObject({
                status: 'error',
                message: expect.stringMatching(/expired/),
            });
        });

        it('consumes the retry when the fresh view has a stored analysis', async () => {
            vi.mocked(detectAnalysisAnomalies).mockRejectedValueOnce(expired);
            const { result, rerender } = renderHook(
                ({ queries }: { queries: QueryEvent[] }) =>
                    useDataAppAnalysis({
                        projectUuid: 'proj-1',
                        appUuid: 'app-a',
                        queries,
                        mountedQueryUuids: null,
                        enabled: true,
                        onSourcesExpired: vi.fn(),
                    }),
                { initialProps: { queries: [readyQuery] } },
            );
            await settle();
            await act(async () => {
                await result.current.analyse();
            });
            vi.mocked(lookupAnalysis).mockResolvedValueOnce({
                analysis: analysis('app-a'),
                investigations: [],
            });
            rerender({ queries: reloadedQueries });
            await settle();
            expect(result.current.state.status).toBe('ready');
            expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);

            // A later filter change that misses must not analyse on its own.
            rerender({
                queries: [{ ...readyQuery, id: 'req-3', queryUuid: 'q-3' }],
            });
            await settle();
            expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
        });

        it('forgets the retry when the app changes', async () => {
            vi.mocked(detectAnalysisAnomalies).mockRejectedValueOnce(expired);
            const { result, rerender } = renderHook(
                ({ appUuid }: { appUuid: string }) =>
                    useDataAppAnalysis({
                        projectUuid: 'proj-1',
                        appUuid,
                        queries: [readyQuery],
                        mountedQueryUuids: null,
                        enabled: true,
                        onSourcesExpired: vi.fn(),
                    }),
                { initialProps: { appUuid: 'app-a' } },
            );
            await settle();
            await act(async () => {
                await result.current.analyse();
            });
            rerender({ appUuid: 'app-b' });
            await settle();
            expect(result.current.state.status).toBe('idle');
            expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
        });

        it('reports the second expiry when the reloaded lookup expires', async () => {
            vi.mocked(detectAnalysisAnomalies).mockRejectedValueOnce(expired);
            const { result, rerender } = renderHook(
                ({ queries }: { queries: QueryEvent[] }) =>
                    useDataAppAnalysis({
                        projectUuid: 'proj-1',
                        appUuid: 'app-a',
                        queries,
                        mountedQueryUuids: null,
                        enabled: true,
                        onSourcesExpired: vi.fn(),
                    }),
                { initialProps: { queries: [readyQuery] } },
            );
            await settle();
            await act(async () => {
                await result.current.analyse();
            });
            vi.mocked(lookupAnalysis).mockRejectedValueOnce(expired);
            rerender({ queries: reloadedQueries });
            await settle();
            expect(detectAnalysisAnomalies).toHaveBeenCalledTimes(1);
            expect(result.current.state).toMatchObject({
                status: 'error',
                message: expect.stringMatching(/expired/),
            });
        });

        it('still swallows an expired lookup outside a retry', async () => {
            vi.mocked(lookupAnalysis).mockRejectedValueOnce(expired);
            const { result } = render();
            await settle();
            expect(result.current.state.status).toBe('idle');
        });

        it('is a plain error where the host cannot reload the app', async () => {
            vi.mocked(detectAnalysisAnomalies).mockRejectedValue(expired);
            const { result } = render();
            await settle();
            await act(async () => {
                await result.current.analyse();
            });
            expect(result.current.state).toMatchObject({
                status: 'error',
                message: expect.stringMatching(/expired/),
            });
        });
    });

    it('ignores a response that arrives after the app changed', async () => {
        let resolve: (value: ReturnType<typeof analysis>) => void = () => {};
        vi.mocked(detectAnalysisAnomalies).mockImplementation(
            () =>
                new Promise((r) => {
                    resolve = r;
                }),
        );
        const { result, rerender } = render();
        act(() => {
            void result.current.analyse();
        });
        expect(result.current.state.status).toBe('analysing');

        rerender({ appUuid: 'app-b' });
        expect(result.current.state.status).toBe('idle');
        await act(async () => resolve(analysis('app-a')));
        expect(result.current.state.status).toBe('idle');
    });
});
