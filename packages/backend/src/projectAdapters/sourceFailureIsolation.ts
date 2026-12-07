import {
    assertValidDbtManifestIdentifiers,
    DbtError,
    DbtManifestTextError,
    getDbtManifestVersion,
    getErrorMessage,
    getExternalModelNodesFromManifest,
    isDbtRpcManifestResults,
    isSupportedDbtAdapter,
    sensitiveCredentialsFieldNames,
    sensitiveDbtCredentialsFieldNames,
    WarehouseTypes,
    type CompileJobSkippedSource,
    type CreateWarehouseCredentials,
    type DbtLog,
    type DbtManifest,
    type DbtProjectConfig,
} from '@lightdash/common';
import { DbtSourceError } from '../dbt/DbtSourceError';
import { envVar } from '../dbt/targets/helpers';
import Logger from '../logging/logger';
import { type ProjectModel } from '../models/ProjectModel/ProjectModel';
import {
    CompileInterruptedError,
    throwIfCompileAborted,
} from '../scheduler/compileShutdown';
import type { DbtTargetResult } from '../services/WarehouseClientFactory/CredentialResolver';
import { GithubAppNotInstalledError } from './githubAuthorization';
import { stripTokensFromUrls } from './gitRepository';
import { isSourcePreparationFailure } from './sourcePreparationFailure';

export type SourceFailurePhase =
    | 'prepare'
    | 'manifest'
    | 'dependency'
    | 'connection_settings'
    | 'github_app';

const manifestFailurePhase = (error: unknown): SourceFailurePhase => {
    if (error instanceof DbtSourceError)
        return manifestFailurePhase(error.cause);
    if (error instanceof GithubAppNotInstalledError) return 'github_app';
    if (isSourcePreparationFailure(error)) return 'prepare';
    return 'manifest';
};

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

const MIN_MASKED_SECRET_LENGTH = 6;

const SECRET_MASK = '*****';

const collectStrings = (value: unknown): string[] => {
    if (typeof value === 'string') return [value];
    if (value === null || typeof value !== 'object') return [];
    return Object.values(value).flatMap(collectStrings);
};

const mapStrings = (value: unknown, map: (text: string) => string): unknown => {
    if (typeof value === 'string') return map(value);
    if (Array.isArray(value))
        return value.map((entry) => mapStrings(entry, map));
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(
        Object.entries(value).map(([key, entry]) => [
            key,
            mapStrings(entry, map),
        ]),
    );
};

const READABLE_CREDENTIAL_FIELD_NAMES: readonly string[] = ['user'];

const READABLE_KEYFILE_FIELD_NAMES: readonly string[] = [
    'type',
    'project_id',
    'client_email',
    'client_id',
    'auth_uri',
    'token_uri',
    'auth_provider_x509_cert_url',
    'client_x509_cert_url',
    'universe_domain',
];

const READABLE_PROFILE_VARIABLE_SUFFIX = '_USER';

const READABLE_BIGQUERY_PROFILE_VARIABLE_NAMES: ReadonlySet<string> = new Set(
    READABLE_KEYFILE_FIELD_NAMES.map(envVar),
);

const withoutSplitCharacter = (text: string): string => {
    const lastUnit = text.charCodeAt(text.length - 1);
    return lastUnit >= 0xd800 && lastUnit <= 0xdbff ? text.slice(0, -1) : text;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const withoutFields = (
    value: unknown,
    fieldNames: readonly string[],
): unknown =>
    isRecord(value)
        ? Object.entries(value)
              .filter(([field]) => !fieldNames.includes(field))
              .map(([, fieldValue]) => fieldValue)
        : value;

const valuesOfFields = (
    value: object,
    fieldNames: readonly string[],
): unknown[] =>
    Object.entries(value)
        .filter(([field]) => fieldNames.includes(field))
        .map(([, fieldValue]) => fieldValue);

export class CompileSecretValues {
    readonly #values = new Set<string>();

    #add(values: unknown[]): void {
        collectStrings(values)
            .filter((value) => value.trim().length >= MIN_MASKED_SECRET_LENGTH)
            .forEach((value) => {
                [
                    value,
                    value.trim(),
                    encodeURIComponent(value),
                    JSON.stringify(value).slice(1, -1),
                ].forEach((form) => this.#values.add(form));
            });
    }

    addDbtConnection(config: DbtProjectConfig | null | undefined): void {
        if (!config) return;
        this.#add([
            ...valuesOfFields(config, sensitiveDbtCredentialsFieldNames),
            ...('environment' in config && Array.isArray(config.environment)
                ? config.environment.map((variable) => variable.value)
                : []),
        ]);
    }

    addWarehouseCredentials(
        credentials: CreateWarehouseCredentials | null | undefined,
    ): void {
        if (!credentials) return;
        this.#add(
            Object.entries(credentials)
                .filter(
                    ([field]) =>
                        (
                            sensitiveCredentialsFieldNames as readonly string[]
                        ).includes(field) &&
                        !READABLE_CREDENTIAL_FIELD_NAMES.includes(field),
                )
                .map(([field, value]) =>
                    field === 'keyfileContents'
                        ? withoutFields(value, READABLE_KEYFILE_FIELD_NAMES)
                        : value,
                ),
        );
    }

    addDbtTarget(target: DbtTargetResult): void {
        if (target.kind !== 'target') return;
        const isBigquery = target.target.type === WarehouseTypes.BIGQUERY;
        this.#add([
            Object.entries(target.environment)
                .filter(
                    ([name]) =>
                        !name.endsWith(READABLE_PROFILE_VARIABLE_SUFFIX) &&
                        !(
                            isBigquery &&
                            READABLE_BIGQUERY_PROFILE_VARIABLE_NAMES.has(name)
                        ),
                )
                .map(([, value]) => value),
            (target.files ?? []).map((file) => file.content),
        ]);
    }

    mask(text: string): string {
        return [...this.#values]
            .sort((left, right) => right.length - left.length)
            .reduce(
                (masked, secret) => masked.split(secret).join(SECRET_MASK),
                text,
            );
    }
}

