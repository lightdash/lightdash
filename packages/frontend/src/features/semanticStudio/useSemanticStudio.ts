/**
 * State for Semantic Layer: selection and unsaved field edits.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { type FieldDraft } from './fieldDraft';
import {
    buildProjectTree,
    getSource,
    nodeKey,
    refExists,
    resolveRef,
    type Explore,
    type Field,
    type NodeRef,
    type Project,
} from './model';
import { keepsKindPage, type StudioPermissions } from './permissions';
import { fieldDraftsActions } from './store';
import { useStudioStore } from './store/hooks';
import {
    isSameRoute,
    isSemanticStudioPath,
    parseSemanticStudioPath,
    type StudioRoute,
} from './urls';

export type SemanticStudioProps = {
    project: Project;
    permissions: StudioPermissions;
    /** Whether project settings open, so Settings links lead somewhere. */
    canOpenSettings: boolean;
    /** Whether live sources are on here, so anyone opens their add dialog. */
    isLiveAvailable: boolean;
    /** The page in the URL: what is selected. */
    route: StudioRoute;
    /** Moves to another page; `replace` for steps that shouldn't stack up. */
    onNavigate: (route: StudioRoute, options?: { replace?: boolean }) => void;
};

const isLiveKindRef = (ref: NodeRef | null) =>
    ref?.type === 'kind' && ref.kind === 'live';

const draftKey = (explore: Explore, field: Field) =>
    `${explore.id}:${field.id}`;

export const useSemanticStudio = ({
    project,
    permissions,
    canOpenSettings,
    isLiveAvailable,
    route,
    onNavigate,
}: SemanticStudioProps) => {
    const tree = useMemo(() => buildProjectTree(project), [project]);
    // A link to something that no longer exists opens the project root.
    // Live sources keep their page with none yet, where it offers to add one.
    const isStale =
        !keepsKindPage(permissions, route.ref) &&
        !(isLiveAvailable && isLiveKindRef(route.ref)) &&
        !refExists(project, route.ref);
    const selected = isStale
        ? null
        : resolveRef(project, tree.nodes, route.ref);
    useEffect(() => {
        if (!isStale) return;
        // Only while the address still names the missing page: an action
        // that already moved on, like deleting a source and opening its
        // kind's list, wins over this older render.
        const { pathname } = window.location;
        if (
            isSemanticStudioPath(pathname) &&
            !isSameRoute(parseSemanticStudioPath(pathname), route)
        )
            return;
        onNavigate({ ref: null }, { replace: true });
    }, [isStale, onNavigate, route]);
    // Unsaved edits are read when a field opens and never drawn here, so nothing subscribes to them
    const store = useStudioStore();
    const setDraft = useCallback(
        (explore: Explore, field: Field, draft: FieldDraft | null) =>
            store.dispatch(
                fieldDraftsActions.set({
                    key: draftKey(explore, field),
                    draft,
                }),
            ),
        [store],
    );

    return {
        project,
        permissions,
        canOpenSettings,
        isLiveAvailable,
        /** Only live sources save field edits today. */
        canEditFields: (explore: Explore) => {
            const source = getSource(project, explore.sourceId);
            return source.kind === 'live' && permissions.live;
        },
        selected,
        selectedKey: selected ? nodeKey(selected) : null,
        select: (ref: NodeRef | null, options?: { replace?: boolean }) =>
            onNavigate({ ref }, options),
        tree,
        getDraft: (explore: Explore, field: Field): FieldDraft | undefined =>
            store.getState().fieldDrafts[draftKey(explore, field)],
        setDraft,
    };
};

export type ViewModel = ReturnType<typeof useSemanticStudio>;
