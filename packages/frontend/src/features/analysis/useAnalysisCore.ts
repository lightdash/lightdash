import {
    type AnalysisTargetLocator,
    type ApiError,
    type DataAppAnalysis,
    type DataAppAnalysisSource,
    type DataAppInstructionInvestigation,
    type DataAppInvestigation,
} from '@lightdash/common';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';
import {
    detectAnalysisAnomalies,
    isTerminalInvestigationError,
    investigateAnalysisInstruction,
    lookupAnalysis,
    queueAnalysisInvestigation,
    resumeAnalysisInvestigation,
} from './api';
import {
    forgetPendingInvestigation,
    pendingInvestigationJobs,
    rememberPendingInvestigation,
} from './pendingInvestigations';
import { sourcesSignature } from './sourcesSignature';

export type InvestigationState =
    | { status: 'idle' }
    | { status: 'running' }
    | { status: 'ready'; investigation: DataAppInvestigation }
    | { status: 'error'; message: string };

export type InstructionInvestigationState =
    | { status: 'running' }
    | { status: 'ready'; investigation: DataAppInstructionInvestigation }
    | { status: 'error'; message: string };

export type AnalysisState =
    | { status: 'idle' }
    | { status: 'analysing' }
    | {
          status: 'ready';
          analysis: DataAppAnalysis;
          /** The view is known to differ from the analysed one: warn. */
          stale: boolean;
          /**
           * The view is not the analysed one, decided or not. Set before
           * `stale`, while the changed view is still loading or looked up:
           * nothing may act on the analysis (investigate) in that window.
           */
          viewDiffers: boolean;
      }
    | { status: 'error'; message: string };

const errorMessage = (e: unknown): string =>
    (e as ApiError)?.error?.message ??
    (e instanceof Error ? e.message : 'Something went wrong');

const errorCode = (e: unknown): string | undefined =>
    ((e as ApiError)?.error?.data as { code?: string } | undefined)?.code;

// Limits an auto-run should absorb silently: the viewer's minute bucket or
// the org's daily cap. A manual run still shows the message.
const isLimited = (e: unknown): boolean =>
    (e as ApiError)?.error?.statusCode === 429 ||
    errorCode(e) === 'budget_exhausted';

// The stored rows behind a source are gone; the page re-runs its queries once.
const isSourcesExpired = (e: unknown): boolean =>
    errorCode(e) === 'sources_expired';

const EXPIRED_TWICE_MESSAGE =
    'The data behind this view expired. Refresh and analyse again.';

const LOOKUP_QUIET_MS = 400;

type ScopedState = {
    scope: string;
    state: AnalysisState;
    analysedSignature: string | null;
    /** Last view signature a stored analysis was looked up for. */
    lookedUpSignature: string | null;
    /** View signature whose lookup failed: no auto re-run is coming for it. */
    failedLookupSignature: string | null;
    /** View signature whose lookup found no stored analysis. */
    missedLookupSignature: string | null;
    /** View signature whose lookup has answered, whatever the outcome. */
    settledLookupSignature: string | null;
    /** Bumped each time a run or lookup puts an analysis on screen. */
    analysisLoads: number;
    investigations: Record<string, InvestigationState>;
    /** App-authored instruction investigations, keyed by the app's requestId.
     *  Independent of the detection lifecycle: an analyse never resets them. */
    instructionInvestigations: Record<string, InstructionInvestigationState>;
};

const freshState = (scope: string): ScopedState => ({
    scope,
    state: { status: 'idle' },
    analysedSignature: null,
    lookedUpSignature: null,
    failedLookupSignature: null,
    missedLookupSignature: null,
    settledLookupSignature: null,
    analysisLoads: 0,
    investigations: {},
    instructionInvestigations: {},
});

// Newest investigation per anomaly wins; records arrive oldest first.
const investigationsByAnomaly = (
    records: DataAppInvestigation[],
): Record<string, InvestigationState> =>
    Object.fromEntries(
        records.map((investigation) => [
            investigation.anomaly.id,
            { status: 'ready', investigation },
        ]),
    );

const targetScope = (projectUuid: string, target: AnalysisTargetLocator) =>
    target.kind === 'app'
        ? `${projectUuid}:app:${target.appUuid}`
        : `${projectUuid}:dashboard:${target.dashboardUuid}`;

