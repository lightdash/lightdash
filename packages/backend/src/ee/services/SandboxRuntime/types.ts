/**
 * Provider-neutral sandbox runtime interfaces. Application code (AppGenerateService,
 * AiWritebackService) depends on these instead of the concrete `e2b` SDK, so the
 * same feature code runs on any backend (E2B, local Docker, …).
 * See docs/sandbox-runtime.md.
 */

/** A minimal logger surface (structurally compatible with winston's Logger). */
export interface SandboxLogger {
    info(message: string): void;
    warn(message: string): void;
    debug(message: string): void;
    error(message: string): void;
}

export interface CommandResult {
    stdout: string;
    stderr: string;
    exitCode: number;
}

export interface RunOptions {
    cwd?: string;
    envs?: Record<string, string>;
    timeoutMs?: number;
    onStdout?: (chunk: string) => void;
    onStderr?: (chunk: string) => void;
    /** Combined stdout/stderr byte ceiling; supported by Docker, E2B, Cloud Run and Azure. */
    maxOutputBytes?: number;
}

export interface FileReadOptions {
    /** Abort the transfer before collecting more bytes; Docker, E2B, Cloud Run and Azure. */
    maxBytes: number;
}

/** Data plane: run a command inside the sandbox. */
export interface SandboxCommands {
    /**
     * Run a shell command. Resolves with the command result on a zero exit and
     * throws {@link SandboxCommandError} on any non-zero exit (matching E2B's
     * no-opt-out behavior), or {@link SandboxTimeoutError} on timeout.
     */
    run(command: string, options?: RunOptions): Promise<CommandResult>;
}

/** Data plane: read/write files inside the sandbox. */
export interface SandboxFiles {
    /** Read a UTF-8 text file. */
    read(path: string, options?: FileReadOptions): Promise<string>;
    /** Read a binary file as raw bytes. */
    readBytes(path: string, options?: FileReadOptions): Promise<Buffer>;
    /** Write a text or binary file, creating parent directories as needed. */
    write(path: string, contents: string | Uint8Array): Promise<void>;
    /** Optional provider-native multi-file upload. Creates parent directories. */
    writeMany?(
        files: { path: string; contents: string | Uint8Array }[],
    ): Promise<void>;
    /** Remove a file (no error if it does not exist). */
    remove(path: string): Promise<void>;
}

/** Parsed working-tree state, narrowed to what feature code reads. */
export interface GitStatus {
    /** Current branch name, or null when detached / unavailable. */
    currentBranch: string | null;
    /** Whether the working tree has any tracked or untracked changes. */
    hasChanges: boolean;
}

/** Options for an authenticated HTTPS clone. */
export interface GitCloneOptions {
    /** Destination path for the clone. */
    path: string;
    /** Username for HTTPS basic auth (e.g. `x-access-token`, `oauth2`). */
    username: string;
    /** Password / token for HTTPS basic auth. */
    password: string;
    /** Shallow-clone depth; omit for a full clone. */
    depth?: number;
    /** Per-operation timeout; omit for the provider default. */
    timeoutMs?: number;
    /** Branch to check out instead of the remote default. */
    branch?: string;
}

/**
 * What to stage. A discriminated choice rather than two optional flags: stage a
 * specific set of paths, or stage everything — never both, never neither.
 */
export type GitAddTarget = { files: string[] } | { all: true };

/** Author identity stamped on a commit (also used as the committer). */
export interface GitCommitOptions {
    authorName: string;
    authorEmail: string;
}

/** Options for an authenticated HTTPS push. */
export interface GitPushOptions {
    remote: string;
    branch: string;
    /** Username for HTTPS basic auth. */
    username: string;
    /** Password / token for HTTPS basic auth. */
    password: string;
    /** Set upstream tracking (`-u`) when true. */
    setUpstream?: boolean;
}

/**
 * Data plane: git operations inside the sandbox. The subset of git the writeback
 * feature drives — credentials are passed per call and never persisted to the
 * repo, matching E2B's non-storing default.
 */
export interface SandboxGit {
    /** Clone a repo to {@link GitCloneOptions.path}, authenticating over HTTPS. */
    clone(url: string, options: GitCloneOptions): Promise<void>;
    /** Parse the working-tree status of the repo at `path`. */
    status(path: string): Promise<GitStatus>;
    /** Create and check out `branch` in the repo at `path`. */
    createBranch(path: string, branch: string): Promise<void>;
    /** Stage changes in the repo at `path`. */
    add(path: string, target: GitAddTarget): Promise<void>;
    /** Commit the staged changes in the repo at `path`. */
    commit(
        path: string,
        message: string,
        options: GitCommitOptions,
    ): Promise<void>;
    /** Push a branch from the repo at `path`, authenticating over HTTPS. */
    push(path: string, options: GitPushOptions): Promise<void>;
}

