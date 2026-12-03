import {
    findDeferredModel,
    InlineErrorType,
    UnexpectedServerError,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import { rewriteAllocatedSql } from './allocatedExploreReferences';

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
        findDeferredModel(persistedName) !== null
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
            const isSql = /sql$/i.test(property) || property === 'sqlTable';
            const references = isSql
                ? (value.match(/__model_\w+/g) ?? []).filter(
                      (name) =>
                          rewriteAllocatedSql(
                              value,
                              new Map([[name, 'unallocated_model']]),
                          ) !== value,
                  )
                : [value];
            const model = references
                .map(findDeferredModel)
                .find((found) => found !== null);
            return model ? { path, model } : undefined;
        }
        if (value === null || typeof value !== 'object') return undefined;
        const references = Object.entries(value).filter(
            ([key]) =>
                !['label', 'description', 'errors', 'warnings'].includes(key),
        );
        for (const [key, child] of references) {
            const model = findDeferredModel(key);
            if (model !== null) return { path, model };
            const invalid = findDeferredReference(child, `${path}.${key}`, key);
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
                    `the explore has an unresolved temporary model reference to "${invalid.model}" at "${invalid.path}". Recompile this source.`,
                ),
            },
        ],
    };
};
