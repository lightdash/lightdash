import { type DimensionType } from '@lightdash/common';
import { type StorageFile } from '../system';

/** A column of a file's table: its header and the type its values read as. */
export type StorageColumn = {
    name: string;
    type: DimensionType;
};

/**
 * One table of a file: a sheet of a workbook, or the whole of a CSV. Its
 * `sheetId` is the workbook's own id for the sheet, never its name, so a
 * renamed sheet stays the same table; a file of one table uses `''`.
 */
export type StorageFileTable = {
    sheetId: string;
    /** The sheet's name; null for a file that is one table. */
    sheetName: string | null;
    columns: StorageColumn[];
    /** Values by column, in column order. */
    rows: unknown[][];
};

/** A sheet a reader can't make a table of, and why. */
export type StorageSkippedSheet = {
    sheetName: string | null;
    reason: string;
};

export type StorageFileRead = {
    tables: StorageFileTable[];
    skipped: StorageSkippedSheet[];
};

/**
 * A file format a storage source reads: which files it takes, and their
 * tables, one per sheet. Readers live next to this file.
 */
export type StorageFormat = {
    /** What people call it, as in "CSV" or "Excel workbook". */
    label: string;
    accepts: (file: Pick<StorageFile, 'name' | 'mimeType'>) => boolean;
    /**
     * The file is Parquet already: queries read it as it is, with no object
     * written. Its columns are its own, by name.
     */
    inPlace?: true;
    read: (file: StorageFile, bytes: Buffer) => Promise<StorageFileRead>;
};

/** The first format that takes a file; undefined when none does. */
export const findStorageFormat = (
    formats: readonly StorageFormat[],
    file: Pick<StorageFile, 'name' | 'mimeType'>,
): StorageFormat | undefined => formats.find((format) => format.accepts(file));
