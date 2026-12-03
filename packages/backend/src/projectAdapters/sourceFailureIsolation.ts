import {
    assertValidDbtManifestIdentifiers,
    DbtError,
    DbtManifestTextError,
    getDbtManifestVersion,
    getErrorMessage,
    getExternalModelNodesFromManifest,
    isDbtRpcManifestResults,
    isSupportedDbtAdapter,
    type DbtManifest,
} from '@lightdash/common';
import { DbtSourceError } from '../dbt/DbtSourceError';
import Logger from '../logging/logger';
import { type ProjectModel } from '../models/ProjectModel/ProjectModel';
import {
    CompileInterruptedError,
    throwIfCompileAborted,
} from '../scheduler/compileShutdown';
import { stripTokensFromUrls } from './gitRepository';

export type SourceFailurePhase = 'prepare' | 'manifest' | 'dependency';

export const isFatalSourceFailure = (error: unknown): boolean => {
    if (error instanceof DbtSourceError)
        return isFatalSourceFailure(error.cause);
    if (error instanceof DbtManifestTextError) return false;
    if (
        error instanceof DbtError &&
        /found a cycle|cyclic dependency|ambiguous|ambiguity/i.test(
            [
                error.message,
                ...(error.logs ?? []).map((log) => log.info.msg),
            ].join(' '),
        )
    )
        return true;
    return (
        error instanceof CompileInterruptedError ||
        (error instanceof Error &&
            ['AbortError', 'TimeoutError'].includes(error.name))
    );
};

const MAX_FAILURE_REASON_LENGTH = 500;

const getUnderlyingError = (error: unknown): unknown =>
    error instanceof DbtSourceError && error.cause !== undefined
        ? getUnderlyingError(error.cause)
        : error;

const sanitizeFailureReason = (reason: string): string =>
    stripTokensFromUrls(
        reason.replace(/-----BEGIN[\s\S]*?(?:-----END[^-]*-----|$)/g, '*****'),
    )
        .replace(/\b(?:github_pat_|gh[pousr]_)[A-Za-z0-9_]+/g, '*****')
        .replace(/\b(?:glpat|gldt|glptt|gloas)-[A-Za-z0-9_.-]+/g, '*****')
        .replace(/\bdbt[cu]_[A-Za-z0-9_-]+/g, '*****')
        .replace(
            /\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)(["']?\s*[=:]\s*["']?)[^\s"',;]+/gi,
            '$1$2*****',
        )
        .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer *****')
        .replace(/(?:\/[^\s'"]*)?\/native_git_[A-Za-z0-9]+\//g, '');

const getFailureReason = (error: unknown): string => {
    const underlying = getUnderlyingError(error);
    const message = getErrorMessage(underlying);
    const errorLogMessages =
        underlying instanceof DbtError
            ? [
                  ...new Set(
                      (underlying.logs ?? [])
                          .filter((log) => log.info.level === 'error')
                          .map((log) => log.info.msg)
                          .filter(
                              (logMessage) => !message.includes(logMessage),
                          ),
                  ),
              ]
            : [];
    const reason = sanitizeFailureReason(
        [message, errorLogMessages.join(' ')].filter(Boolean).join(': '),
    ).trim();
    return reason.length > MAX_FAILURE_REASON_LENGTH
        ? `${reason.slice(0, MAX_FAILURE_REASON_LENGTH - 1)}…`
        : reason;
};

export const validateDbtSourceManifest = (
    manifest: DbtManifest,
    sourceName?: string,
): void => {
    if (
        !isDbtRpcManifestResults({ manifest }) ||
        !isSupportedDbtAdapter(manifest.metadata)
    )
        throw new DbtError(
            'The dbt manifest is invalid or uses an unsupported adapter.',
        );
    assertValidDbtManifestIdentifiers(manifest, sourceName);
    getDbtManifestVersion(manifest);
    getExternalModelNodesFromManifest(manifest);
};

export class SourceFailureIsolation {
    readonly failedSourceUuids: string[] = [];

    readonly warnings: string[] = [];

    firstError: unknown = undefined;

    constructor(
        private readonly projectModel: ProjectModel,
        private readonly projectUuid: string,
        private readonly primarySourceUuid: string | null,
        private readonly onWarning: (warning: string) => Promise<void>,
    ) {}

    async skip(
        sourceUuid: string,
        sourceName: string,
        error: unknown,
        phase: SourceFailurePhase,
    ): Promise<boolean> {
        throwIfCompileAborted();
        if (
            sourceUuid === this.primarySourceUuid ||
            isFatalSourceFailure(error)
        )
            return false;
        if (this.failedSourceUuids.includes(sourceUuid)) return true;
        const carriedExploreCount =
            await this.projectModel.countCachedExploresForDbtSource(
                this.projectUuid,
                sourceUuid,
            );
        const reasons: Record<SourceFailurePhase, string> = {
            prepare: 'could not load the repository or install dbt packages',
            manifest: 'could not parse, list models, or validate the manifest',
            dependency: 'a referenced dbt source failed',
        };
        const reason = getFailureReason(error);
        const warning = `Source "${sourceName}" failed: ${reasons[phase]}; ${carriedExploreCount > 0 ? `kept its ${carriedExploreCount} explores from the last successful refresh` : 'no explores from a previous successful refresh are available; nothing was carried'}.${reason === '' ? '' : `\n${reason}`}`;
        await this.onWarning(warning);
        if (this.failedSourceUuids.length === 0) this.firstError = error;
        this.failedSourceUuids.push(sourceUuid);
        this.warnings.push(warning);
        Logger.warn(
            `dbt.compile.sourceSkipped projectUuid=${this.projectUuid} sourceUuid=${sourceUuid} reasonClass=${phase}: ${reason}`,
            {
                event: 'dbt.compile.sourceSkipped',
                projectUuid: this.projectUuid,
                sourceUuid,
                reasonClass: phase,
                carriedExploreCount,
                message: reason,
            },
        );
        return true;
    }

    everySourceFailedError(): DbtSourceError {
        return new DbtSourceError(
            ['Every source failed to compile.', ...this.warnings].join('\n'),
            this.firstError,
        );
    }
}
