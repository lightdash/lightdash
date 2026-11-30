import * as k8s from '@kubernetes/client-node';
import { randomUUID } from 'node:crypto';
import { PassThrough, Readable, Writable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import {
    SandboxCommandError,
    SandboxNotRunningError,
    SandboxOutputLimitError,
    SandboxTimeoutError,
} from './errors';
import { createGitOverCommands, shQuote } from './gitOverCommands';
import type {
    CommandResult,
    FileReadOptions,
    PersistOptions,
    RunOptions,
    SandboxCapabilities,
    SandboxHandle,
    SandboxProvider,
    SandboxSpec,
    SnapshotRef,
} from './types';

export interface GkeAgentSandboxConfig {
    namespace: string;
    warmPool: string;
    container: string;
    /**
     * If true, `persist` snapshots the pod with GKE Pod snapshots and suspends
     * the sandbox, and `resume` restores it. Requires Pod snapshots on the
     * cluster and a PodSnapshotPolicy that selects the sandbox pods and exists
     * before they are created. Default: false.
     */
    snapshots?: boolean;
}
const GROUP = 'extensions.agents.x-k8s.io';
const VERSION = 'v1beta1';
const SANDBOX_GROUP = 'agents.x-k8s.io';
const SNAPSHOT_GROUP = 'podsnapshot.gke.io';
const SNAPSHOT_VERSION = 'v1';
/** Written before a snapshot and read after a restore to prove state survived. */
const SNAPSHOT_MARKER_PATH = '/tmp/.lightdash-snapshot-marker';
const SNAPSHOT_TIMEOUT_MS = 5 * 60 * 1000;
const RESUME_TIMEOUT_MS = 10 * 60 * 1000;
const POLL_INTERVAL_MS = 500;

type Conditions = {
    type: string;
    status: string;
    reason?: string;
    message?: string;
}[];
const conditionIsTrue = (conditions: Conditions | undefined, type: string) =>
    conditions?.some((c) => c.type === type && c.status === 'True') ?? false;
const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
    });

/** Minimal ustar archive so many files land in one exec. */
const tarOf = (files: { path: string; contents: Buffer }[]): Buffer => {
    const blocks: Buffer[] = [];
    for (const f of files) {
        const name = f.path.replace(/^\/+/, '');
        const h = Buffer.alloc(512);
        h.write(name, 0, 100, 'utf8');
        h.write('0000644\0', 100);
        h.write('0001750\0', 108);
        h.write('0001750\0', 116);
        h.write(`${f.contents.length.toString(8).padStart(11, '0')}\0`, 124);
        h.write(
            `${Math.floor(Date.now() / 1000)
                .toString(8)
                .padStart(11, '0')}\0`,
            136,
        );
        h.write('        ', 148);
        h.write('0', 156);
        h.write('ustar\0', 257);
        h.write('00', 263);
        let sum = 0;
        for (const b of h) sum += b;
        h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
        blocks.push(
            h,
            f.contents,
            Buffer.alloc((512 - (f.contents.length % 512)) % 512),
        );
    }
    blocks.push(Buffer.alloc(1024));
    return Buffer.concat(blocks);
};

class Handle implements SandboxHandle {
    readonly git;
    constructor(
        readonly sandboxId: string,
        private readonly pod: string,
        private readonly exec: k8s.Exec,
        private readonly cfg: GkeAgentSandboxConfig,
    ) {
        this.git = createGitOverCommands(this.commands, this.files);
    }

