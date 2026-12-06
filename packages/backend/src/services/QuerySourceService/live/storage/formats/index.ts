import { CSV_FORMAT } from './csv';
import { type StorageFormat } from './format';
import { PARQUET_FORMAT } from './parquet';
import { XLSX_FORMAT } from './xlsx';

/** The formats every storage integration reads, unless it adds its own. */
export const STORAGE_FORMATS: readonly StorageFormat[] = [
    CSV_FORMAT,
    XLSX_FORMAT,
    PARQUET_FORMAT,
];
