import { type ReactNode } from 'react';
import { type DbtEdit } from './FieldCode';
import { type ViewModel } from './useSemanticStudio';

export const selectedExploreId = (view: ViewModel) =>
    view.selected?.type === 'explore' || view.selected?.type === 'field'
        ? view.selected.exploreId
        : null;

/** Where a model's code is: the model, and its file's path where the project is a repository. */
export type FilesTarget = {
    model: string;
    path: string | null;
    /** The field to land on in the file; null for the file's top. */
    field: string | null;
};

/** The code beside a model: which kind of file is open, kept while you move between models. */
export type CodeBeside = {
    /** `sql` or `yml`; null when no code is open. */
    extension: string | null;
    onChange: (extension: string | null) => void;
    /** Draws the real editor for a file; null where the project has no files to show. */
    render: ((target: FilesTarget) => ReactNode) | null;
    /** The code takes the whole workspace, list and sidebar included, as its own view. */
    isWide: boolean;
    /** Goes to the code view on a file; null where the project has no files to show. */
    open: ((target: FilesTarget) => void) | null;
    /** Reads and saves a repository file from the model page; null on a project that keeps its YAML in the app. */
    dbt: DbtEdit | null;
    readOnlyReason: string | null;
};

export const extensionOf = (name: string) => name.split('.').pop() ?? '';
