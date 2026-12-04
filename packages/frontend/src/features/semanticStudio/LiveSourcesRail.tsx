import { Box, Text, Tooltip } from '@mantine/core';
import { IconChevronRight, IconTable } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import TruncatedText from '../../components/common/TruncatedText';
import { useLiveSourceFields } from '../externalConnections/hooks/useLiveSourceFields';
import {
    nodeKey,
    type Explore,
    type Project,
    type Source,
    type TreeNode,
} from './model';
import { NodeIcon } from './shared';
import { type ViewModel } from './useSemanticStudio';
import classes from './Workspace.module.css';

const Chevron: FC<{ isOpen: boolean }> = ({ isOpen }) => (
    <MantineIcon
        icon={IconChevronRight}
        size={12}
        color="dimmed"
        className={classes.chevron}
        data-open={isOpen || undefined}
    />
);

/** A source's Models or Tables, which open and close as the warehouse's do. */
const SectionRow: FC<{
    label: string;
    count: number | null;
    isOpen: boolean;
    onToggle: () => void;
}> = ({ label, count, isOpen, onToggle }) => (
    <button
        type="button"
        className={classes.row}
        data-depth={2}
        aria-expanded={isOpen}
        onClick={onToggle}
    >
        <Chevron isOpen={isOpen} />
        <Text fz={12} fw={500} inherit flex={1}>
            {label}
        </Text>
        {count === null ? null : (
            <Text fz={11} c="dimmed">
                {count}
            </Text>
        )}
    </button>
);

/** A live source's catalog tables, read once the source is open. */
const LiveSourceTables: FC<{
    project: Project;
    source: Source;
    explores: Explore[];
    isOpen: boolean;
    onToggle: () => void;
    onOpenExplore: (explore: Explore) => void;
}> = ({ project, source, explores, isOpen, onToggle, onOpenExplore }) => {
    const { data, isError } = useLiveSourceFields({
        projectUuid: project.id,
        connectionUuid: source.connectionUuid ?? '',
        enabled: source.connectionUuid !== undefined,
    });
    if (isError) return null;
    const tables = data?.tables ?? [];
    return (
        <>
            <SectionRow
                label="Tables"
                count={data === undefined ? null : tables.length}
                isOpen={isOpen}
                onToggle={onToggle}
            />
            {isOpen && data === undefined ? (
                <Box
                    className={classes.row}
                    data-depth={3}
                    data-quiet
                    data-static
                >
                    <Text fz={12} c="dimmed" inherit>
                        Loading…
                    </Text>
                </Box>
            ) : null}
            {(isOpen ? tables : []).map((table) => {
                // A table opens the explore in use that reads it
                const explore = explores.find(({ name }) =>
                    table.exploreNames.includes(name),
                );
                return (
                    <Tooltip
                        key={table.name}
                        label={
                            explore
                                ? `${table.columnCount} columns, read by ${explore.label}`
                                : `${table.columnCount} columns, no model in use reads it`
                        }
                        position="right"
                        openDelay={400}
                        withinPortal
                    >
                        <button
                            type="button"
                            className={classes.row}
                            data-depth={3}
                            data-quiet={explore ? undefined : true}
                            data-static={explore ? undefined : true}
                            onClick={
                                explore
                                    ? () => onOpenExplore(explore)
                                    : undefined
                            }
                        >
                            <MantineIcon
                                icon={IconTable}
                                size={14}
                                color="dimmed"
                            />
                            <TruncatedText
                                fz={13}
                                maxWidth="100%"
                                inherit
                                miw={0}
                                ff="monospace"
                            >
                                {table.name}
                            </TruncatedText>
                        </button>
                    </Tooltip>
                );
            })}
        </>
    );
};

/**
 * Live sources as a tree: each source opens on its models, the explores in
 * use, and the tables of its catalog they read.
 */
