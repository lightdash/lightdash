import { Anchor, Box, Group, Text, Title } from '@mantine/core';
import { Fragment, type FC, type ReactNode } from 'react';
import { CopyActionIcon } from '../../components/common/CopyActionIcon';
import TruncatedText from '../../components/common/TruncatedText';
import { useTableFields } from '../sqlRunner/hooks/useTableFields';
import { KindTypeIcon } from './KindTypeIcon';
import { useCatalogTables } from './useCatalogTables';
import { type ViewModel } from './useSemanticStudio';
import classes from './Workspace.module.css';

type Column = { name: string; type: string };

// Columns no model uses yet sit in the same list, quieter, saying so where a description would be
const UnusedColumns: FC<{ note: string; columns: Column[] }> = ({
    note,
    columns,
}) => (
    <>
        {columns.map((column) => (
            <Box key={column.name} className={classes.line} data-unused>
                <Box className={classes.name}>
                    <KindTypeIcon
                        fieldKind="dimension"
                        type={column.type}
                        name={column.name}
                    />
                    <TruncatedText
                        fz={13}
                        maxWidth="100%"
                        inherit
                        ff="monospace"
                        fw={400}
                        tooltipOpenDelay={400}
                    >
                        {column.name}
                    </TruncatedText>
                </Box>
                <Text truncate inherit>
                    {note}
                </Text>
                <span className={classes.origin}>{column.type}</span>
            </Box>
        ))}
    </>
);

// The copy button sits after everything on the line, so nothing is spaced around it while it is hidden
export const TableTitle: FC<{ reference: string; children?: ReactNode }> = ({
    reference,
    children,
}) => (
    <Group gap={6} wrap="nowrap" className={classes.reference}>
        <Text fz="xs" c="dimmed" ff="monospace">
            {reference}
        </Text>
        {children}
        <Box className={classes.referenceCopy}>
            <CopyActionIcon
                value={reference}
                copyLabel={`Copy ${reference}`}
                copiedLabel="Copied to clipboard"
                size="xs"
            />
        </Box>
    </Group>
);

export const WorkspaceTable: FC<{ view: ViewModel; reference: string }> = ({
    view,
    reference,
}) => {
    const projectUuid = view.project.id;
    const { modelsOf, hasSeveralDatabases, resolve, isLoading } =
        useCatalogTables(projectUuid);
    const place = resolve(reference);
    const { data: columns, isError } = useTableFields({
        projectUuid,
        tableName: place?.table,
        schema: place?.schema,
        database: hasSeveralDatabases ? place?.database : undefined,
        search: undefined,
    });
    if (place === null) {
        return isLoading ? null : (
            <Box className={classes.pane}>
                <Box className={classes.header}>
                    <Title order={3}>Table not found</Title>
                    <Text fz="sm" c="dimmed">
                        This address does not name a table the connection can
                        see. Pick one from Tables in the sidebar.
                    </Text>
                </Box>
            </Box>
        );
    }
    const name = [
        ...(hasSeveralDatabases ? [place.database] : []),
        place.schema,
        place.table,
    ].join('.');
    // Only the models that name this table as their base table; one built on a query or a join names none
    const readerNames = modelsOf(place.database, place.schema, place.table);
    // Modelled for another scope: listed so nobody models it twice
    const outside = readerNames.filter(
        (model) =>
            !view.project.explores.some((explore) => explore.name === model),
    );
    const readers = readerNames
        .map((model) =>
            view.project.explores.find((explore) => explore.name === model),
        )
        .filter((explore) => explore !== undefined);
    return (
        <Box className={classes.pane}>
            <Box className={classes.header}>
                <Title
                    order={3}
                    ff="monospace"
                    fw={500}
                    className={classes.title}
                >
                    {place.table}
                </Title>
                <TableTitle reference={name} />
                <Text fz="sm" c="dimmed">
                    {columns
                        ? `${columns.length} ${columns.length === 1 ? 'column' : 'columns'}. `
                        : isError
                          ? 'The columns could not be read. '
                          : 'Reading columns… '}
                    {readers.length > 0 ? 'Base table of ' : null}
                    {readers.map((model, index) => (
                        <Fragment key={model.id}>
                            {index > 0 ? ', ' : null}
                            <Anchor
                                component="button"
                                inherit
                                onClick={() =>
                                    view.select({
                                        type: 'explore',
                                        exploreId: model.id,
                                    })
                                }
                            >
                                {model.label}
                            </Anchor>
                        </Fragment>
                    ))}
                    {outside.length > 0
                        ? `${readers.length > 0 ? '. ' : ''}${outside.join(', ')} ${outside.length === 1 ? 'models' : 'model'} it outside this project's table selection.`
                        : null}
                </Text>
            </Box>
            <Box className={classes.listHead}>
                <span>Column</span>
                <span />
                <span>Type</span>
            </Box>
            <UnusedColumns note="" columns={columns ?? []} />
        </Box>
    );
};
