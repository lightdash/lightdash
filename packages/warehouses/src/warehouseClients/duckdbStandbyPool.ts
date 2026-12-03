import { type DuckDBInstance } from '@duckdb/node-api';

type StandbyBucket = {
    idle: DuckDBInstance[];
    pending: Set<Promise<void>>;
};

export class DuckdbStandbyPool {
    private readonly buckets = new Map<string, StandbyBucket>();

    async checkout(
        key: string,
        create: () => Promise<DuckDBInstance>,
    ): Promise<{ instance: DuckDBInstance; standbyHit: boolean }> {
        const bucket = this.buckets.get(key);
        const idle = bucket?.idle.pop();
        this.replenish(key, create);
        return {
            instance: idle ?? (await create()),
            standbyHit: idle !== undefined,
        };
    }

    private replenish(
        key: string,
        create: () => Promise<DuckDBInstance>,
    ): void {
        const total = Array.from(this.buckets.values()).reduce(
            (count, bucket) => count + bucket.idle.length + bucket.pending.size,
            0,
        );
        const bucket = this.buckets.get(key) ?? {
            idle: [],
            pending: new Set<Promise<void>>(),
        };
        const count = Math.min(
            2 - bucket.idle.length - bucket.pending.size,
            4 - total,
        );
        if (count <= 0) return;

        this.buckets.set(key, bucket);
        for (let i = 0; i < count; i += 1) {
            const pending = Promise.resolve().then(async () => {
                try {
                    const instance = await create();
                    if (this.buckets.get(key) === bucket) {
                        bucket.idle.push(instance);
                    } else {
                        instance.closeSync();
                    }
                } catch {
                    // A failed warmup leaves the next checkout free to retry.
                } finally {
                    bucket.pending.delete(pending);
                    if (
                        this.buckets.get(key) === bucket &&
                        bucket.idle.length === 0 &&
                        bucket.pending.size === 0
                    ) {
                        this.buckets.delete(key);
                    }
                }
            });
            bucket.pending.add(pending);
        }
    }

    async close(): Promise<void> {
        const buckets = Array.from(this.buckets.values());
        this.buckets.clear();
        const pending = buckets.flatMap((bucket) => [...bucket.pending]);
        for (const bucket of buckets) {
            for (const instance of bucket.idle) {
                instance.closeSync();
            }
        }
        await Promise.all(pending);
    }
}
