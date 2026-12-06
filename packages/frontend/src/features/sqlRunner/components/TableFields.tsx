import { useDebouncedValue } from '@mantine/hooks';
import Fuse from 'fuse.js';
import { useMemo, useState, type FC } from 'react';
import { useLiveSqlTables } from '../hooks/useLiveSqlTables';
import { useTableFields } from '../hooks/useTableFields';
import { useAppSelector } from '../store/hooks';
import { isLiveTableRef, LIVE_SCHEMA } from '../utils/liveTables';
import { TableFieldsList } from './TableFieldsList';

const MIN_SEARCH_LENGTH = 2;

const useFieldSearch = () => {
    const [search, setSearch] = useState<string>('');
    const [debouncedSearch] = useDebouncedValue(search, 300);
    const isValidSearch = debouncedSearch.trim().length >= MIN_SEARCH_LENGTH;
    return {
        search,
        setSearch,
        appliedSearch: isValidSearch ? debouncedSearch : undefined,
    };
};

// A live table's columns, by the name SQL reads them: the plain name, or the field id when another column shares it
const LiveTableFields: FC<{ table: string }> = ({ table }) => {
    const projectUuid = useAppSelector((state) => state.sqlRunner.projectUuid);
    const { search, setSearch, appliedSearch } = useFieldSearch();
    const {
        data: liveTables,
        isLoading,
        isSuccess,
    } = useLiveSqlTables(projectUuid);

    const fields = useMemo(() => {
        const columns =
            liveTables
                ?.find(({ name }) => name === table)
                ?.columns.map((column) => ({
                    name: column.name ?? column.fieldId,
                    type: column.type,
                })) ?? [];
        if (!appliedSearch) return columns;
        return new Fuse(columns, {
            threshold: 0.3,
            isCaseSensitive: false,
            ignoreLocation: true,
            keys: ['name'],
        })
            .search(appliedSearch)
            .map(({ item }) => item);
    }, [liveTables, table, appliedSearch]);

    return (
        <TableFieldsList
            pathPrefix={LIVE_SCHEMA}
            table={table}
            copyValue={`${LIVE_SCHEMA}.${table}`}
            fields={fields}
            isLoading={isLoading}
            isReady={isSuccess}
            search={search}
            onSearchChange={setSearch}
            highlight={appliedSearch ?? ''}
        />
    );
};

const WarehouseTableFields: FC<{
    table: string;
    schema: string | undefined;
    database: string | undefined;
}> = ({ table, schema, database }) => {
    const projectUuid = useAppSelector((state) => state.sqlRunner.projectUuid);
    const quoteChar = useAppSelector((state) => state.sqlRunner.quoteChar);
    const { search, setSearch, appliedSearch } = useFieldSearch();

    const {
        data: tableFields,
        isLoading,
        isSuccess,
    } = useTableFields({
        projectUuid,
        tableName: table,
        schema,
        search: appliedSearch,
    });

    const pathParts = [database, schema].filter(
        (part): part is string => !!part,
    );
    const quote = (part: string) => `${quoteChar}${part}${quoteChar}`;

    return (
        <TableFieldsList
            pathPrefix={pathParts.length > 0 ? pathParts.join('.') : null}
            table={table}
            copyValue={[...pathParts, table].map(quote).join('.')}
            fields={tableFields ?? []}
            isLoading={isLoading}
            isReady={isSuccess}
            search={search}
            onSearchChange={setSearch}
            highlight={appliedSearch ?? ''}
        />
    );
};

export const TableFields: FC = () => {
    const activeTable = useAppSelector((state) => state.sqlRunner.activeTable);
    const activeSchema = useAppSelector(
        (state) => state.sqlRunner.activeSchema,
    );
    const activeDatabase = useAppSelector(
        (state) => state.sqlRunner.activeDatabase,
    );

    if (!activeTable) return null;

    return isLiveTableRef({
        database: activeDatabase,
        schema: activeSchema,
    }) ? (
        <LiveTableFields table={activeTable} />
    ) : (
        <WarehouseTableFields
            table={activeTable}
            schema={activeSchema}
            database={activeDatabase}
        />
    );
};