    private rawExec(
        argv: string[],
        opts: {
            stdin?: Buffer;
            timeoutMs?: number;
            maxBytes?: number;
            onStdout?: (chunk: string) => void;
            onStderr?: (chunk: string) => void;
        },
    ): Promise<{ stdout: Buffer; stderr: Buffer; exitCode: number }> {
        return new Promise((resolve, reject) => {
            const out: Buffer[] = [];
            const err: Buffer[] = [];
            let bytes = 0;
            let done = false;
            let ws: { close(): void } | undefined;
            let timer: NodeJS.Timeout | null = null;
            const finish = (fn: () => void) => {
                if (!done) {
                    done = true;
                    if (timer) clearTimeout(timer);
                    fn();
                }
            };
            const sink = (arr: Buffer[], onChunk?: (chunk: string) => void) => {
                // Holds back a multi-byte character split across two chunks.
                const decoder = new StringDecoder('utf8');
                return new Writable({
                    write: (chunk: Buffer, _e, cb) => {
                        bytes += chunk.length;
                        if (
                            opts.maxBytes !== undefined &&
                            bytes > opts.maxBytes
                        ) {
                            ws?.close();
                            finish(() =>
                                reject(
                                    new SandboxOutputLimitError(opts.maxBytes!),
                                ),
                            );
                        } else {
                            arr.push(chunk);
                            if (onChunk) {
                                const text = decoder.write(chunk);
                                if (text) onChunk(text);
                            }
                        }
                        cb();
                    },
                });
            };
            if (opts.timeoutMs) {
                timer = setTimeout(() => {
                    ws?.close();
                    finish(() =>
                        reject(
                            new SandboxTimeoutError(
                                `Command timed out after ${opts.timeoutMs}ms`,
                            ),
                        ),
                    );
                }, opts.timeoutMs);
            }
            let stdin: Readable | null = null;
            if (opts.stdin) {
                const p = new PassThrough();
                p.end(opts.stdin);
                stdin = p;
            }
            this.exec
                .exec(
                    this.cfg.namespace,
                    this.pod,
                    this.cfg.container,
                    argv,
                    sink(out, opts.onStdout),
                    sink(err, opts.onStderr),
                    stdin,
                    false,
                    (status) => {
                        let exitCode = 0;
                        if (status.status !== 'Success') {
                            const c = status.details?.causes?.find(
                                (x) => x.reason === 'ExitCode',
                            );
                            exitCode = c?.message ? Number(c.message) : 1;
                        }
                        finish(() =>
                            resolve({
                                stdout: Buffer.concat(out),
                                stderr: Buffer.concat(err),
                                exitCode,
                            }),
                        );
                    },
                )
                .then(
                    (w) => {
                        ws = w as unknown as { close(): void };
                    },
                    (e) => finish(() => reject(e)),
                );
        });
    }

    readonly commands = {
        run: async (
            command: string,
            options?: RunOptions,
        ): Promise<CommandResult> => {
            const env = Object.entries(options?.envs ?? {})
                .map(([k, v]) => `${k}=${shQuote(v)}`)
                .join(' ');
            const line = `${options?.cwd ? `cd ${shQuote(options.cwd)} && ` : ''}${env ? `export ${env}; ` : ''}${command}`;
            const r = await this.rawExec(['/bin/sh', '-c', line], {
                timeoutMs: options?.timeoutMs,
                maxBytes: options?.maxOutputBytes,
                onStdout: options?.onStdout,
                onStderr: options?.onStderr,
            });
            const res = {
                stdout: r.stdout.toString('utf8'),
                stderr: r.stderr.toString('utf8'),
                exitCode: r.exitCode,
            };
            if (res.exitCode !== 0)
                throw new SandboxCommandError(
                    res.exitCode,
                    res.stderr,
                    res.stdout,
                );
            return res;
        },
    };

    readonly files = {
        read: async (path: string, options?: FileReadOptions) =>
            (await this.files.readBytes(path, options)).toString('utf8'),
        readBytes: async (
            path: string,
            options?: FileReadOptions,
        ): Promise<Buffer> => {
            const r = await this.rawExec(['cat', path], {
                maxBytes: options?.maxBytes,
                timeoutMs: 120_000,
            });
            if (r.exitCode !== 0)
                throw new SandboxCommandError(
                    r.exitCode,
                    r.stderr.toString(),
                    '',
                );
            return r.stdout;
        },
        write: async (path: string, contents: string | Uint8Array) =>
            this.files.writeMany([{ path, contents }]),
        writeMany: async (
            files: { path: string; contents: string | Uint8Array }[],
        ) => {
            const tar = tarOf(
                files.map((f) => ({
                    path: f.path,
                    contents:
                        typeof f.contents === 'string'
                            ? Buffer.from(f.contents, 'utf8')
                            : Buffer.from(f.contents),
                })),
            );
            const r = await this.rawExec(['tar', '-x', '-C', '/', '-f', '-'], {
                stdin: tar,
                timeoutMs: 120_000,
            });
            if (r.exitCode !== 0)
                throw new SandboxCommandError(
                    r.exitCode,
                    r.stderr.toString(),
                    '',
                );
        },
        remove: async (path: string) => {
            await this.rawExec(['rm', '-rf', path], { timeoutMs: 60_000 });
        },
    };
}

