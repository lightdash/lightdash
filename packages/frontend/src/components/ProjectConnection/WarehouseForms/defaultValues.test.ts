import { WarehouseTypes, type WarehouseCredentials } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { getSavedWarehouseFormValues } from './defaultValues';

const saved: WarehouseCredentials = {
    type: WarehouseTypes.BIGQUERY,
    project: 'project',
    dataset: 'dataset',
    timeoutSeconds: undefined,
    priority: undefined,
    retries: undefined,
    location: undefined,
    maximumBytesBilled: undefined,
};

describe('getSavedWarehouseFormValues', () => {
    it('keeps a saved BigQuery connection without a limit unlimited', () => {
        // The API response omits the key when there is no limit
        const { maximumBytesBilled, ...withoutLimit } = saved;
        expect(
            getSavedWarehouseFormValues(withoutLimit as WarehouseCredentials),
        ).toMatchObject({ maximumBytesBilled: undefined, project: 'project' });
    });

    it('keeps a saved limit', () => {
        expect(
            getSavedWarehouseFormValues({ ...saved, maximumBytesBilled: 5e10 }),
        ).toMatchObject({ maximumBytesBilled: 5e10 });
    });
});
