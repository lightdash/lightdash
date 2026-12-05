import { createContext, useContext } from 'react';

type CompilationRowsContextValue = {
    openedLogIds: ReadonlySet<string>;
    toggleLog: (logId: string) => void;
    hasRowsWithSources: boolean;
};

export const CompilationRowsContext =
    createContext<CompilationRowsContextValue>({
        openedLogIds: new Set(),
        toggleLog: () => {},
        hasRowsWithSources: false,
    });

export const useCompilationRows = () => useContext(CompilationRowsContext);
