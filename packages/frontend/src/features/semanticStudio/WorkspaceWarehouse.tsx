import { Box, Text } from '@mantine/core';
import { type FC } from 'react';
import { useCatalogTables } from './useCatalogTables';
import classes from './Workspace.module.css';

const count = (n: number, one: string, many: string) =>
    `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** What the connection holds, schema by schema: the models are in the sidebar, so the warehouse's own page says what is behind them. */
export const WorkspaceWarehouse: FC<{ projectUuid: string }> = ({
    projectUuid,
}) => {
    const { schemas, modelsOf, hasSeveralDatabases, isLoading } =
        useCatalogTables(projectUuid);
    if (isLoading || schemas.length === 0) return null;
    return (
        <Box className={classes.warehouseSchemas}>
            <Box className={classes.listHead}>
                <span>Schema</span>
                <span>Tables</span>
                <span>Base table of a model</span>
            </Box>
            {schemas.map(({ database, schema, tables }) => {
                const names = Object.keys(tables);
                const read = names.filter(
                    (table) =>
                        modelsOf(database, String(schema), table).length > 0,
                ).length;
                return (
                    <Box
                        key={`${database}/${schema}`}
                        className={classes.line}
                        data-static
                    >
                        <Text ff="monospace" fz={13} truncate inherit>
                            {hasSeveralDatabases
                                ? `${database}.${schema}`
                                : schema}
                        </Text>
                        <Text truncate inherit c="dimmed">
                            {count(names.length, 'table', 'tables')}
                        </Text>
                        <span className={classes.origin}>
                            {read === 0 ? 'none' : read.toLocaleString()}
                        </span>
                    </Box>
                );
            })}
        </Box>
    );
};
