import Logger from '../../logging/logger';
import { type DeprecatedRouteUsageModel } from './DeprecatedRouteUsageModel';
import {
    flushDeprecatedRouteUsage,
    restoreDeprecatedRouteUsage,
} from './deprecatedRouteUsageRecorder';

const FLUSH_INTERVAL_MS = 60 * 1000;
const FLUSH_JITTER_MS = 10 * 1000;
const SHUTDOWN_FLUSH_TIMEOUT_MS = 5 * 1000;

type DeprecatedRouteUsageFlusherArguments = {
    deprecatedRouteUsageModel: Pick<DeprecatedRouteUsageModel, 'addUsage'>;
};

/** Writes the recorded deprecated route calls to the database once a minute. */
export class DeprecatedRouteUsageFlusher {
    private readonly deprecatedRouteUsageModel: Pick<
        DeprecatedRouteUsageModel,
        'addUsage'
    >;

    private interval: NodeJS.Timeout | undefined;

    private inFlight: Promise<void> | undefined;

    constructor({
        deprecatedRouteUsageModel,
    }: DeprecatedRouteUsageFlusherArguments) {
        this.deprecatedRouteUsageModel = deprecatedRouteUsageModel;
    }

    start(): void {
        if (this.interval) return;
        // Jitter keeps the pods of one deployment from flushing together.
        const jitter = Math.floor(Math.random() * FLUSH_JITTER_MS);
        this.interval = setInterval(() => {
            void this.flush();
        }, FLUSH_INTERVAL_MS + jitter);
        this.interval.unref();
    }

    /** Never rejects: usage recording must not break the app. */
    async flush(): Promise<void> {
        if (this.inFlight) return this.inFlight;
        this.inFlight = this.write().finally(() => {
            this.inFlight = undefined;
        });
        return this.inFlight;
    }

    async stop(): Promise<void> {
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = undefined;
        }
        let timeout: NodeJS.Timeout | undefined;
        await Promise.race([
            this.flush().then(() => this.flush()),
            new Promise<void>((resolve) => {
                timeout = setTimeout(resolve, SHUTDOWN_FLUSH_TIMEOUT_MS);
            }),
        ]);
        clearTimeout(timeout);
    }

    private async write(): Promise<void> {
        const { increments, droppedCalls } = flushDeprecatedRouteUsage();
        if (droppedCalls > 0) {
            Logger.warn(
                `Deprecated route usage buffer was full: ${droppedCalls} calls were not counted`,
            );
        }
        if (increments.length === 0) return;
        try {
            await this.deprecatedRouteUsageModel.addUsage(increments);
        } catch (error) {
            restoreDeprecatedRouteUsage(increments);
            Logger.warn(
                'Failed to store deprecated route usage; retrying on the next flush',
                error,
            );
        }
    }
}
