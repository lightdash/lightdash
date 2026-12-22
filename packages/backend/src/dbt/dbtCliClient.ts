import {
    AnyType,
    assertUnreachable,
    DbtError,
    DbtLog,
    DbtPackages,
    DbtRawModelNode,
    DbtRpcGetManifestResults,
    getErrorMessage,
    isDbtLog,
    isDbtPackages,
    isDbtRpcManifestResults,
    isExternalDbtNode,
    ParseError,
    SupportedDbtVersions,
    validateDbtSelector,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import execa, { ExecaError } from 'execa';
import * as fs from 'fs/promises';
import yaml from 'js-yaml';
import os from 'os';
import path from 'path';
import Logger from '../logging/logger';
import { assertDbtProjectPathsAreContained } from '../projectAdapters/projectFiles';
import { traceSpan } from '../tracing/tracing';
import { DbtClient, DbtManifestFetchOptions } from '../types';
import { awaitDetachedProcess } from '../utils/detachedProcess';
import { DbtAbortError } from './DbtAbortError';
import {
    getDbtPartialParseBaselineLimits,
    getDbtPartialParseBaselineSize,
    saveDbtPartialParse,
    seedDbtPartialParse,
    type DbtPartialParseBaseline,
    type DbtPartialParseSaveOutcome,
} from './dbtPartialParseBaseline';
import {
    getDbtProcessEnvironment,
    getMissingEnvironmentVariableHint,
    type DbtProcessCredentials,
} from './dbtProcessEnvironment';

type DbtCliArgs = {
    dbtProjectDirectory: string;
    dbtProfilesDirectory: string;
    environment: Record<string, string>;
    profileEnvironment: Record<string, string>;
    environmentVariableAllowlist: string[];

    explicitCredentials: boolean;
    profileName?: string;
    target?: string;
    dbtVersion: SupportedDbtVersions;
    selector?: string;
    gitConfigGlobalPath?: string;
    dbtDepsErrorHint?: string;
    partialParseBaseline: DbtPartialParseBaseline | null;
};

enum DbtCommands {
    DBT_1_4 = 'dbt',
    DBT_1_5 = 'dbt1.5',
    DBT_1_6 = 'dbt1.6',
    DBT_1_7 = 'dbt1.7',
    DBT_1_8 = 'dbt1.8',
    DBT_1_9 = 'dbt1.9',
    DBT_1_10 = 'dbt1.10',
    DBT_1_11 = 'dbt1.11',
    DBT_1_12 = 'dbt1.12',
}

export class DbtCliClient implements DbtClient {
    dbtProjectDirectory: string;

    dbtProfilesDirectory: string;

    environment: Record<string, string>;

    profileEnvironment: Record<string, string>;

    environmentVariableAllowlist: string[];

    explicitCredentials: boolean;

    profileName: string | undefined;

    target: string | undefined;

    targetDirectory: string | undefined;

    homeDirectory: string | undefined;

    dbtVersion: SupportedDbtVersions;

    selector?: string;

    gitConfigGlobalPath?: string;

    dbtDepsErrorHint?: string;

    private readonly partialParseBaseline: DbtPartialParseBaseline | null;

    partialParseSeeded: boolean;

    constructor({
        dbtProjectDirectory,
        dbtProfilesDirectory,
        environment,
        profileEnvironment,
        environmentVariableAllowlist,
        explicitCredentials,
        profileName,
        target,
        dbtVersion,
        selector,
        gitConfigGlobalPath,
        dbtDepsErrorHint,
        partialParseBaseline,
    }: DbtCliArgs) {
        // Resolved up front because dbt runs with the project directory as its cwd
        this.dbtProjectDirectory = path.resolve(dbtProjectDirectory);
        this.dbtProfilesDirectory = path.resolve(dbtProfilesDirectory);
        this.environment = environment;
        this.profileEnvironment = profileEnvironment;
        this.environmentVariableAllowlist = environmentVariableAllowlist;
        this.explicitCredentials = explicitCredentials;
        this.profileName = profileName;
        this.target = target;
        this.targetDirectory = undefined;
        this.homeDirectory = undefined;
        this.dbtVersion = dbtVersion;
        this.selector = selector;
        this.gitConfigGlobalPath = gitConfigGlobalPath;
        this.dbtDepsErrorHint = dbtDepsErrorHint;
        this.partialParseBaseline = partialParseBaseline;
        this.partialParseSeeded = false;
    }

    getSelector(): string | undefined {
        return this.selector;
    }

    // Each client gets its own dbt target directory so that concurrent
    // compilations of different projects — which share the same on-disk
    // project dir — cannot overwrite each other's manifest.json. The path is
    // passed to dbt via DBT_TARGET_PATH (see _runDbtCommand); the shared
    // dbt_project.yml is never mutated.
    private async _getTargetDirectory(): Promise<string> {
        if (!this.targetDirectory) {
            this.targetDirectory = await fs.mkdtemp(
                path.join(os.tmpdir(), 'dbt_target_'),
            );
            if (this.partialParseBaseline !== null) {
                this.partialParseSeeded = await seedDbtPartialParse(
                    this.partialParseBaseline.path,
                    this.targetDirectory,
                );
            }
        }
        return this.targetDirectory;
    }

    // Kept outside the target directory, which a project may install packages
    // into (see assertDbtProjectPathsAreContained).
    private async _getHomeDirectory(): Promise<string> {
        this.homeDirectory ??= await fs.mkdtemp(
            path.join(os.tmpdir(), 'dbt_home_'),
        );
        return this.homeDirectory;
    }

    async cleanup(): Promise<void> {
        if (this.homeDirectory) {
            await fs.rm(this.homeDirectory, {
                recursive: true,
                force: true,
            });
            this.homeDirectory = undefined;
        }
        if (this.targetDirectory) {
            await fs.rm(this.targetDirectory, {
                recursive: true,
                force: true,
            });
            this.targetDirectory = undefined;
        }
    }

    private async keepPartialParse(
        command: 'ls' | 'parse',
        logs: DbtLog[],
    ): Promise<void> {
        if (
            this.partialParseBaseline === null ||
            this.targetDirectory === undefined
        ) {
            return;
        }
        const unableReason =
            logs.find((log) => log.info.name === 'UnableToPartialParse')?.info
                .msg ?? null;
        const reused = this.partialParseSeeded && unableReason === null;
        const dbtParseEvents = [
            ...new Set(
                logs
                    .map((log) => log.info.name)
                    .filter((name) =>
                        /PartialPars|ParsedFileLoadFailed/.test(name),
                    ),
            ),
        ];
        const readOnly = this.partialParseBaseline.access === 'read-only';
        const saved: DbtPartialParseSaveOutcome = readOnly
            ? {
                  status: 'skipped',
                  baselineBytes: null,
                  cacheBytes: getDbtPartialParseBaselineSize(
                      path.dirname(this.partialParseBaseline.path),
                  ),
                  prunedFiles: 0,
                  prunedBytes: 0,
                  prunedOwnBaseline: false,
                  capBytes: getDbtPartialParseBaselineLimits().maxBytes,
              }
            : await saveDbtPartialParse(
                  this.partialParseBaseline.path,
                  this.targetDirectory,
              );
        Logger.info(
            `dbt.partialParse command=${command} seeded=${this.partialParseSeeded} reused=${reused}${readOnly ? ' baselineAccess=read-only' : ''}${
                unableReason ? ` reason="${unableReason}"` : ''
            } status=${saved.status} baselineBytes=${saved.baselineBytes} cacheBytes=${saved.cacheBytes} capBytes=${saved.capBytes} prunedFiles=${saved.prunedFiles} prunedBytes=${saved.prunedBytes} prunedOwnBaseline=${saved.prunedOwnBaseline} dbtParseEvents=${dbtParseEvents.join(',') || 'none'}`,
            {
                event: 'dbt.partialParse',
                command,
                seeded: this.partialParseSeeded,
                reused,
                unableReason,
                ...saved,
                dbtParseEvents,
                baselineAccess: this.partialParseBaseline.access,
            },
        );
    }

    static parseDbtJsonLogs(logs: string | undefined): DbtLog[] {
        const lines = logs?.split('\n');
        return (lines || []).reduce<DbtLog[]>((acc, line) => {
            try {
                const log = JSON.parse(line);
                if (isDbtLog(log)) {
                    return [...acc, log];
                }
                return acc;
            } catch (e) {
                Logger.warn('Error parsing dbt json log', e);
            }
            return acc;
        }, []);
    }

    getDbtExec(): string {
        switch (this.dbtVersion) {
            case SupportedDbtVersions.V1_4:
                return DbtCommands.DBT_1_4;
            case SupportedDbtVersions.V1_5:
                return DbtCommands.DBT_1_5;
            case SupportedDbtVersions.V1_6:
                return DbtCommands.DBT_1_6;
            case SupportedDbtVersions.V1_7:
                return DbtCommands.DBT_1_7;
            case SupportedDbtVersions.V1_8:
                return DbtCommands.DBT_1_8;
            case SupportedDbtVersions.V1_9:
                return DbtCommands.DBT_1_9;
            case SupportedDbtVersions.V1_10:
                return DbtCommands.DBT_1_10;
            case SupportedDbtVersions.V1_11:
                return DbtCommands.DBT_1_11;
            case SupportedDbtVersions.V1_12:
                return DbtCommands.DBT_1_12;
            default:
                return assertUnreachable(
                    this.dbtVersion,
                    'Missing dbt version command mapping',
                );
        }
    }

    private async _runDbtCommand(
        command: string[],
        credentials: DbtProcessCredentials,
        signal?: AbortSignal,
    ): Promise<{
        logs: DbtLog[];
        stdout: string;
        emptySelectionInvocationId: string | null;
    }> {
        if (signal?.aborted) throw new DbtAbortError(signal.reason);
        const dbtExec = this.getDbtExec();
        const targetPath = await this._getTargetDirectory();
        const homePath = await this._getHomeDirectory();
        const temporaryPath = path.join(targetPath, 'tmp');
        await fs.mkdir(temporaryPath, { recursive: true, mode: 0o700 });
        await assertDbtProjectPathsAreContained({
            projectDirectory: this.dbtProjectDirectory,
            targetDirectory: targetPath,
        });
        const dbtArgs = [
            '--no-use-colors',
            '--log-format',
            'json',
            ...command,
            '--profiles-dir',
            this.dbtProfilesDirectory,
            '--project-dir',
            this.dbtProjectDirectory,
        ];

        if (this.target) {
            dbtArgs.push('--target', this.target);
        }
        if (this.profileName) {
            dbtArgs.push('--profile', this.profileName);
        }

        try {
            Logger.debug(
                `Running dbt command with version "${
                    this.dbtVersion
                }": ${dbtExec} ${dbtArgs.join(' ')}`,
            );
            if (signal?.aborted) throw new DbtAbortError(signal.reason);
            const subprocess = execa(dbtExec, dbtArgs, {
                ...(signal && process.platform === 'linux'
                    ? { detached: true }
                    : {}),
                // dbt 1.5 creates dbt_packages relative to the cwd, not the project dir
                cwd: this.dbtProjectDirectory,
                all: true,
                stdio: ['pipe', 'pipe', process.stderr],
                extendEnv: false,
                env: {
                    ...getDbtProcessEnvironment({
                        processEnvironment: process.env,
                        explicitCredentials: this.explicitCredentials,
                        environmentVariableAllowlist:
                            this.environmentVariableAllowlist,
                        projectEnvironment: this.environment,
                        profileEnvironment: this.profileEnvironment,
                        credentials,
                        targetPath,
                        homePath,
                        partialParse: this.partialParseBaseline !== null,
                        gitConfigGlobalPath: this.gitConfigGlobalPath,
                    }),
                    TMPDIR: temporaryPath,
                },
            });
            const dbtProcess = signal
                ? await awaitDetachedProcess(subprocess, signal)
                : await subprocess;
            if (signal?.aborted) throw new DbtAbortError(signal.reason);
            return {
                logs: DbtCliClient.parseDbtJsonLogs(dbtProcess.all),
                stdout: dbtProcess.stdout,
                emptySelectionInvocationId: null,
            };
        } catch (e) {
            if (signal?.aborted) throw new DbtAbortError(signal.reason);
            // TODO parse ExecaError
            const execaError = e as Partial<ExecaError>;
            if (
                execaError &&
                'all' in execaError &&
                typeof execaError.all === 'string'
            ) {
                const logs = DbtCliClient.parseDbtJsonLogs(execaError.all);
                const selectionIndex = command.indexOf('--select');
                const selector =
                    selectionIndex < 0
                        ? undefined
                        : command[selectionIndex + 1];
                const errors = logs.filter((log) => log.info.level === 'error');
                const errorLog = errors.length === 1 ? errors[0] : undefined;
                const emptySelectionMessages = [
                    `Encountered an error:\nCompilation Error\n  The selection criterion '${selector}' does not match any nodes`,
                    `Encountered an error:\nCompilation Error\n  The selection criterion '${selector}' does not match any enabled nodes`,
                    `[ERROR]: Encountered an error:\nCompilation Error\n  [WARNING]: The selection criterion '${selector}' does not match any enabled nodes`,
                ];
                if (
                    command[0] === 'ls' &&
                    selector &&
                    !/\s/.test(selector) &&
                    execaError.exitCode === 2 &&
                    !execaError.killed &&
                    !execaError.timedOut &&
                    !execaError.isCanceled &&
                    !execaError.signal &&
                    typeof execaError.stdout === 'string' &&
                    DbtCliClient.parseModelIdsFromStdout(execaError.stdout)
                        .length === 0 &&
                    errorLog?.info.name === 'MainEncounteredError' &&
                    errorLog.info.code === 'Z002' &&
                    typeof errorLog.info.invocation_id === 'string' &&
                    errorLog.info.invocation_id.length > 0 &&
                    emptySelectionMessages.includes(errorLog.info.msg)
                ) {
                    return {
                        logs,
                        stdout: execaError.stdout,
                        emptySelectionInvocationId: errorLog.info.invocation_id,
                    };
                }
                Logger.error(
                    `Error running dbt command with version ${this.dbtVersion}: ${getErrorMessage(e)}`,
                );
                const missingVariablesHint = getMissingEnvironmentVariableHint(
                    execaError.all,
                );
                throw new DbtError(
                    `Failed to run "${dbtExec} ${command.join(
                        ' ',
                    )}" with dbt version "${this.dbtVersion}"${
                        missingVariablesHint ? `. ${missingVariablesHint}` : ''
                    }`,
                    logs,
                );
            }
            Logger.error(
                `Error running dbt command with version ${this.dbtVersion}: ${getErrorMessage(e)}`,
            );
            throw e;
        }
    }

    async installDeps(signal?: AbortSignal): Promise<void> {
        return traceSpan(
            {
                op: 'dbt',
                name: 'installDeps',
            },
            async () => {
                const startTime = Date.now();
                try {
                    await this._runDbtCommand(['deps'], 'none', signal);
                } catch (error) {
                    if (error instanceof DbtError && this.dbtDepsErrorHint) {
                        throw new DbtError(
                            `${error.message}. ${this.dbtDepsErrorHint}`,
                            error.logs,
                        );
                    }
                    throw error;
                }
                Logger.info(
                    `dbt deps completed in ${Date.now() - startTime}ms`,
                );
            },
        );
    }

    static validateSelector(selector: string): boolean {
        return validateDbtSelector(selector);
    }

    /**
     * Parse model unique IDs from `dbt ls --output json --output-keys unique_id` stdout.
     *
     * With --output json --output-keys unique_id, we get canonical unique_ids
     * (e.g. model.project.my_model) across all dbt versions. The format differs:
     *
     * - dbt 1.4: bare JSON on stdout: {"unique_id": "model.project.my_model"}
     * - dbt 1.5-1.8: JSON log envelope with info.code "Z049", data.msg is a
     *   JSON string: '{"unique_id": "model.project.my_model"}'
     * - dbt 1.9-1.10: same as above but info.code is "Z052"
     */
    static parseModelIdsFromStdout(stdout: string): string[] {
        const modelIds: string[] = [];

        stdout
            .split('\n')
            .filter((line) => line.trim().length > 0)
            .forEach((line) => {
                let parsed;
                try {
                    parsed = JSON.parse(line.trim());
                } catch {
                    return;
                }

                // dbt 1.5+: ls output is nested JSON inside the log envelope
                const code = parsed?.info?.code;
                if (code === 'Z049' || code === 'Z052') {
                    try {
                        const inner = JSON.parse(parsed.data.msg);
                        if (
                            typeof inner.unique_id === 'string' &&
                            inner.unique_id.startsWith('model.')
                        ) {
                            modelIds.push(inner.unique_id);
                        }
                    } catch {
                        // skip malformed inner JSON
                    }
                } else if (
                    // dbt 1.4: bare JSON with unique_id directly
                    typeof parsed.unique_id === 'string' &&
                    parsed.unique_id.startsWith('model.')
                ) {
                    modelIds.push(parsed.unique_id);
                }
            });

        return modelIds;
    }

    async getDbtManifest(
        options?: DbtManifestFetchOptions,
    ): Promise<DbtRpcGetManifestResults> {
        return traceSpan(
            {
                op: 'dbt',
                name: 'getDbtManifest',
            },
            async () => {
                const dbtCommand: string[] = [
                    'ls',
                    '--output',
                    'json',
                    '--output-keys',
                    'unique_id',
                ];
                const selector = this.selector?.trim();

                if (selector) {
                    if (!DbtCliClient.validateSelector(selector)) {
                        throw new ParseError('Invalid dbt selector format');
                    }
                    dbtCommand.push('--select', selector);
                }
                const startTime = Date.now();
                const { logs, stdout, emptySelectionInvocationId } =
                    await this._runDbtCommand(
                        dbtCommand,
                        'warehouse',
                        options?.signal,
                    );
                const elapsed = Date.now() - startTime;
                const selectedModelIds =
                    DbtCliClient.parseModelIdsFromStdout(stdout);
                Logger.info(
                    `dbt ls completed in ${elapsed}ms, found ${selectedModelIds.length} model(s)`,
                    {
                        event: 'dbt.ls',
                        durationMs: elapsed,
                        modelCount: selectedModelIds.length,
                    },
                );
                const rawManifest = {
                    manifest: await this.loadDbtTargetArtifact('manifest.json'),
                };
                if (options?.signal?.aborted)
                    throw new DbtAbortError(options.signal.reason);
                if (
                    emptySelectionInvocationId !== null &&
                    rawManifest.manifest?.metadata?.invocation_id !==
                        emptySelectionInvocationId
                ) {
                    throw new DbtError(
                        'Cannot read response from dbt, manifest.json is not from the current invocation',
                        logs,
                    );
                }
                if (isDbtRpcManifestResults(rawManifest)) {
                    await this.keepPartialParse('ls', logs);
                    return {
                        ...rawManifest,
                        ...(selector
                            ? {
                                  selectedModelIds: selectedModelIds.filter(
                                      (id) => {
                                          const node =
                                              rawManifest.manifest.nodes[id];
                                          return (
                                              !node ||
                                              !['model', 'seed'].includes(
                                                  node.resource_type,
                                              ) ||
                                              !isExternalDbtNode(
                                                  node as DbtRawModelNode,
                                              )
                                          );
                                      },
                                  ),
                              }
                            : {}),
                    };
                }
                throw new DbtError(
                    'Cannot read response from dbt, manifest.json not valid',
                    logs,
                );
            },
        );
    }

    async getDbtPackages(): Promise<DbtPackages | undefined> {
        const packagesPath = path.join(
            this.dbtProjectDirectory,
            'packages.yml',
        );
        let packages;
        try {
            packages = await DbtCliClient.loadDbtFile(packagesPath, 'YML');
            if (isDbtPackages(packages)) {
                return packages;
            }
            return undefined;
        } catch {
            // ignore error if file not available
            return undefined;
        }
    }

    private async loadDbtTargetArtifact(filename: string): Promise<AnyType> {
        const targetDir = await this._getTargetDirectory();

        const fullPath = path.join(targetDir, filename);
        return DbtCliClient.loadDbtFile(fullPath);
    }

    static async loadDbtFile(
        fullPath: string,
        fileType: 'JSON' | 'YML' = 'JSON',
    ): Promise<AnyType> {
        try {
            Logger.debug(`Load dbt artifact: ${fullPath}`);
            const file = await fs.readFile(fullPath, 'utf-8');
            if (fileType === 'JSON') {
                return JSON.parse(file);
            }
            return yaml.load(file);
        } catch (e) {
            throw new DbtError(
                `Cannot read response from dbt, could not read dbt artifact: ${fullPath}`,
            );
        }
    }

    private async ensureDbtProjectDir(): Promise<void> {
        try {
            await fs.access(this.dbtProjectDirectory);
        } catch (e) {
            throw new DbtError(
                `dbt project directory not found: /${path.basename(
                    this.dbtProjectDirectory,
                )}`,
            );
        }
    }

    async test(
        prepareDependencies: () => Promise<void> = () => this.installDeps(),
        signal?: AbortSignal,
    ): Promise<void> {
        return traceSpan(
            {
                op: 'dbt',
                name: 'test',
            },
            async () => {
                await this.ensureDbtProjectDir();
                await prepareDependencies();
                const { logs } = await this._runDbtCommand(
                    ['parse'],
                    'warehouse',
                    signal,
                );
                await this.keepPartialParse('parse', logs);
            },
        );
    }
}
