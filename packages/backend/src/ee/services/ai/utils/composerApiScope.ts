import {
    NotFoundError,
    QuerySourceType,
    type Explore,
    type SessionUser,
    type SourceQuery,
    type UserAttributeValueMap,
} from '@lightdash/common';

type GetAvailableExplores = (args: {
    user: SessionUser;
    projectUuid: string;
    availableTags: string[];
    userAttributeOverrides?: UserAttributeValueMap;
}) => Promise<Explore[]>;

export const assertComposerApiNodesInScope = async ({
    user,
    projectUuid,
    availableTags,
    userAttributeOverrides,
    queries,
    getAvailableExplores,
}: {
    user: SessionUser;
    projectUuid: string;
    availableTags: string[] | null;
    userAttributeOverrides?: UserAttributeValueMap;
    queries: SourceQuery[];
    getAvailableExplores: GetAvailableExplores;
}): Promise<void> => {
    if (!availableTags || availableTags.length === 0) {
        return;
    }
    const apiConnectionUuids = queries.flatMap((query) =>
        query.sourceType === QuerySourceType.API ? [query.connectionUuid] : [],
    );
    if (apiConnectionUuids.length === 0) {
        return;
    }
    const availableConnectionUuids = new Set(
        (
            await getAvailableExplores({
                user,
                projectUuid,
                availableTags,
                userAttributeOverrides,
            })
        ).flatMap((explore) =>
            explore.apiSource ? [explore.apiSource.connectionUuid] : [],
        ),
    );
    const excluded = apiConnectionUuids.find(
        (connectionUuid) => !availableConnectionUuids.has(connectionUuid),
    );
    if (excluded !== undefined) {
        throw new NotFoundError(
            `Integration "${excluded}" is not available to this agent. Do not retry it: answer from the available explores.`,
        );
    }
};
