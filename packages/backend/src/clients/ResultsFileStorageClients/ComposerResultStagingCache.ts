const maxTotalBytes = 64 * 1024 * 1024;
export const maxComposerResultCacheEntryBytes = 2 * 1024 * 1024;
const maxEntries = 4096;
const ttlMs = 5 * 60 * 1000;
const cache = new Map<string, { bytes: Buffer; expiresAt: number }>();
const storageIds = new WeakMap<CacheStorage, number>();
let nextStorageId = 0;
let totalBytes = 0;
let hits = 0;
let misses = 0;

function evict(key: string) {
    const entry = cache.get(key);
    if (entry) {
        totalBytes -= entry.bytes.length;
        cache.delete(key);
    }
}

export function getCachedComposerResultBytes(key: string): Buffer | undefined {
    const entry = cache.get(key);
    if (entry && entry.expiresAt > Date.now()) {
        cache.delete(key);
        cache.set(key, entry);
        hits += 1;
        return entry.bytes;
    }
    evict(key);
    misses += 1;
    return undefined;
}

export function cacheComposerResultBytes(key: string, bytes: Buffer) {
    if (bytes.length > maxComposerResultCacheEntryBytes) return;
    evict(key);
    cache.set(key, { bytes, expiresAt: Date.now() + ttlMs });
    totalBytes += bytes.length;
    while (totalBytes > maxTotalBytes || cache.size > maxEntries) {
        const oldest = cache.keys().next();
        if (oldest.done) break;
        evict(oldest.value);
    }
}

export function clearComposerResultStagingCache(): void {
    cache.clear();
    totalBytes = 0;
    hits = 0;
    misses = 0;
}

export function getComposerResultStagingCacheStats() {
    const now = Date.now();
    for (const [key, entry] of cache) {
        if (entry.expiresAt <= now) evict(key);
    }
    return { entries: cache.size, totalBytes, hits, misses };
}

type CacheStorage = { configuration: { bucket: string } | null | undefined };

export function normalizeResultObjectKey(fileName: string): string {
    return fileName.replace(/\.jsonl$/, '');
}

export function getComposerResultCacheKey(
    storage: CacheStorage,
    normalizedFileName: string,
) {
    const bucket = storage.configuration?.bucket;
    if (!bucket) return null;

    let storageId = storageIds.get(storage);
    if (storageId === undefined) {
        storageId = nextStorageId;
        nextStorageId += 1;
        storageIds.set(storage, storageId);
    }
    return `${storageId}/${bucket}:${normalizedFileName}`;
}

export function seedComposerResultStagingCache(
    storage: CacheStorage,
    fileName: string,
    bytes: Buffer,
) {
    const key = getComposerResultCacheKey(
        storage,
        normalizeResultObjectKey(fileName),
    );
    if (key) cacheComposerResultBytes(key, bytes);
}
