import { Box, Text, Title } from '@mantine/core';
import { useContext, type FC } from 'react';
import { DraftMarksContext } from './draftMarks';
import { type Explore } from './model';
import { NodeIcon } from './shared';
import { type ViewModel } from './useSemanticStudio';
import classes from './Workspace.module.css';

/** With nothing open, the page says where the semantic layer stands and what is worth doing next. */
export const WorkspaceHome: FC<{ view: ViewModel; canBuild: boolean }> = ({
    view,
    canBuild,
}) => {
    const models = view.project.explores;
    const open = (exploreId: string) =>
        view.select({ type: 'explore', exploreId });
    const drafted = useContext(DraftMarksContext).kinds;
    const inDraft = models.filter(({ id }) => drafted.has(id));
    const groups = [
        {
            title: 'In your draft',
            models: inDraft,
            note: (model: Explore) =>
                drafted.get(model.id) === 'new'
                    ? 'New, not published yet'
                    : 'Changed, not published yet',
        },
        {
            title: 'With warnings',
            models: models.filter(({ warnings }) => warnings.length > 0),
            note: (model: Explore) => model.warnings[0],
        },
        {
            title: 'No description',
            models: models.filter(
                ({ description }) => description.trim() === '',
            ),
            note: () => 'People and the agent only have its name to go on',
        },
    ].filter((group) => group.models.length > 0);
    return (
        <Box className={classes.object}>
            <Box className={classes.pane}>
                <Box className={classes.header}>
                    <Title order={3}>{view.project.name}</Title>
                    {models.length === 0 ? (
                        <Text fz="sm" c="dimmed">
                            {canBuild
                                ? 'No models yet. Look through the tables in the sidebar, then ask for the first model in the chat.'
                                : 'No models yet.'}
                        </Text>
                    ) : null}
                </Box>
                <Box mb="md">
                    {view.tree.nodes.length > 0 ? (
                        <Text fz="sm" fw={500} px={24} py={8}>
                            Sources
                        </Text>
                    ) : null}
                    {view.tree.nodes.map((node) => (
                        <button
                            key={node.key}
                            type="button"
                            className={classes.line}
                            onClick={() => view.select(node.ref)}
                        >
                            <Box className={classes.name}>
                                <NodeIcon
                                    project={view.project}
                                    nodeRef={node.ref}
                                    size={14}
                                />
                                <Text truncate inherit>
                                    {node.label}
                                </Text>
                            </Box>
                            <Text truncate inherit c="dimmed">
                                {node.exploreCount}{' '}
                                {node.exploreCount === 1 ? 'model' : 'models'}
                            </Text>
                            <span />
                        </button>
                    ))}
                </Box>
                {groups.map((group) => (
                    <Box key={group.title} mb="md">
                        <Text fz="sm" fw={500} px={24} py={8}>
                            {group.title}
                            <Text span c="dimmed" inherit fw={400}>
                                {' '}
                                {group.models.length}
                            </Text>
                        </Text>
                        {group.models.map((model) => (
                            <button
                                key={model.id}
                                type="button"
                                className={classes.line}
                                onClick={() => open(model.id)}
                            >
                                <Box className={classes.name}>
                                    <NodeIcon
                                        project={view.project}
                                        nodeRef={{
                                            type: 'explore',
                                            exploreId: model.id,
                                        }}
                                        size={14}
                                    />
                                    <Text truncate inherit>
                                        {model.label}
                                    </Text>
                                </Box>
                                <Text truncate inherit c="dimmed">
                                    {group.note(model)}
                                </Text>
                                <span className={classes.origin}>
                                    {model.name}
                                </span>
                            </button>
                        ))}
                    </Box>
                ))}
            </Box>
        </Box>
    );
};