export const LiveSourcesRail: FC<{
    node: TreeNode;
    view: ViewModel;
    /** The explore whose page is open. */
    openExplore: string | null;
    isOpen: (key: string, byDefault: boolean) => boolean;
    onToggle: (key: string, isOpen: boolean) => void;
    onOpenExplore: (explore: Explore) => void;
}> = ({ node, view, openExplore, isOpen, onToggle, onOpenExplore }) => {
    const { project } = view;
    const openSource = openExplore
        ? project.explores.find(({ id }) => id === openExplore)?.sourceId
        : undefined;
    const sources = project.sources
        .filter(({ kind }) => kind === 'live')
        .map((source) => ({
            source,
            explores: project.explores
                .filter(({ sourceId }) => sourceId === source.id)
                .sort((a, b) => a.label.localeCompare(b.label)),
        }))
        .filter(({ explores }) => explores.length > 0)
        .sort((a, b) => a.source.name.localeCompare(b.source.name));
    const isKindOpen = isOpen(node.key, openSource !== undefined);
    // A row selects its page, and once selected, opens and closes
    const select = (key: string, open: boolean, onSelect: () => void) => {
        if (view.selectedKey === key) onToggle(key, !open);
        else {
            onSelect();
            if (!open) onToggle(key, true);
        }
    };
    return (
        <Box>
            <button
                type="button"
                className={classes.row}
                aria-expanded={isKindOpen}
                data-selected={view.selectedKey === node.key}
                onClick={() =>
                    select(node.key, isKindOpen, () => view.select(node.ref))
                }
            >
                <Chevron isOpen={isKindOpen} />
                <NodeIcon project={project} nodeRef={node.ref} size={14} />
                <Text truncate inherit fw={500} flex={1}>
                    {node.label}
                </Text>
                <Text fz={11} c="dimmed">
                    {node.exploreCount}
                </Text>
            </button>
            {isKindOpen
                ? sources.map(({ source, explores }) => {
                      const ref = {
                          type: 'source' as const,
                          sourceId: source.id,
                      };
                      const key = nodeKey(ref);
                      const isSourceOpen = isOpen(
                          key,
                          openSource === source.id,
                      );
                      // Like a warehouse with one schema, both lists start open
                      const modelsKey = `${key}:models`;
                      const tablesKey = `${key}:tables`;
                      const areModelsOpen = isOpen(modelsKey, true);
                      const areTablesOpen = isOpen(tablesKey, true);
                      return (
                          <Box key={source.id}>
                              <button
                                  type="button"
                                  className={classes.row}
                                  data-depth={1}
                                  aria-expanded={isSourceOpen}
                                  data-selected={view.selectedKey === key}
                                  onClick={() =>
                                      select(key, isSourceOpen, () =>
                                          view.select(ref),
                                      )
                                  }
                              >
                                  <Chevron isOpen={isSourceOpen} />
                                  <NodeIcon
                                      project={project}
                                      nodeRef={ref}
                                      size={14}
                                  />
                                  <TruncatedText
                                      fz={13}
                                      maxWidth="100%"
                                      inherit
                                      miw={0}
                                  >
                                      {source.name}
                                  </TruncatedText>
                                  <Text fz={11} c="dimmed" ml="auto">
                                      {explores.length}
                                  </Text>
                              </button>
                              {isSourceOpen ? (
                                  <>
                                      <SectionRow
                                          label="Models"
                                          count={explores.length}
                                          isOpen={areModelsOpen}
                                          onToggle={() =>
                                              onToggle(
                                                  modelsKey,
                                                  !areModelsOpen,
                                              )
                                          }
                                      />
                                      {(areModelsOpen ? explores : []).map(
                                          (explore) => (
                                              <button
                                                  key={explore.id}
                                                  type="button"
                                                  className={classes.row}
                                                  data-depth={3}
                                                  data-selected={
                                                      explore.id === openExplore
                                                  }
                                                  onClick={() =>
                                                      onOpenExplore(explore)
                                                  }
                                              >
                                                  <NodeIcon
                                                      project={project}
                                                      nodeRef={{
                                                          type: 'explore',
                                                          exploreId: explore.id,
                                                      }}
                                                      size={14}
                                                  />
                                                  <TruncatedText
                                                      fz={13}
                                                      maxWidth="100%"
                                                      inherit
                                                      miw={0}
                                                  >
                                                      {explore.label}
                                                  </TruncatedText>
                                              </button>
                                          ),
                                      )}
                                      <LiveSourceTables
                                          project={project}
                                          source={source}
                                          explores={explores}
                                          isOpen={areTablesOpen}
                                          onToggle={() =>
                                              onToggle(
                                                  tablesKey,
                                                  !areTablesOpen,
                                              )
                                          }
                                          onOpenExplore={onOpenExplore}
                                      />
                                  </>
                              ) : null}
                          </Box>
                      );
                  })
                : null}
        </Box>
    );
};