/**
 * Execution / data plane handle for a single running sandbox. Satisfied by the
 * provider's native client (E2B) or by `docker exec` (local Docker).
 */
export interface SandboxHandle {
    readonly sandboxId: string;
    readonly commands: SandboxCommands;
    readonly files: SandboxFiles;
    readonly git: SandboxGit;
}

export interface SandboxCapabilities {
    /**
     * true where the backend has a native memory snapshot (E2B, Lambda MicroVMs):
     * `persist` suspends in place and the suspended sandbox IS the snapshot. false
     * where there is none (Docker): `persist` tars the workspace to object storage
     * and the container is destroyed. The only capability the Manager branches on.
     */
    pauseResume: boolean;
}

export interface SandboxSpec {
    /** OCI image / E2B template ref — interpreted by the chosen provider. */
    templateRef: string;
    timeoutMs: number;
    /** Outbound host allowlist. `denyOut: ALL_TRAFFIC` is implicit. */
    egress: { allow: string[] };
    envs?: Record<string, string>;
    /** E2B timeout policy; persistent callers default to pause. */
    onTimeout?: 'kill' | 'pause';
}

/**
 * Declares the slice of the sandbox filesystem worth persisting across a turn.
 * Everything else (re-cloneable repo objects, installed deps) is re-derived on
 * resume, keeping snapshots small and free of injected secrets. `include` paths
 * are absolute; `exclude` entries are `tar --exclude` patterns matched against
 * archive members.
 */
export interface PersistentWorkspace {
    include: string[];
    exclude: string[];
}

/**
 * A pointer to a persisted sandbox. `e2b-paused` is E2B's native in-memory
 * snapshot (the paused sandbox itself); `lambda-microvm-suspended` is the
 * equivalent for AWS Lambda MicroVMs (the suspended microVM, a Firecracker
 * memory+disk snapshot referenced by its opaque id); `azure-sandbox-suspended`
 * is the equivalent for Azure Container Apps Sandboxes (the suspended sandbox, a
 * memory+disk snapshot referenced by its id); `gke-pod-snapshot` is a suspended
 * GKE Agent Sandbox whose pod is restored from its latest GKE Pod snapshot,
 * with a marker that proves the restore happened; `s3-tar` is a portable tarball of
 * the declared workspace in object storage, used by providers without native
 * pause (Docker).
 */
export type SnapshotRef =
    | { kind: 'e2b-paused'; sandboxId: string }
    | { kind: 'lambda-microvm-suspended'; microVmId: string }
    | { kind: 'azure-sandbox-suspended'; sandboxId: string }
    | { kind: 'gke-pod-snapshot'; sandboxId: string; marker: string }
    | { kind: 's3-tar'; key: string };

/** Inputs for {@link SandboxProvider.persist}. */
export interface PersistOptions {
    /** What to capture. Native-pause providers (E2B) ignore this. */
    workspace: PersistentWorkspace;
}

/**
 * Control plane: spawn / re-attach / destroy / pause a sandbox. Irreducibly
 * environment-specific (Docker API, E2B API, k8s, …).
 */
export interface SandboxProvider {
    readonly capabilities: SandboxCapabilities;
    create(spec: SandboxSpec): Promise<SandboxHandle>;
    /** Re-attach to an existing sandbox by id. */
    connect(sandboxId: string): Promise<SandboxHandle>;
    /** Permanently destroy a sandbox. No error if it is already gone. */
    destroy(sandboxId: string): Promise<void>;
    /**
     * Snapshot a sandbox so it can be resumed later. Native-pause providers
     * (E2B) suspend in memory and ignore {@link PersistOptions}; object-store
     * providers (Docker) tar the declared workspace to the given key. Does NOT
     * destroy the sandbox — the caller decides that from {@link SandboxCapabilities}.
     */
    persist(
        handle: SandboxHandle,
        options: PersistOptions,
    ): Promise<SnapshotRef>;
    /** Re-materialize a sandbox from a {@link SnapshotRef}. */
    resume(ref: SnapshotRef, spec: SandboxSpec): Promise<SandboxHandle>;
    /**
     * Dispose a persisted snapshot. No-op for native-pause providers (the
     * snapshot IS the suspended sandbox, reclaimed by {@link destroy}); object-
     * store providers (Docker) delete the backing blob. The Manager calls this on
     * destroy/GC so storage cleanup stays a provider concern.
     */
    deleteSnapshot(ref: SnapshotRef): Promise<void>;
}