/**
 * GKE Agent Sandbox provider: claims a pre-warmed gVisor pod from a
 * SandboxWarmPool (`SandboxClaim`), then drives it over the Kubernetes exec
 * API, with multi-file writes sent as one tar stream.
 *
 * Only python query nodes select this provider (`SANDBOX_PROVIDER` or
 * `SANDBOX_PYTHON_PROVIDER`). With `snapshots` enabled it also implements
 * `persist` and `resume` through GKE Pod snapshots, which data apps need,
 * but data apps and AI writeback don't select it yet. Claim readiness uses a
 * watch, not polling: polling every claim overloads the API server under
 * concurrency. See sandboxes/python-runner/gke/sandbox-template.yaml for the
 * cluster side.
 */
export class GkeAgentSandboxProvider implements SandboxProvider {
    readonly capabilities: SandboxCapabilities;
    private readonly kc = new k8s.KubeConfig();
    private readonly custom: k8s.CustomObjectsApi;
    private readonly exec: k8s.Exec;
    constructor(private readonly cfg: GkeAgentSandboxConfig) {
        // With snapshots the suspended sandbox is the snapshot, as on E2B.
        this.capabilities = { pauseResume: cfg.snapshots === true };
        this.kc.loadFromDefault();
        this.custom = this.kc.makeApiClient(k8s.CustomObjectsApi);
        this.exec = new k8s.Exec(this.kc);
    }

