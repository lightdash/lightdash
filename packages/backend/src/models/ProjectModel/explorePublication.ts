import {
    InlineErrorType,
    UnexpectedServerError,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import { rewriteAllocatedSql } from './allocatedExploreReferences';

const deferredName = /__model_(?:0000[0-9a-f]{2}){8,}/;

const decodeDeferredNames = (text: string) =>
    text.replace(new RegExp(deferredName.source, 'g'), (name) =>
        String.fromCodePoint(
            ...(name.slice('__model_'.length).match(/.{6}/g) ?? []).map((hex) =>
                parseInt(hex, 16),
            ),
        ),
    );

export const validateExplorePublication = (
    explore: Explore | ExploreError,
    persistedName = explore.name,
): Explore | ExploreError => {
    const identity = explore.dbtModelIdentity;
    const table = explore.tables?.[explore.baseTable ?? explore.name];
    const source =
        identity?.sourceName ??
        identity?.sourceUuid ??
        table?.dbtSourceName ??
        table?.dbtSourceUuid ??
        'primary';
    const failure = (detail: string) =>
        `Cannot publish explore "${explore.name}" from source "${source}": ${detail}`;
    if (
        persistedName !== explore.name ||
        Array.from(persistedName).length > 255 ||
        deferredName.test(persistedName)
    ) {
        const error = new UnexpectedServerError(
            failure(
                'the staged name must match the allocated name, be at most 255 characters and contain no temporary model name.',
            ),
        );
        error.name = 'ExplorePublicationError';
        throw error;
    }
    type DeferredReference = { path: string; model: string };
    const findDeferredReference = (
        value: unknown,
        path: string,
        property = '',
    ): DeferredReference | undefined => {
        if (typeof value === 'string') {
            const model = value.match(deferredName)?.[0];
            if (model === undefined) return undefined;
            if (/sql$/i.test(property) || property === 'sqlTable') {
                const unresolved = [
                    ...value.matchAll(/__model_[a-zA-Z0-9_]+/g),
                ].find(
                    ([token]) =>
                        deferredName.test(token) &&
                        rewriteAllocatedSql(
                            value,
                            new Map([[token, 'unallocated_model']]),
                        ) !== value,
                )?.[0];
                return unresolved === undefined
                    ? undefined
                    : { path, model: unresolved };
            }
            return { path, model };
        }
        if (value === null || typeof value !== 'object') return undefined;
        const references = Object.entries(value).filter(
            ([key]) =>
                !['label', 'description', 'errors', 'warnings'].includes(key),
        );
        for (const [key, child] of references) {
            const childPath = `${path}.${key}`;
            const model = key.match(deferredName)?.[0];
            if (model !== undefined) return { path: childPath, model };
            const invalid = findDeferredReference(child, childPath, key);
            if (invalid) return invalid;
        }
        return undefined;
    };
    const invalid = findDeferredReference(explore, 'explore');
    if (!invalid) return explore;
    return {
        name: explore.name,
        label: explore.label,
        type: explore.type,
        groupLabel: explore.groupLabel,
        groups: explore.groups,
        ...(identity && !findDeferredReference(identity, 'identity')
            ? { dbtModelIdentity: identity }
            : {}),
        errors: [
            {
                type: InlineErrorType.FIELD_ERROR,
                message: failure(
                    `the explore has an unresolved temporary model reference to "${decodeDeferredNames(invalid.model)}" at "${decodeDeferredNames(invalid.path)}". Recompile this source.`,
                ),
            },
        ],
    };
};
