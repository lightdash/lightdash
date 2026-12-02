import { Box } from '@mantine/core';
import { useContext, type FC, type ReactNode } from 'react';
import { AgentLensContext } from './exposure';
import {
    LiveExploreEditAction,
    LiveExploreNotInUseBadge,
} from './LiveExploreDetails';
import { getExplore, getSource } from './model';
import { useKeepsSemanticLayerDraft } from './useSemanticLayerModel';
import { type ViewModel } from './useSemanticStudio';
import classes from './Workspace.module.css';
import { WorkspaceAgent } from './WorkspaceAgent';
import { WorkspaceHome } from './WorkspaceHome';
import { RepositoryModelPage, ModelPage } from './WorkspaceModel';
import { type CodeBeside, selectedExploreId } from './workspaceShared';
import { WorkspaceTable } from './WorkspaceTable';

/** The open thing on one page; a model lists what it calls each column, what it means and where it comes from. */
export const WorkspaceMain: FC<{
    view: ViewModel;
    openTable: string | null;
    fallback: ReactNode;
    code: CodeBeside;
    canBuild: boolean;
}> = ({ view, openTable, fallback, code, canBuild }) => {
    const keepsDraft = useKeepsSemanticLayerDraft(view.project.id);
    const { agentUuid } = useContext(AgentLensContext);
    const lensAgent =
        view.project.agents.find(({ uuid }) => uuid === agentUuid) ?? null;
    if (openTable !== null) {
        return (
            <Box className={classes.object}>
                <WorkspaceTable view={view} reference={openTable} />
            </Box>
        );
    }
    const exploreId = selectedExploreId(view);
    if (exploreId === null) {
        // Viewed as an agent, the start page is that agent's
        return view.selected === null && lensAgent ? (
            <WorkspaceAgent view={view} agent={lensAgent} />
        ) : view.selected === null ? (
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
