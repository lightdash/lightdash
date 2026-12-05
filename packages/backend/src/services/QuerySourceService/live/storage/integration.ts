import { type ApiConnectorType, type ApiSourceOf } from '@lightdash/common';
import { defineLiveIntegration } from '../integration';
import { type LiveIntegrationSpec } from '../spec/types';
import {
    type LiveConnection,
    type LiveIntegration,
    type LiveModels,
} from '../types';
import { defineStorageCatalog } from './catalog';
import { type StorageFormat } from './formats/format';
import { toStorageStartingModel } from './model';
import { defineStorageQuery } from './query';
import { type StorageSelection, type StorageSystem } from './system';

/**
 * A storage integration: a vendor's files, read lazily into a copy per
 * file version. It says how to reach the vendor's files (`system`), what
 * the source covers (`selectionOf`) and which formats it reads; the
 * storage layer gives it its catalog, explores and queries.
 */
export const defineStorageIntegration = <C extends ApiConnectorType>({
    connector,
    label,
    connection,
    system,
    formats,
    selectionOf,
    models,
    spec,
}: {
    connector: C;
    label: string;
    connection: LiveConnection<C>;
    system: StorageSystem<C>;
    formats: readonly StorageFormat[];
    selectionOf: (settings: ApiSourceOf<C>) => StorageSelection;
    models: LiveModels;
    spec: LiveIntegrationSpec;
}): LiveIntegration<C> =>
    defineLiveIntegration<C, string>({
        connector,
        label,
        connection,
        catalog: defineStorageCatalog({ system, formats, selectionOf }),
        models: {
            ...models,
            startingModel: models.startingModel ?? toStorageStartingModel,
        },
        query: defineStorageQuery<C>(label),
        spec,
        storage: { system, formats },
    });
