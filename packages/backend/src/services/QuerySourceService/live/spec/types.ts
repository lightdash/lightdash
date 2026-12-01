import { type ApiConnectorType } from '@lightdash/common';

/** Where a tester gets real data; `unknown` when no way is known. */
export type LiveAuthTestWith =
    | 'test_account'
    | 'real_account'
    | 'paid_account'
    | 'unknown';

/** What a tester must provide beyond a password; `invite` is someone with access adding them. */
export type LiveAuthNeed =
    | 'gmail'
    | 'phone'
    | 'invite'
    | 'card'
    | 'real_person'
    | 'vendor_approval'
    | 'sales_contract';

type LiveUseCaseBase = {
    /** Stable: test results are kept against it. */
    id: string;
    /** Whether the integration can answer it today. */
    possible: boolean;
};

/** A question people expect to ask, for agents to test the integration with. */
export type LiveUseCaseQuestion = LiveUseCaseBase & { question: string };

/** A tile of a dashboard people expect to build. */
export type LiveUseCaseChart = LiveUseCaseBase & {
    title: string;
    detail: string;
};

export type LiveUseCaseDashboard = {
    id: string;
    name: string;
    /** Who opens it, and what for. */
    purpose: string;
    charts: LiveUseCaseChart[];
};

export type LiveUseCases = {
    questions: LiveUseCaseQuestion[];
    dashboards: LiveUseCaseDashboard[];
};

/** Several tools, or a tool joined to the company's warehouse. */
type LiveUseCaseTools = { tools: (ApiConnectorType | 'warehouse')[] };

export type LiveCrossToolUseCases = {
    questions: (LiveUseCaseQuestion & LiveUseCaseTools)[];
    dashboards: (LiveUseCaseDashboard & LiveUseCaseTools)[];
};

/** A budget of calls that refills when its window ends. */
export type LiveRateLimitBucket = {
    /** Stable: usage is kept against it. */
    id: string;
    /** Shown in refusals and on usage pages, e.g. "per hour". */
    label: string;
    windowMs: number;
    capacity: number;
    /** The path prefixes whose calls this bucket counts; every call when absent. */
    paths?: readonly string[];
};

/**
 * The rate-limit part of an integration's `limits`. The rate-limit gate charges every
 * bucket that counts the call's path, spaces calls by `callsPerSecond`, and caps calls in
 * flight at `concurrentCalls`.
 */
export type LiveRateLimits = {
    /** Calls one connection may have in flight at once. */
    concurrentCalls: number;
    /** Even spacing between calls; null when the vendor has no per-second limit. */
    callsPerSecond: number | null;
    buckets: readonly LiveRateLimitBucket[];
    /** Only for something a reader must know that the numbers can't say. */
    note?: string;
    /** Shown to admins with the limits they can lower; unlike `note`, written for customers. */
    cardNote?: string;
};

/** How Integrations 2.0 answers a tool; see `LiveIntegration.kind`. */
export type LiveIntegrationKind = 'reports' | 'records' | 'sql';

/**
 * What an integration's code can't know about the tool it calls, written
 * into its definition. Prose sections carry a `description`; rate limits
 * are numbers, with a `note` only when the numbers can't say it.
 */
export type LiveIntegrationSpec<C extends ApiConnectorType = ApiConnectorType> =
    {
        /**
         * How hard access is, for testers and for customers connecting.
         * Token and OAuth are separate ways in.
         */
        auth: {
            /** What the vendor must review or approve, if anything. */
            description: string;
            testWith: LiveAuthTestWith;
            needs: [LiveAuthNeed, ...LiveAuthNeed[]];
            /**
             * The ways in the vendor offers, whatever the integration's
             * `checkAuth` accepts today: a token or key a customer creates and
             * pastes, and OAuth sign-in with or without a vendor review.
             */
            token: boolean;
            oauth: 'none' | 'no_review' | 'needs_review';
        };
        /** What people expect to ask it and build with it, and whether each is possible today. */
        useCases: LiveUseCases;
    };