const getUnderlyingError = (error: unknown): unknown =>
    error instanceof DbtSourceError && error.cause !== undefined
        ? getUnderlyingError(error.cause)
        : error;

const sanitizeFailureReason = (
    reason: string,
    secretValues: CompileSecretValues,
): string =>
    stripTokensFromUrls(
        secretValues
            .mask(reason)
            .replace(/-----BEGIN[\s\S]*?(?:-----END[^-]*-----|$)/g, '*****'),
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

const getFailureReason = (
    error: unknown,
    secretValues: CompileSecretValues,
): string => {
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
        secretValues,
    ).trim();
    return reason.length > MAX_FAILURE_REASON_LENGTH
        ? `${withoutSplitCharacter(reason.slice(0, MAX_FAILURE_REASON_LENGTH - 1))}…`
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

    readonly skippedSources: CompileJobSkippedSource[] = [];

    firstError: unknown = undefined;

    constructor(
        private readonly projectModel: ProjectModel,
        private readonly projectUuid: string,
        private readonly primarySourceUuid: string | null,
        private readonly onWarning: (warning: string) => Promise<void>,
        private readonly secretValues: CompileSecretValues = new CompileSecretValues(),
        private readonly keepsProjectConfig: boolean = false,
    ) {}

    sourceError(message: string, cause: unknown): DbtSourceError {
        return SourceFailureIsolation.maskedSourceError(
            message,
            cause,
            (text) => this.secretValues.mask(text),
        );
    }

    private static maskedSourceError(
        message: string,
        cause: unknown,
        mask: (text: string) => string,
    ): DbtSourceError {
        const logs =
            cause instanceof DbtError || cause instanceof DbtSourceError
                ? (cause.logs ?? [])
                : [];
        return new DbtSourceError(
            mask(message),
            cause,
            logs.map((log) => mapStrings(log, mask) as DbtLog),
        );
    }

    async skip(
        sourceUuid: string,
        sourceName: string,
        error: unknown,
        phaseAtCatch: SourceFailurePhase,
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
        const phase =
            this.keepsProjectConfig && phaseAtCatch === 'manifest'
                ? manifestFailurePhase(error)
                : phaseAtCatch;
        const reasons: Record<SourceFailurePhase, string> = {
            connection_settings:
                'the connection settings of this source could not be read',
            github_app: 'the GitHub App is not installed',
            prepare: 'could not load the repository or install dbt packages',
            manifest: 'could not parse, list models, or validate the manifest',
            dependency: 'a referenced dbt source failed',
        };
        const reason = getFailureReason(error, this.secretValues);
        const carried =
            carriedExploreCount > 0
                ? `kept its ${carriedExploreCount} explores from the last successful refresh${this.keepsProjectConfig ? ', and its project config from that refresh is still in use' : ''}`
                : 'no explores from a previous successful refresh are available; nothing was carried';
        const projectContext = this.keepsProjectConfig
            ? ' The refresh excludes project context entries from this source. The project keeps previous parameters, table groups, categories, and defaults that are missing from this refresh until every source compiles.'
            : '';
        const warning = `Source "${sourceName}" failed: ${reasons[phase]}; ${carried}.${projectContext}${reason === '' ? '' : `\n${reason}`}`;
        await this.onWarning(warning);
        if (this.failedSourceUuids.length === 0) this.firstError = error;
        this.failedSourceUuids.push(sourceUuid);
        this.warnings.push(warning);
        this.skippedSources.push({
            kind: 'source',
            name: sourceName,
            message: warning,
        });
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

    everySourceFailedError(otherFailures: string[] = []): DbtSourceError {
        return SourceFailureIsolation.maskedSourceError(
            [
                'Every source failed to compile.',
                ...this.warnings,
                ...otherFailures,
            ].join('\n'),
            this.firstError,
            (text) => sanitizeFailureReason(text, this.secretValues),
        );
    }
}
