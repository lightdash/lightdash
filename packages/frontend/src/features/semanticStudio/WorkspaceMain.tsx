import { Box } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
    LiveExploreEditAction,
    LiveExploreNotInUseBadge,
} from './LiveExploreDetails';
import { getExplore, getSource } from './model';
import { VIEW_PARAM } from './modelCode';
import { useKeepsSemanticLayerDraft } from './useSemanticLayerModel';
import { type ViewModel } from './useSemanticStudio';
import classes from './Workspace.module.css';
import { WorkspaceHome } from './WorkspaceHome';
import { RepositoryModelPage, ModelPage } from './WorkspaceModel';
import { type CodeBeside, selectedExploreId } from './workspaceShared';
import { WorkspaceTable } from './WorkspaceTable';

// A live source's settings keep the page they had
const OTHER_MODEL_VIEWS = ['settings'];

/** The open thing on one page; a model lists what it calls each column, what it means and where it comes from. */
export const WorkspaceMain: FC<{
    view: ViewModel;
    openTable: string | null;
    fallback: ReactNode;
    code: CodeBeside;
    canBuild: boolean;
}> = ({ view, openTable, fallback, code, canBuild }) => {
    const keepsDraft = useKeepsSemanticLayerDraft(view.project.id);
    const shownView = useSearchParams()[0].get(VIEW_PARAM);
    if (openTable !== null) {
        return (
            <Box className={classes.object}>
                <WorkspaceTable view={view} reference={openTable} />
            </Box>
        );
    }
    const exploreId = selectedExploreId(view);
    // Lineage, pre-aggregates, history and settings are the views a model already had
    if (exploreId !== null && OTHER_MODEL_VIEWS.includes(shownView ?? '')) {
        return <>{fallback}</>;
    }
    if (exploreId === null) {
        return view.selected === null ? (
            <WorkspaceHome view={view} canBuild={canBuild} />
        ) : (
            <>{fallback}</>
        );
    }
    const explore = getExplore(view.project, exploreId);
    const source = getSource(view.project, explore.sourceId);
    // A live source's or an upload's fields are not files, so its page reads the same and edits nothing
    if (source.kind !== 'modelled') {
        return (
            <ModelPage
                key={exploreId}
                view={view}
                explore={explore}
                code={{ ...code, open: null, render: null, dbt: null }}
                files={[]}
                headerActions={
                    source.kind === 'live' && source.connectionUuid ? (
                        <>
                            <LiveExploreNotInUseBadge
                                projectUuid={view.project.id}
                                connectionUuid={source.connectionUuid}
                                exploreName={explore.id}
                            />
                            <LiveExploreEditAction
                                projectUuid={view.project.id}
                                connectionUuid={source.connectionUuid}
                                exploreName={explore.id}
                                onSwitchedOff={() =>
                                    view.select({
                                        type: 'source',
                                        sourceId: explore.sourceId,
                                    })
                                }
                            />
                        </>
                    ) : null
                }
            />
        );
    }
    const props = { view, explore, code };
    // With no code view there are no files to look for
    return keepsDraft || code.open === null ? (
        <ModelPage
            key={exploreId}
            {...props}
            headerActions={null}
            files={
                keepsDraft
                    ? [{ model: explore.name, path: null, field: null }]
                    : []
            }
        />
    ) : (
        <RepositoryModelPage key={exploreId} {...props} />
    );
};