    async create(spec: SandboxSpec): Promise<SandboxHandle> {
        const name = `ld-${randomUUID()}`;
        const base = {
            group: GROUP,
            version: VERSION,
            namespace: this.cfg.namespace,
            plural: 'sandboxclaims',
        };
        await this.custom.createNamespacedCustomObject({
            ...base,
            body: {
                apiVersion: `${GROUP}/${VERSION}`,
                kind: 'SandboxClaim',
                metadata: { name },
                spec: {
                    warmPoolRef: { name: this.cfg.warmPool },
                    lifecycle: {
                        shutdownPolicy: 'Delete',
                        shutdownTime: new Date(
                            Date.now() + spec.timeoutMs,
                        ).toISOString(),
                    },
                },
            },
        });
        const isReady = (claim: {
            status?: {
                sandbox?: { name?: string };
                conditions?: { type: string; status: string }[];
            };
        }) =>
            claim.status?.conditions?.some(
                (c) => c.type === 'Ready' && c.status === 'True',
            )
                ? claim.status?.sandbox?.name
                : undefined;
        const pod = await new Promise<string>((resolve, reject) => {
            let settled = false;
            let req: { abort(): void } | undefined;
            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    req?.abort();
                    reject(
                        new SandboxTimeoutError(
                            `SandboxClaim ${name} not ready in 120s`,
                        ),
                    );
                }
            }, 120_000);
            new k8s.Watch(this.kc)
                .watch(
                    `/apis/${GROUP}/${VERSION}/namespaces/${this.cfg.namespace}/sandboxclaims`,
                    { fieldSelector: `metadata.name=${name}` },
                    (_type, obj) => {
                        const p = isReady(obj);
                        if (p && !settled) {
                            settled = true;
                            clearTimeout(timer);
                            req?.abort();
                            resolve(p);
                        }
                    },
                    (err) => {
                        if (!settled) {
                            settled = true;
                            clearTimeout(timer);
                            reject(err ?? new Error('watch closed'));
                        }
                    },
                )
                .then(
                    (r) => {
                        req = r as unknown as { abort(): void };
                        if (settled) req.abort();
                    },
                    (e) => {
                        if (!settled) {
                            settled = true;
                            clearTimeout(timer);
                            reject(e);
                        }
                    },
                );
        });
        return new Handle(name, pod, this.exec, this.cfg);
    }

    /** Re-attaches to a running sandbox by its claim name. */
    async connect(sandboxId: string): Promise<SandboxHandle> {
        const handle = new Handle(
            sandboxId,
            await this.getSandboxName(sandboxId),
            this.exec,
            this.cfg,
        );
        // The claim can outlive its pod, so prove the pod answers.
        await handle.commands.run('true', { timeoutMs: 30_000 });
        return handle;
    }

    async destroy(sandboxId: string): Promise<void> {
        await this.custom
            .deleteNamespacedCustomObject({
                group: GROUP,
                version: VERSION,
                namespace: this.cfg.namespace,
                plural: 'sandboxclaims',
                name: sandboxId,
            })
            .catch(() => {});
    }

    /**
     * Snapshots the pod and suspends the sandbox, which deletes the pod and
     * keeps the Sandbox resource. Take the snapshot while no command runs:
     * a checkpoint kills every process that an exec session started.
     */
    async persist(
        handle: SandboxHandle,
        _options: PersistOptions,
    ): Promise<SnapshotRef> {
        this.assertSnapshotsEnabled();
        const sandboxName = await this.getSandboxName(handle.sandboxId);
        const marker = randomUUID();
        await handle.files.write(SNAPSHOT_MARKER_PATH, marker);

        const trigger = `ld-snap-${randomUUID()}`;
        const triggers = {
            group: SNAPSHOT_GROUP,
            version: SNAPSHOT_VERSION,
            namespace: this.cfg.namespace,
            plural: 'podsnapshotmanualtriggers',
        };
        await this.custom.createNamespacedCustomObject({
            ...triggers,
            body: {
                apiVersion: `${SNAPSHOT_GROUP}/${SNAPSHOT_VERSION}`,
                kind: 'PodSnapshotManualTrigger',
                metadata: { name: trigger },
                spec: { targetPod: sandboxName },
            },
        });
        try {
            const snapshot = await this.pollUntil(
                SNAPSHOT_TIMEOUT_MS,
                `Pod snapshot of ${sandboxName} did not complete. Check that a PodSnapshotPolicy selected the pod before the pod was created`,
                async () => {
                    const { status } =
                        (await this.custom.getNamespacedCustomObject({
                            ...triggers,
                            name: trigger,
                        })) as {
                            status?: {
                                conditions?: Conditions;
                                snapshotCreated?: { name?: string };
                            };
                        };
                    const failed = status?.conditions?.find(
                        (c) => c.reason === 'Failed',
                    );
                    if (failed) {
                        throw new SandboxCommandError(
                            -1,
                            `Pod snapshot of ${sandboxName} failed: ${failed.message ?? ''}`,
                            '',
                        );
                    }
                    return status?.snapshotCreated?.name;
                },
            );
            // A pod is only restored from a snapshot that is Ready, so wait
            // for the upload before the pod is deleted.
            await this.pollUntil(
                SNAPSHOT_TIMEOUT_MS,
                `Pod snapshot ${snapshot} was not uploaded`,
                async () => {
                    const { status } =
                        (await this.custom.getNamespacedCustomObject({
                            group: SNAPSHOT_GROUP,
                            version: SNAPSHOT_VERSION,
                            namespace: this.cfg.namespace,
                            plural: 'podsnapshots',
                            name: snapshot,
                        })) as { status?: { conditions?: Conditions } };
                    return conditionIsTrue(status?.conditions, 'Ready')
                        ? true
                        : undefined;
                },
            );
        } finally {
            await this.custom
                .deleteNamespacedCustomObject({ ...triggers, name: trigger })
                .catch(() => {});
        }
        await this.setOperatingMode(sandboxName, 'Suspended');
        return {
            kind: 'gke-pod-snapshot',
            sandboxId: handle.sandboxId,
            marker,
        };
    }

    /**
     * Resumes a suspended sandbox and proves that its state came back. GKE
     * starts the pod from a fresh state when a restore fails, and still
     * reports the sandbox as ready, so a missing marker means the state is
     * lost.
     */
    async resume(ref: SnapshotRef, _spec: SandboxSpec): Promise<SandboxHandle> {
        if (ref.kind !== 'gke-pod-snapshot') {
            throw new Error(
                `GkeAgentSandboxProvider cannot resume a snapshot of kind '${ref.kind}'`,
            );
        }
        this.assertSnapshotsEnabled();
        const sandboxName = await this.getSandboxName(ref.sandboxId);
        await this.setOperatingMode(sandboxName, 'Running');
        await this.pollUntil(
            RESUME_TIMEOUT_MS,
            `Sandbox ${sandboxName} did not become ready after resume`,
            async () => {
                const sandbox = (await this.custom.getNamespacedCustomObject({
                    group: SANDBOX_GROUP,
                    version: VERSION,
                    namespace: this.cfg.namespace,
                    plural: 'sandboxes',
                    name: sandboxName,
                })) as { status?: { conditions?: Conditions } };
                return conditionIsTrue(sandbox.status?.conditions, 'Ready')
                    ? true
                    : undefined;
            },
        );
        const handle = new Handle(
            ref.sandboxId,
            sandboxName,
            this.exec,
            this.cfg,
        );
        const restored = await handle.files
            .read(SNAPSHOT_MARKER_PATH)
            .catch(() => '');
        if (restored.trim() !== ref.marker) {
            throw new SandboxNotRunningError(
                `Sandbox ${sandboxName} resumed without its snapshot, so its state is lost`,
            );
        }
        return handle;
    }

    // The suspended sandbox owns its snapshots. GKE prunes them through the
    // PodSnapshotPolicy retention settings.
    // eslint-disable-next-line class-methods-use-this
    async deleteSnapshot(_ref: SnapshotRef): Promise<void> {}

    private assertSnapshotsEnabled(): void {
        if (!this.cfg.snapshots) {
            throw new Error(
                'GKE Agent Sandbox snapshots are not enabled for this provider',
            );
        }
    }

    /** The Sandbox (and pod) name behind a claim. */
    private async getSandboxName(claimName: string): Promise<string> {
        const claim = (await this.custom.getNamespacedCustomObject({
            group: GROUP,
            version: VERSION,
            namespace: this.cfg.namespace,
            plural: 'sandboxclaims',
            name: claimName,
        })) as { status?: { sandbox?: { name?: string } } };
        const name = claim.status?.sandbox?.name;
        if (!name) {
            throw new SandboxNotRunningError(
                `SandboxClaim ${claimName} has no sandbox`,
            );
        }
        return name;
    }

    private async setOperatingMode(
        sandboxName: string,
        operatingMode: 'Running' | 'Suspended',
    ): Promise<void> {
        await this.custom.patchNamespacedCustomObject(
            {
                group: SANDBOX_GROUP,
                version: VERSION,
                namespace: this.cfg.namespace,
                plural: 'sandboxes',
                name: sandboxName,
                body: { spec: { operatingMode } },
            },
            k8s.setHeaderOptions('Content-Type', k8s.PatchStrategy.MergePatch),
        );
    }

    /** Polls `check` until it returns a value. Snapshots are rare, so a poll is enough. */
    private async pollUntil<T>(
        timeoutMs: number,
        timeoutMessage: string,
        check: () => Promise<T | undefined>,
    ): Promise<T> {
        const deadline = Date.now() + timeoutMs;
        for (;;) {
            // eslint-disable-next-line no-await-in-loop
            const value = await check();
            if (value !== undefined) return value;
            if (Date.now() > deadline) {
                throw new SandboxTimeoutError(timeoutMessage);
            }
            // eslint-disable-next-line no-await-in-loop
            await sleep(POLL_INTERVAL_MS);
        }
    }
}
