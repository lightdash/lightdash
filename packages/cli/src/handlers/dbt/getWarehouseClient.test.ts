import {
    DimensionType,
    ForbiddenError,
    MAX_WAREHOUSE_TABLES_FIELDS_LOOKUP,
    NotFoundError,
} from '@lightdash/common';
import { lightdashApi } from './apiClient';
import { getTablesSchemas } from './getWarehouseClient';

vi.mock('./apiClient', () => ({ lightdashApi: vi.fn() }));

const ref = (table: string) => ({ database: 'db', schema: 'dev', table });
const fields = { id: DimensionType.NUMBER };

describe('getTablesSchemas', () => {
    beforeEach(() => {
        vi.mocked(lightdashApi).mockReset();
    });

    it('asks for a full batch of tables in one request and keeps missing ones as null', async () => {
        const refs = Array.from(
            { length: MAX_WAREHOUSE_TABLES_FIELDS_LOOKUP },
            (_, index) => ref(`table_${index}`),
        );
        vi.mocked(lightdashApi).mockResolvedValue(
            refs.map((_, index) => ({
                fields: index === 0 ? fields : null,
            })) as never,
        );
        const result = await getTablesSchemas('project', refs);
        expect(result).toEqual([fields, ...refs.slice(1).map(() => null)]);
        expect(lightdashApi).toHaveBeenCalledTimes(1);
    });

    it('tells the caller to ask table by table when the server has no batch lookup', async () => {
        vi.mocked(lightdashApi).mockRejectedValue(
            new NotFoundError('API endpoint not found'),
        );
        await expect(
            getTablesSchemas('project', [ref('orders')]),
        ).resolves.toBeNull();
    });

    it('treats every table as unavailable, without retrying each one, when the request is refused', async () => {
        vi.mocked(lightdashApi).mockRejectedValue(new ForbiddenError());
        await expect(
            getTablesSchemas('project', [ref('orders'), ref('customers')]),
        ).resolves.toEqual([null, null]);
        expect(lightdashApi).toHaveBeenCalledTimes(1);
    });
});
