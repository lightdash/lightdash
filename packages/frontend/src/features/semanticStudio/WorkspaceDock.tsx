import { Box } from '@mantine/core';
import { IconCode, IconListDetails } from '@tabler/icons-react';
import { useEffect, useRef, type FC, type ReactNode } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import { useModelFiles } from './modelFiles';
import { MOD_KEY } from './pierreEditor';
import { useStudioStore } from './store/hooks';
import { useKeepsSemanticLayerDraft } from './useSemanticLayerModel';
import classes from './Workspace.module.css';
import { type FilesTarget } from './workspaceShared';

type DockProps = {
    view: 'model' | 'code';
    projectUuid: string;
    /** The model open in the model view, whose file the code view lands on; null when none is. */
    modelName: string | null;
    onOpenFiles: ((target: FilesTarget) => void) | null;
    /** A live source explore, whose YAML is made from its settings rather than kept in files. */
    isLive: boolean;
    onModel: () => void;
    /** Where the draft's actions render: beside the views, in reach from anywhere. */
    onActionsSlot: (element: HTMLElement | null) => void;
};

const DockButtons: FC<
    Pick<DockProps, 'view' | 'onModel' | 'onActionsSlot'> & {
        onCode: (() => void) | null;
    }
> = ({ view, onModel, onCode, onActionsSlot }) => {
    // One key flips between the two views, wherever the focus is
    const flip = useRef(() => {});
    flip.current = view === 'model' ? () => onCode?.() : onModel;
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (!(event.metaKey || event.ctrlKey) || event.key !== '.') return;
            event.preventDefault();
            flip.current();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, []);
    return (
        <Box className={classes.dock} role="group" aria-label="View">
            {/* Only where there is code to flip to; a raw table has none */}
            {onCode ? (
                <>
                    <button
                        type="button"
                        className={classes.dockButton}
                        aria-pressed={view === 'model'}
                        title={`Model (${MOD_KEY}.)`}
                        onClick={onModel}
                    >
                        <MantineIcon icon={IconListDetails} size={15} />
                        Model
                    </button>
                    <button
                        type="button"
                        className={classes.dockButton}
                        aria-pressed={view === 'code'}
                        title={`Code (${MOD_KEY}.)`}
                        onClick={onCode}
                    >
                        <MantineIcon icon={IconCode} size={15} />
                        Code
                    </button>
                </>
            ) : null}
            <Box ref={onActionsSlot} className={classes.dockActions} />
        </Box>
    );
};

const RepositoryDock: FC<DockProps> = ({
    projectUuid,
    modelName,
    onOpenFiles,
    ...props
}) => {
    // The YAML is where a model's words are, so the code view opens there first
    const path = useModelFiles(projectUuid, modelName)[0] ?? null;
    const store = useStudioStore();
    return (
        <DockButtons
            {...props}
            onCode={
                onOpenFiles
                    ? () =>
                          onOpenFiles({
                              model: modelName ?? '',
                              path,
                              field: store.getState().place.openField,
                          })
                    : null
            }
        />
    );
};

/** A model is two files, so opening either shows both, YAML first; any other file opens alone. */
export const ModelCodePair: FC<{
    projectUuid: string;
    /** The model the open file belongs to; null for a file that is no model's. */
    model: string | null;
    /** The open file; null leaves the code view as it is. */
    path: string | null;
    render: (file: string | null) => ReactNode;
}> = ({ projectUuid, model, path, render }) => {
    const mine = useModelFiles(projectUuid, model);
    const pair = path !== null && mine.includes(path) ? mine : [];
    // One wrapper either way, so the code clears the dock and a narrow window stacks the pair
    return (
        <Box className={classes.codeArea}>
            {pair.length === 2 ? (
                <Box className={classes.codePair}>
                    {pair.map((file) => (
                        <Box
                            key={file}
                            className={classes.codePairSide}
                            data-open={file === path || undefined}
                        >
                            {render(file)}
                        </Box>
                    ))}
                </Box>
            ) : (
                render(null)
            )}
        </Box>
    );
};

/** Two views of the same thing, one click apart. Model is what people query; Code is the files that make it, and every other file in the project. */
export const WorkspaceDock: FC<DockProps> = (props) => {
    const keepsDraft = useKeepsSemanticLayerDraft(props.projectUuid);
    const { onOpenFiles, modelName } = props;
    const store = useStudioStore();
    // A live source explore has no repository files to look for
    return keepsDraft || props.isLive ? (
        <DockButtons
            view={props.view}
            onModel={props.onModel}
            onActionsSlot={props.onActionsSlot}
            onCode={
                onOpenFiles
                    ? () =>
                          onOpenFiles({
                              model: modelName ?? '',
                              path: null,
                              field: store.getState().place.openField,
                          })
                    : null
            }
        />
    ) : (
        <RepositoryDock {...props} />
    );
};