/**
 * Drives one "Analyse this view" panel over any analysis target: runs
 * lookup/detect over the sources the page supplies, runs investigations per
 * anomaly, and flags the result stale when the view's sources change.
 * Responses for an older run are dropped so a slow request never overwrites
 * a new view.
 */
export const useAnalysisCore = ({
    projectUuid,
    target,
    sources,
    inFlight,
    enabled,
    autoAnalyse = false,
    instructions = null,
    onSourcesExpired,
}: {
    projectUuid: string;
    target: AnalysisTargetLocator;
    /** The current view's queries, chosen by the page. */
    sources: DataAppAnalysisSource[];
    /** True while the page still has queries running. */
    inFlight: boolean;
    /**
     * Analysis is on for this org and viewer. Off, the hook makes no request
     * at all, so pages in orgs without the feature behave exactly as before.
     */
    enabled: boolean;
    /** Run detect on a quiet view that has no stored analysis. */
    autoAnalyse?: boolean;
    /** Author guidance forwarded to the model. Part of the analysis
     *  identity: a change re-looks-up and never reuses a stored analysis
     *  generated under other instructions. */
    instructions?: string | null;
    /**
     * Re-run the page's queries. Called at most once per analyse when the
     * sources expired; the fresh view is analysed again.
     */
    onSourcesExpired?: () => void;
}) => {
    const lightdashApi = useLightdashApi();
    // Instructions join the view identity so a stored analysis generated
    // under other guidance is never shown for this one.
    const signature = useMemo(
        () => `${sourcesSignature(sources)}|instr:${instructions ?? ''}`,
        [sources, instructions],
    );

    // All analysis state is keyed by project+target and read through the
    // current key, so switching targets never renders the previous target's
    // analysis, not even for the render before the reset effect runs.
    const scope = targetScope(projectUuid, target);
    const [stored, setStored] = useState<ScopedState>(() => freshState(scope));
    const current = stored.scope === scope ? stored : freshState(scope);
    const runRef = useRef(0);
    // The scope whose reload for expired sources is in flight: its next
    // view is analysed without being asked, as a retry that never reloads
    // again. Consumed by whatever that view resolves to, or a target switch.
    const retryAfterReloadRef = useRef<string | null>(null);
    // Investigation jobs this hook instance is waiting on right now.
    const activeJobsRef = useRef(new Set<string>());
    const onSourcesExpiredRef = useRef(onSourcesExpired);
    onSourcesExpiredRef.current = onSourcesExpired;

    useEffect(() => {
        if (stored.scope === scope) return;
        runRef.current += 1;
        retryAfterReloadRef.current = null;
        setStored(freshState(scope));
    }, [scope, stored.scope]);

    const patch = useCallback(
        (requestScope: string, update: (prev: ScopedState) => ScopedState) =>
            setStored((prev) =>
                prev.scope === requestScope ? update(prev) : prev,
            ),
        [],
    );

    const analyse = useCallback(
        async (
            sourcesToAnalyse: DataAppAnalysisSource[],
            force: boolean,
            auto = false,
            isRetry = false,
        ) => {
            runRef.current += 1;
            const run = runRef.current;
            patch(scope, (prev) => ({
                ...prev,
                state: { status: 'analysing' },
                investigations: {},
            }));
            try {
                const { investigations, ...analysis } =
                    await detectAnalysisAnomalies(lightdashApi, {
                        projectUuid,
                        target,
                        sources: sourcesToAnalyse,
                        instructions,
                        force,
                    });
                if (run !== runRef.current) return;
                patch(scope, (prev) => ({
                    ...prev,
                    analysedSignature: `${sourcesSignature(
                        sourcesToAnalyse,
                    )}|instr:${instructions ?? ''}`,
                    state: {
                        status: 'ready',
                        analysis,
                        stale: false,
                        viewDiffers: false,
                    },
                    // A cache hit carries the viewer's stored investigations.
                    investigations: investigationsByAnomaly(investigations),
                    analysisLoads: prev.analysisLoads + 1,
                }));
            } catch (e) {
                if (run !== runRef.current) return;
                if (isSourcesExpired(e)) {
                    const reload = onSourcesExpiredRef.current;
                    if (reload && !isRetry) {
                        retryAfterReloadRef.current = scope;
                        patch(scope, (prev) => ({
                            ...prev,
                            state: { status: 'idle' },
                        }));
                        reload();
                        return;
                    }
                    patch(scope, (prev) => ({
                        ...prev,
                        state: {
                            status: 'error',
                            message: EXPIRED_TWICE_MESSAGE,
                        },
                    }));
                    return;
                }
                // Auto-run hit a limit: nothing to show, the next view
                // change tries again.
                if (auto && isLimited(e)) {
                    patch(scope, (prev) => ({
                        ...prev,
                        state: { status: 'idle' },
                    }));
                    return;
                }
                patch(scope, (prev) => ({
                    ...prev,
                    state: { status: 'error', message: errorMessage(e) },
                }));
            }
        },
        [projectUuid, target, scope, patch, lightdashApi, instructions],
    );

    const { state } = current;
    const stale =
        state.status === 'ready' &&
        current.analysedSignature !== null &&
        current.analysedSignature !== signature;

    // A view that was analysed before (by this viewer, or by anyone with the
    // same rows) opens with its findings; a miss runs detect only when the
    // page asks for analysis on load.
    const shouldLookUp =
        enabled &&
        sources.length > 0 &&
        !inFlight &&
        current.lookedUpSignature !== signature &&
        (state.status === 'idle' || (state.status === 'ready' && stale));
    // Queries settle one by one on open; wait for a quiet view so a single
    // lookup covers the final set.
    const signatureRef = useRef(signature);
    signatureRef.current = signature;
    const autoAnalyseRef = useRef(autoAnalyse);
    autoAnalyseRef.current = autoAnalyse;
    useEffect(() => {
        if (!shouldLookUp) return undefined;
        const run = runRef.current;
        // A discarded response decided nothing: coming back to this view
        // must look it up again, or it would stay undecided for good.
        const forgetDiscardedLookup = () =>
            patch(scope, (prev) =>
                prev.lookedUpSignature === signature
                    ? { ...prev, lookedUpSignature: null }
                    : prev,
            );
        const timer = setTimeout(() => {
            patch(scope, (prev) => ({ ...prev, lookedUpSignature: signature }));
            lookupAnalysis(lightdashApi, {
                projectUuid,
                target,
                sources,
                instructions,
            })
                .then((found) => {
                    // Drop a response for a view that is no longer current:
                    // a newer analyse run, or a later lookup for other rows.
                    if (
                        run !== runRef.current ||
                        signature !== signatureRef.current
                    ) {
                        forgetDiscardedLookup();
                        return;
                    }
                    patch(scope, (prev) => ({
                        ...prev,
                        settledLookupSignature: signature,
                    }));
                    const retrying = retryAfterReloadRef.current === scope;
                    retryAfterReloadRef.current = null;
                    if (!found) {
                        if (retrying) {
                            void analyse(sources, false, true, true);
                        } else if (autoAnalyseRef.current) {
                            void analyse(sources, false, true);
                        } else {
                            patch(scope, (prev) => ({
                                ...prev,
                                missedLookupSignature: signature,
                            }));
                        }
                        return;
                    }
                    patch(scope, (prev) => ({
                        ...prev,
                        analysedSignature: signature,
                        state: {
                            status: 'ready',
                            analysis: found.analysis,
                            stale: false,
                            viewDiffers: false,
                        },
                        investigations: investigationsByAnomaly(
                            found.investigations,
                        ),
                        analysisLoads: prev.analysisLoads + 1,
                    }));
                })
                .catch((e: unknown) => {
                    if (
                        run !== runRef.current ||
                        signature !== signatureRef.current
                    ) {
                        forgetDiscardedLookup();
                        return;
                    }
                    patch(scope, (prev) => ({
                        ...prev,
                        settledLookupSignature: signature,
                    }));
                    // The reloaded view expired as well: the same dead end
                    // detect would reach, reported instead of swallowed.
                    if (
                        retryAfterReloadRef.current === scope &&
                        isSourcesExpired(e)
                    ) {
                        retryAfterReloadRef.current = null;
                        patch(scope, (prev) => ({
                            ...prev,
                            state: {
                                status: 'error',
                                message: EXPIRED_TWICE_MESSAGE,
                            },
                        }));
                        return;
                    }
                    // Any other failed lookup is not an error state (Analyse
                    // still works), but stop presenting a pending auto-run.
                    patch(scope, (prev) => ({
                        ...prev,
                        failedLookupSignature: signature,
                    }));
                });
        }, LOOKUP_QUIET_MS);
        return () => clearTimeout(timer);
    }, [
        shouldLookUp,
        scope,
        signature,
        sources,
        instructions,
        projectUuid,
        target,
        patch,
        analyse,
        lightdashApi,
    ]);

    // Analysis on load switched on after this view's lookup already missed
    // (a summary mounted late): no further lookup is coming, so run now.
    const lateAutoRun =
        enabled &&
        autoAnalyse &&
        !inFlight &&
        current.missedLookupSignature === signature &&
        (state.status === 'idle' || (state.status === 'ready' && stale));
    useEffect(() => {
        if (!lateAutoRun) return;
        patch(scope, (prev) => ({ ...prev, missedLookupSignature: null }));
        void analyse(sources, false, true);
    }, [lateAutoRun, scope, sources, patch, analyse]);

    // An investigation belongs to one analysis: its state is written only
    // while that analysis is the one on screen, whichever run or lookup put
    // it there. Another analysis can carry the same anomaly id.
    const setInvestigation = useCallback(
        (analysisId: string, anomalyId: string, value: InvestigationState) =>
            patch(scope, (prev) =>
                prev.state.status === 'ready' &&
                prev.state.analysis.analysisId === analysisId
                    ? {
                          ...prev,
                          investigations: {
                              ...prev.investigations,
                              [anomalyId]: value,
                          },
                      }
                    : prev,
            ),
        [scope, patch],
    );

    // Waits on a queued job. The remembered job id outlives a dropped
    // request, since the worker may still be running: only a confirmed end
    // (result, failed job, rejected request) forgets it.
    const waitOnInvestigation = useCallback(
        (analysisId: string, anomalyId: string, jobId: string) => {
            activeJobsRef.current.add(jobId);
            setInvestigation(analysisId, anomalyId, { status: 'running' });
            resumeAnalysisInvestigation(lightdashApi, {
                projectUuid,
                target,
                jobId,
            })
                .then((investigation) => {
                    forgetPendingInvestigation(analysisId, anomalyId);
                    setInvestigation(analysisId, anomalyId, {
                        status: 'ready',
                        investigation,
                    });
                })
                .catch((e: unknown) => {
                    if (isTerminalInvestigationError(e)) {
                        forgetPendingInvestigation(analysisId, anomalyId);
                    }
                    setInvestigation(analysisId, anomalyId, {
                        status: 'error',
                        message: errorMessage(e),
                    });
                })
                .finally(() => {
                    activeJobsRef.current.delete(jobId);
                });
        },
        [projectUuid, target, setInvestigation, lightdashApi],
    );

    const investigate = useCallback(
        async (anomalyId: string, agentUuid: string) => {
            if (state.status !== 'ready') return;
            const { analysisId } = state.analysis;
            // A job for this finding is still remembered (a retry after a
            // dropped request): wait on it rather than queue a second run.
            const remembered = pendingInvestigationJobs(analysisId)[anomalyId];
            if (remembered) {
                if (activeJobsRef.current.has(remembered)) {
                    setInvestigation(analysisId, anomalyId, {
                        status: 'running',
                    });
                } else {
                    waitOnInvestigation(analysisId, anomalyId, remembered);
                }
                return;
            }
            setInvestigation(analysisId, anomalyId, { status: 'running' });
            try {
                const jobId = await queueAnalysisInvestigation(lightdashApi, {
                    projectUuid,
                    target,
                    analysisId,
                    anomalyId,
                    agentUuid,
                });
                rememberPendingInvestigation(analysisId, anomalyId, jobId);
                waitOnInvestigation(analysisId, anomalyId, jobId);
            } catch (e) {
                setInvestigation(analysisId, anomalyId, {
                    status: 'error',
                    message: errorMessage(e),
                });
            }
        },
        [
            projectUuid,
            target,
            state,
            setInvestigation,
            waitOnInvestigation,
            lightdashApi,
        ],
    );

    // The analysis on screen was (re)loaded: a reload, a refresh landing on
    // the same stored analysis, or a cached run. Its stored investigations
    // replaced the local ones, so every finding with a remembered job is put
    // back to running, waiting on the job again unless this hook already is.
    const readyAnalysis = state.status === 'ready' ? state.analysis : null;
    const investigationsRef = useRef(current.investigations);
    investigationsRef.current = current.investigations;
    useEffect(() => {
        if (!enabled || !readyAnalysis) return;
        const { analysisId, anomalies } = readyAnalysis;
        const pending = pendingInvestigationJobs(analysisId);
        anomalies.forEach(({ id: anomalyId }) => {
            const jobId = pending[anomalyId];
            if (!jobId) return;
            // Already answered: the stored result came with the analysis.
            if (investigationsRef.current[anomalyId]?.status === 'ready') {
                forgetPendingInvestigation(analysisId, anomalyId);
                return;
            }
            if (activeJobsRef.current.has(jobId)) {
                setInvestigation(analysisId, anomalyId, { status: 'running' });
                return;
            }
            waitOnInvestigation(analysisId, anomalyId, jobId);
        });
    }, [
        enabled,
        readyAnalysis,
        current.analysisLoads,
        setInvestigation,
        waitOnInvestigation,
    ]);

    const investigateInstruction = useCallback(
        async (
            requestId: string,
            instruction: string,
            instructionSources: DataAppAnalysisSource[],
            agentUuid: string,
        ) => {
            const setInvestigation = (value: InstructionInvestigationState) =>
                patch(scope, (prev) => ({
                    ...prev,
                    instructionInvestigations: {
                        ...prev.instructionInvestigations,
                        [requestId]: value,
                    },
                }));
            setInvestigation({ status: 'running' });
            try {
                const investigation = await investigateAnalysisInstruction(
                    lightdashApi,
                    {
                        projectUuid,
                        target,
                        instruction,
                        sources: instructionSources,
                        agentUuid,
                    },
                );
                setInvestigation({ status: 'ready', investigation });
            } catch (e) {
                setInvestigation({ status: 'error', message: errorMessage(e) });
            }
        },
        [projectUuid, target, scope, patch, lightdashApi],
    );

    // The view changed and an auto re-run is on its way (queries settling,
    // or the lookup about to fire). Present analysing right away so the
    // viewer sees feedback the moment the view changes, not seconds later
    // when detect actually starts. Guarded to views that can resolve: a view
    // with no queries never looks up, and a failed lookup cancels the run.
    const autoRunPending =
        enabled &&
        autoAnalyse &&
        stale &&
        (inFlight || sources.length > 0) &&
        current.failedLookupSignature !== signature;

    // Nothing shown yet and the stored-analysis lookup for this view has not
    // answered (queries settling, or the lookup in flight): hit vs miss is
    // undecided, so the page must not offer a first run as if none existed.
    const lookupPending =
        enabled &&
        state.status === 'idle' &&
        (inFlight || sources.length > 0) &&
        current.settledLookupSignature !== signature;

    // The view differs from the analysed one, but whether its rows do is
    // undecided until its queries settle and its lookup answers: a refresh
    // re-runs the same queries and lands on the same stored analysis.
    const staleUndecided =
        enabled &&
        (inFlight ||
            (sources.length > 0 &&
                current.settledLookupSignature !== signature));

    return {
        sources,
        inFlight,
        lookupPending,
        state: autoRunPending
            ? { status: 'analysing' as const }
            : state.status === 'ready'
              ? {
                    ...state,
                    stale: stale && !staleUndecided,
                    viewDiffers: stale,
                }
              : state,
        investigations: current.investigations,
        instructionInvestigations: current.instructionInvestigations,
        // Re-running a view that already shows a current analysis is a
        // deliberate regenerate; anything else may still reuse a stored one.
        analyse: () => analyse(sources, state.status === 'ready' && !stale),
        investigate,
        investigateInstruction,
    };
};
