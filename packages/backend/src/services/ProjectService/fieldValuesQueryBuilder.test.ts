import {
    ApiConnectorType,
    CustomDimensionType,
    DimensionType,
    ExploreType,
    FieldType,
    FilterOperator,
    ForbiddenError,
    NotFoundError,
    ParameterError,
    type Account,
    type AndFilterGroup,
    type Explore,
} from '@lightdash/common';
import {
    getCustomDimensionFieldValuesMetricQuery,
    getFieldValuesMetricQuery,
    matchLiveFieldValues,
} from './fieldValuesQueryBuilder';
import { validExplore } from './ProjectService.mock';

const mockAccount = {
    authentication: { type: 'session', source: 'src' },
    organization: { organizationUuid: 'org-uuid' },
    user: {
        id: 'user-uuid',
        type: 'registered',
        userUuid: 'user-uuid',
        email: 'user@example.com',
        firstName: 'Test',
        lastName: 'User',
        role: 'member',
    },
    isAnonymousUser: () => false,
    isServiceAccount: () => false,
} as unknown as Account;

const exploreWithLabelDimension = (labelDimension: string): Explore => ({
    ...validExplore,
    tables: {
        ...validExplore.tables,
        a: {
            ...validExplore.tables.a,
            dimensions: {
                ...validExplore.tables.a.dimensions,
                dim1: {
                    ...validExplore.tables.a.dimensions.dim1,
                    filterAutocomplete: {
                        fetchFromWarehouse: true,
                        labelDimension,
                    },
                },
                label_dim: {
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    name: 'label_dim',
                    label: 'label_dim',
                    table: 'a',
                    tableLabel: '',
                    sql: '',
                    hidden: false,
                    compiledSql: '',
                    tablesReferences: ['a'],
                },
            },
        },
    },
});

const exploreWithFilterAutocomplete = (
    filterAutocomplete: NonNullable<
        Explore['tables'][string]['dimensions'][string]['filterAutocomplete']
    >,
): Explore => ({
    ...validExplore,
    tables: {
        ...validExplore.tables,
        a: {
            ...validExplore.tables.a,
            dimensions: {
                ...validExplore.tables.a.dimensions,
                dim1: {
                    ...validExplore.tables.a.dimensions.dim1,
                    filterAutocomplete,
                },
            },
        },
    },
});

const lookupExplore: Explore = {
    ...validExplore,
    name: 'lookup',
    baseTable: 'lookup',
    joinedTables: [],
    tables: {
        lookup: {
            ...validExplore.tables.a,
            name: 'lookup',
            dimensions: {
                code: {
                    ...validExplore.tables.a.dimensions.dim1,
                    name: 'code',
                    table: 'lookup',
                    tablesReferences: ['lookup'],
                },
                name: {
                    ...validExplore.tables.a.dimensions.dim1,
                    name: 'name',
                    table: 'lookup',
                    tablesReferences: ['lookup'],
                },
            },
            metrics: {},
        },
    },
};

const mockExploreResolver = {
    findExploreByTableName: vi.fn(),
    findJoinAliasExplore: vi.fn(),
    findExploreContainingTable: vi.fn(),
};

describe('getFieldValuesMetricQuery', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockExploreResolver.findExploreByTableName.mockResolvedValue(
            validExplore,
        );
        mockExploreResolver.findJoinAliasExplore.mockResolvedValue(undefined);
        mockExploreResolver.findExploreContainingTable.mockResolvedValue(
            undefined,
        );
    });

    test('builds a MetricQuery with correct structure', async () => {
        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: 'test',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(result.metricQuery.exploreName).toBe(validExplore.name);
        expect(result.metricQuery.dimensions).toEqual(['a_dim1']);
        expect(result.metricQuery.metrics).toEqual([]);
        expect(result.metricQuery.limit).toBe(10);
        expect(result.metricQuery.sorts).toEqual([
            { fieldId: 'a_dim1', descending: false },
        ]);

        const dims = result.metricQuery.filters?.dimensions;
        const filterRules = dims && 'and' in dims ? dims.and : [];
        expect(filterRules).toHaveLength(2);
        expect(filterRules?.[0]).toMatchObject({
            operator: FilterOperator.INCLUDE,
            values: ['test'],
            target: { fieldId: 'a_dim1' },
            caseSensitive: false,
        });
        expect(filterRules?.[1]).toMatchObject({
            operator: FilterOperator.NOT_NULL,
            values: [],
            target: { fieldId: 'a_dim1' },
        });
    });

    test('authorizes the resolved Explore before resolving the requested field', async () => {
        const authorizeInitialExplore = vi.fn(() => {
            throw new Error('not authorized');
        });

        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'a',
                initialFieldId: 'a_missing',
                search: '',
                limit: 10,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
                authorizeInitialExplore,
            }),
        ).rejects.toThrow('not authorized');

        expect(authorizeInitialExplore).toHaveBeenCalledWith(validExplore);
    });

    test('returns null staticResults when warehouse fetching is on', async () => {
        const { staticResults } = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: 'test',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(staticResults).toBeNull();
    });

    test('returns matching curated values as staticResults when warehouse fetching is off', async () => {
        mockExploreResolver.findExploreByTableName.mockResolvedValue(
            exploreWithFilterAutocomplete({
                fetchFromWarehouse: false,
                values: [
                    { value: 'active', label: 'Active customer' },
                    { value: 'trial' },
                    { value: 'churned' },
                ],
            }),
        );

        const { staticResults } = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: 'act',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(staticResults).toEqual([
            { value: 'active', label: 'Active customer' },
        ]);
    });

    test('returns empty staticResults when warehouse fetching is off and no values are curated', async () => {
        mockExploreResolver.findExploreByTableName.mockResolvedValue(
            exploreWithFilterAutocomplete({ fetchFromWarehouse: false }),
        );

        const { staticResults } = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: 'anything',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(staticResults).toEqual([]);
    });

    test('includes compatible filters from input', async () => {
        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: '',
            limit: 50,
            maxLimit: 5000,
            filters: {
                id: 'filter-group',
                and: [
                    {
                        id: 'valid-filter',
                        operator: FilterOperator.EQUALS,
                        values: ['foo'],
                        target: { fieldId: 'a_dim1' },
                    },
                    {
                        id: 'invalid-filter',
                        operator: FilterOperator.EQUALS,
                        values: ['bar'],
                        target: { fieldId: 'nonexistent_field' },
                    },
                ],
            },
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        const dims = result.metricQuery.filters?.dimensions;
        const filterRules = dims && 'and' in dims ? dims.and : [];
        // 2 autocomplete filters + 1 compatible filter (nonexistent_field is excluded)
        expect(filterRules).toHaveLength(3);
    });

    test('fetches values from the configured dimension and ignores cascading filters', async () => {
        const sourceExplore = exploreWithFilterAutocomplete({
            fetchFromWarehouse: true,
            optionsFromDimension: {
                model: 'lookup',
                dimension: 'code',
                labelDimension: 'name',
            },
        });
        mockExploreResolver.findExploreByTableName.mockImplementation(
            async (_projectUuid: string, table: string) =>
                table === 'lookup' ? lookupExplore : sourceExplore,
        );

        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: 'AA',
            limit: 10,
            maxLimit: 5000,
            filters: {
                id: 'filter-group',
                and: [
                    {
                        id: 'cascading-filter',
                        operator: FilterOperator.EQUALS,
                        values: ['foo'],
                        target: { fieldId: 'a_dim1' },
                    },
                ],
            },
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(result.explore).toBe(lookupExplore);
        expect(result.fieldId).toBe('lookup_code');
        expect(result.labelFieldId).toBe('lookup_name');
        expect(result.metricQuery).toMatchObject({
            exploreName: 'lookup',
            dimensions: ['lookup_code', 'lookup_name'],
            sorts: [{ fieldId: 'lookup_name', descending: false }],
        });
        const dimensions = result.metricQuery.filters?.dimensions;
        const filterRules =
            dimensions && 'and' in dimensions ? dimensions.and : [];
        expect(filterRules).toHaveLength(2);
        expect(filterRules).not.toContainEqual(
            expect.objectContaining({ id: 'cascading-filter' }),
        );
    });

    test('resolves the options dimension against the explore base table', async () => {
        const sourceExplore = exploreWithFilterAutocomplete({
            fetchFromWarehouse: true,
            optionsFromDimension: {
                model: 'airlines_explore',
                dimension: 'code',
            },
        });
        // An explore built with `meta.explores` is named differently to the
        // model it is built on.
        const customNameExplore: Explore = {
            ...lookupExplore,
            name: 'airlines_explore',
            baseTable: 'dim_airlines',
            tables: {
                dim_airlines: {
                    ...lookupExplore.tables.lookup,
                    name: 'dim_airlines',
                    dimensions: {
                        code: {
                            ...lookupExplore.tables.lookup.dimensions.code,
                            table: 'dim_airlines',
                            tablesReferences: ['dim_airlines'],
                        },
                    },
                },
            },
        };
        mockExploreResolver.findExploreByTableName.mockImplementation(
            async (_projectUuid: string, table: string) =>
                table === 'airlines_explore'
                    ? customNameExplore
                    : sourceExplore,
        );

        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: 'AA',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(result.fieldId).toBe('dim_airlines_code');
        expect(result.metricQuery.dimensions).toEqual(['dim_airlines_code']);
    });

    test('falls back to the join alias explore for the options model', async () => {
        const sourceExplore = exploreWithFilterAutocomplete({
            fetchFromWarehouse: true,
            optionsFromDimension: { model: 'lookup_alias', dimension: 'code' },
        });
        mockExploreResolver.findExploreByTableName.mockImplementation(
            async (_projectUuid: string, table: string) =>
                table === 'lookup_alias' ? undefined : sourceExplore,
        );
        mockExploreResolver.findJoinAliasExplore.mockResolvedValue(
            lookupExplore,
        );

        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: 'AA',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(result.explore).toBe(lookupExplore);
        expect(result.fieldId).toBe('lookup_code');
    });

    test('throws an actionable error when the options model has no explore', async () => {
        const sourceExplore = exploreWithFilterAutocomplete({
            fetchFromWarehouse: true,
            optionsFromDimension: { model: 'hidden_model', dimension: 'code' },
        });
        mockExploreResolver.findExploreByTableName.mockImplementation(
            async (_projectUuid: string, table: string) =>
                table === 'hidden_model' ? undefined : sourceExplore,
        );

        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'a',
                initialFieldId: 'a_dim1',
                search: 'AA',
                limit: 10,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(
            /a_dim1 reads options from model 'hidden_model', which has no explore/,
        );
    });

    test('throws when the options dimension does not exist in the source explore', async () => {
        const sourceExplore = exploreWithFilterAutocomplete({
            fetchFromWarehouse: true,
            optionsFromDimension: { model: 'lookup', dimension: 'missing' },
        });
        mockExploreResolver.findExploreByTableName.mockImplementation(
            async (_projectUuid: string, table: string) =>
                table === 'lookup' ? lookupExplore : sourceExplore,
        );

        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'a',
                initialFieldId: 'a_dim1',
                search: 'AA',
                limit: 10,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(
            "Filter autocomplete options source 'lookup.missing' does not exist",
        );
    });

    test('serves curated values without resolving the options model', async () => {
        const sourceExplore = exploreWithFilterAutocomplete({
            fetchFromWarehouse: false,
            values: [{ value: 'AAL' }, { value: 'DAL' }],
            optionsFromDimension: { model: 'lookup', dimension: 'code' },
        });
        mockExploreResolver.findExploreByTableName.mockImplementation(
            async (_projectUuid: string, table: string) =>
                table === 'lookup' ? undefined : sourceExplore,
        );

        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: 'AA',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(result.staticResults).toEqual([{ value: 'AAL' }]);
        expect(result.fieldId).toBe('a_dim1');
        expect(
            mockExploreResolver.findExploreByTableName,
        ).not.toHaveBeenCalledWith('project-uuid', 'lookup');
    });

    test('ignores the base label dimension when options come from another model', async () => {
        const sourceExplore = exploreWithFilterAutocomplete({
            fetchFromWarehouse: true,
            labelDimension: 'label_dim',
            optionsFromDimension: { model: 'lookup', dimension: 'code' },
        });
        mockExploreResolver.findExploreByTableName.mockImplementation(
            async (_projectUuid: string, table: string) =>
                table === 'lookup' ? lookupExplore : sourceExplore,
        );

        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: 'AA',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(result.labelFieldId).toBeNull();
        expect(result.metricQuery.dimensions).toEqual(['lookup_code']);
    });

    test('falls back to join alias explore when table not found', async () => {
        mockExploreResolver.findExploreByTableName.mockResolvedValue(undefined);
        mockExploreResolver.findJoinAliasExplore.mockResolvedValue(
            validExplore,
        );

        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'alias_table',
            initialFieldId: 'alias_table_dim1',
            search: '',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(mockExploreResolver.findJoinAliasExplore).toHaveBeenCalledWith(
            'project-uuid',
            'alias_table',
        );
        // fieldId should be remapped from alias_table to base table
        expect(result.fieldId).toBe('a_dim1');
    });

    test('keeps cascading filters targeting join-alias fields when the aliased explore is resolved', async () => {
        // Regression: the value field is remapped from the join alias to the
        // aliased explore's base table, but sibling dashboard filters keep the
        // alias prefix and are dropped as "not in explore", so the dropdown
        // never narrows.
        const exploreWithSiblingDimension: Explore = {
            ...validExplore,
            tables: {
                ...validExplore.tables,
                a: {
                    ...validExplore.tables.a,
                    dimensions: {
                        ...validExplore.tables.a.dimensions,
                        dim2: {
                            ...validExplore.tables.a.dimensions.dim1,
                            name: 'dim2',
                            label: 'dim2',
                        },
                    },
                },
            },
        };
        mockExploreResolver.findExploreByTableName.mockResolvedValue(undefined);
        mockExploreResolver.findJoinAliasExplore.mockResolvedValue(
            exploreWithSiblingDimension,
        );

        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'alias_table',
            initialFieldId: 'alias_table_dim1',
            search: '',
            limit: 10,
            maxLimit: 5000,
            filters: {
                id: 'filter-group',
                and: [
                    {
                        id: 'sibling-filter',
                        operator: FilterOperator.EQUALS,
                        values: ['foo'],
                        target: { fieldId: 'alias_table_dim2' },
                    },
                ],
            },
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(result.fieldId).toBe('a_dim1');
        const dims = result.metricQuery.filters?.dimensions;
        const filterRules = dims && 'and' in dims ? dims.and : [];
        // 2 autocomplete filters + the remapped sibling filter
        expect(filterRules).toHaveLength(3);
        expect(filterRules[2]).toMatchObject({
            operator: FilterOperator.EQUALS,
            values: ['foo'],
            target: { fieldId: 'a_dim2' },
        });
    });

    test('falls back to an explore containing a joined-only table', async () => {
        mockExploreResolver.findExploreByTableName.mockResolvedValue(undefined);
        mockExploreResolver.findJoinAliasExplore.mockResolvedValue(undefined);
        mockExploreResolver.findExploreContainingTable.mockResolvedValue(
            validExplore,
        );

        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'b',
            initialFieldId: 'b_dim1',
            search: '',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(
            mockExploreResolver.findExploreContainingTable,
        ).toHaveBeenCalledWith('project-uuid', 'b');
        expect(result.explore).toBe(validExplore);
        expect(result.fieldId).toBe('b_dim1');
        expect(result.metricQuery.exploreName).toBe(validExplore.name);
        expect(result.metricQuery.dimensions).toEqual(['b_dim1']);
    });

    test('throws NotFoundError when explore not found', async () => {
        mockExploreResolver.findExploreByTableName.mockResolvedValue(undefined);
        mockExploreResolver.findJoinAliasExplore.mockResolvedValue(undefined);

        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'nonexistent',
                initialFieldId: 'nonexistent_dim',
                search: '',
                limit: 10,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(NotFoundError);
    });

    test('throws NotFoundError when field not found in explore', async () => {
        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'a',
                initialFieldId: 'a_nonexistent',
                search: '',
                limit: 10,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(NotFoundError);
    });

    test('throws ParameterError when field is a metric', async () => {
        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'a',
                initialFieldId: 'a_met1',
                search: '',
                limit: 10,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(ParameterError);
    });

    test('throws ParameterError when limit exceeds max', async () => {
        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'a',
                initialFieldId: 'a_dim1',
                search: '',
                limit: 10000,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(ParameterError);
    });

    test('throws ParameterError when limit contains SQL tokens at runtime', async () => {
        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'a',
                initialFieldId: 'a_dim1',
                search: '',
                limit: '1 OFFSET 1',
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow('Query limit must be a non-negative integer');
    });

    test('throws ParameterError when table is empty string', async () => {
        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: '',
                initialFieldId: 'a_dim1',
                search: '',
                limit: 10,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(ParameterError);
    });

    test('throws ParameterError when table is undefined at runtime', async () => {
        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: undefined as unknown as string,
                initialFieldId: 'a_dim1',
                search: '',
                limit: 10,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(ParameterError);
    });

    test('adds label dimension as a second column and searches/sorts by it', async () => {
        mockExploreResolver.findExploreByTableName.mockResolvedValue(
            exploreWithLabelDimension('label_dim'),
        );

        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: 'test',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(result.metricQuery.dimensions).toEqual([
            'a_dim1',
            'a_label_dim',
        ]);
        expect(result.metricQuery.sorts).toEqual([
            { fieldId: 'a_label_dim', descending: false },
        ]);
        expect(result.labelFieldId).toBe('a_label_dim');

        const dims = result.metricQuery.filters?.dimensions;
        const filterRules = dims && 'and' in dims ? dims.and : [];
        const searchGroup = filterRules?.[0];
        const orRules =
            searchGroup && 'or' in searchGroup ? searchGroup.or : [];
        expect(orRules).toMatchObject([
            {
                operator: FilterOperator.INCLUDE,
                values: ['test'],
                target: { fieldId: 'a_label_dim' },
            },
            {
                operator: FilterOperator.INCLUDE,
                values: ['test'],
                target: { fieldId: 'a_dim1' },
            },
        ]);
        expect(filterRules?.[1]).toMatchObject({
            operator: FilterOperator.NOT_NULL,
            target: { fieldId: 'a_dim1' },
        });
    });

    test('ignores label dimension that references the value field itself', async () => {
        mockExploreResolver.findExploreByTableName.mockResolvedValue(
            exploreWithLabelDimension('dim1'),
        );

        const result = await getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search: '',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });

        expect(result.labelFieldId).toBeNull();
        expect(result.metricQuery.dimensions).toEqual(['a_dim1']);
    });

    test('throws NotFoundError when label dimension does not exist', async () => {
        mockExploreResolver.findExploreByTableName.mockResolvedValue(
            exploreWithLabelDimension('missing_dim'),
        );

        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'a',
                initialFieldId: 'a_dim1',
                search: '',
                limit: 10,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(NotFoundError);
    });

    test('throws ParameterError when label dimension is a metric', async () => {
        mockExploreResolver.findExploreByTableName.mockResolvedValue(
            exploreWithLabelDimension('met1'),
        );

        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'a',
                initialFieldId: 'a_dim1',
                search: '',
                limit: 10,
                maxLimit: 5000,
                filters: undefined,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(ParameterError);
    });

    describe('user attribute visibility', () => {
        const defaultArgs = {
            projectUuid: 'project-uuid',
            search: '',
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        };

        const exploreWithGatedJoinedTable: Explore = {
            ...validExplore,
            tables: {
                ...validExplore.tables,
                b: {
                    ...validExplore.tables.b,
                    requiredAttributes: { is_admin: 'true' },
                },
            },
        };

        const exploreWithGatedBaseTable: Explore = {
            ...validExplore,
            tables: {
                ...validExplore.tables,
                a: {
                    ...validExplore.tables.a,
                    requiredAttributes: { is_admin: 'true' },
                },
            },
        };

        const exploreWithGatedDimension: Explore = {
            ...validExplore,
            tables: {
                ...validExplore.tables,
                a: {
                    ...validExplore.tables.a,
                    dimensions: {
                        ...validExplore.tables.a.dimensions,
                        dim1: {
                            ...validExplore.tables.a.dimensions.dim1,
                            requiredAttributes: { is_admin: 'true' },
                        },
                    },
                },
            },
        };

        test('throws ForbiddenError when the field is on a joined table gated by missing attributes', async () => {
            mockExploreResolver.findExploreByTableName.mockResolvedValue(
                undefined,
            );
            mockExploreResolver.findExploreContainingTable.mockResolvedValue(
                exploreWithGatedJoinedTable,
            );

            await expect(
                getFieldValuesMetricQuery({
                    account: mockAccount,
                    ...defaultArgs,
                    table: 'b',
                    initialFieldId: 'b_dim1',
                    userAttributes: {},
                }),
            ).rejects.toThrow(ForbiddenError);
        });

        test('allows the field on a gated joined table when the user has the attribute', async () => {
            mockExploreResolver.findExploreByTableName.mockResolvedValue(
                undefined,
            );
            mockExploreResolver.findExploreContainingTable.mockResolvedValue(
                exploreWithGatedJoinedTable,
            );

            const result = await getFieldValuesMetricQuery({
                account: mockAccount,
                ...defaultArgs,
                table: 'b',
                initialFieldId: 'b_dim1',
                userAttributes: { is_admin: ['true'] },
            });

            expect(result.fieldId).toBe('b_dim1');
        });

        test('throws ForbiddenError when the base table is gated by missing attributes', async () => {
            mockExploreResolver.findExploreByTableName.mockResolvedValue(
                exploreWithGatedBaseTable,
            );

            await expect(
                getFieldValuesMetricQuery({
                    account: mockAccount,
                    ...defaultArgs,
                    table: 'a',
                    initialFieldId: 'a_dim1',
                    userAttributes: {},
                }),
            ).rejects.toThrow(ForbiddenError);
        });

        test('throws ForbiddenError when the dimension itself is gated by missing attributes', async () => {
            mockExploreResolver.findExploreByTableName.mockResolvedValue(
                exploreWithGatedDimension,
            );

            await expect(
                getFieldValuesMetricQuery({
                    account: mockAccount,
                    ...defaultArgs,
                    table: 'a',
                    initialFieldId: 'a_dim1',
                    userAttributes: {},
                }),
            ).rejects.toThrow(ForbiddenError);
        });

        test('throws ForbiddenError for a gated dimension even when it serves curated values', async () => {
            const gatedWithCuratedValues: Explore = {
                ...exploreWithGatedDimension,
                tables: {
                    ...exploreWithGatedDimension.tables,
                    a: {
                        ...exploreWithGatedDimension.tables.a,
                        dimensions: {
                            dim1: {
                                ...exploreWithGatedDimension.tables.a.dimensions
                                    .dim1,
                                filterAutocomplete: {
                                    fetchFromWarehouse: false,
                                    values: [{ value: 'secret' }],
                                },
                            },
                        },
                    },
                },
            };
            mockExploreResolver.findExploreByTableName.mockResolvedValue(
                gatedWithCuratedValues,
            );

            await expect(
                getFieldValuesMetricQuery({
                    account: mockAccount,
                    ...defaultArgs,
                    table: 'a',
                    initialFieldId: 'a_dim1',
                    userAttributes: {},
                }),
            ).rejects.toThrow(ForbiddenError);
        });

        test('throws ForbiddenError when the label dimension is gated by missing attributes', async () => {
            const gatedLabelExplore = exploreWithLabelDimension('label_dim');
            const gatedLabel: Explore = {
                ...gatedLabelExplore,
                tables: {
                    ...gatedLabelExplore.tables,
                    a: {
                        ...gatedLabelExplore.tables.a,
                        dimensions: {
                            ...gatedLabelExplore.tables.a.dimensions,
                            label_dim: {
                                ...gatedLabelExplore.tables.a.dimensions
                                    .label_dim,
                                requiredAttributes: { is_admin: 'true' },
                            },
                        },
                    },
                },
            };
            mockExploreResolver.findExploreByTableName.mockResolvedValue(
                gatedLabel,
            );

            await expect(
                getFieldValuesMetricQuery({
                    account: mockAccount,
                    ...defaultArgs,
                    table: 'a',
                    initialFieldId: 'a_dim1',
                    userAttributes: {},
                }),
            ).rejects.toThrow(ForbiddenError);
        });

        test('throws ForbiddenError when the options source explore is gated by missing attributes', async () => {
            const sourceExplore = exploreWithFilterAutocomplete({
                fetchFromWarehouse: true,
                optionsFromDimension: { model: 'lookup', dimension: 'code' },
            });
            const gatedLookupExplore: Explore = {
                ...lookupExplore,
                tables: {
                    lookup: {
                        ...lookupExplore.tables.lookup,
                        requiredAttributes: { is_admin: 'true' },
                    },
                },
            };
            mockExploreResolver.findExploreByTableName.mockImplementation(
                async (_projectUuid: string, table: string) =>
                    table === 'lookup' ? gatedLookupExplore : sourceExplore,
            );

            await expect(
                getFieldValuesMetricQuery({
                    account: mockAccount,
                    ...defaultArgs,
                    table: 'a',
                    initialFieldId: 'a_dim1',
                    userAttributes: {},
                }),
            ).rejects.toThrow(ForbiddenError);
        });

        test('throws ForbiddenError when the options source dimension is gated by missing attributes', async () => {
            const sourceExplore = exploreWithFilterAutocomplete({
                fetchFromWarehouse: true,
                optionsFromDimension: { model: 'lookup', dimension: 'code' },
            });
            const gatedLookupDimension: Explore = {
                ...lookupExplore,
                tables: {
                    lookup: {
                        ...lookupExplore.tables.lookup,
                        dimensions: {
                            ...lookupExplore.tables.lookup.dimensions,
                            code: {
                                ...lookupExplore.tables.lookup.dimensions.code,
                                requiredAttributes: { is_admin: 'true' },
                            },
                        },
                    },
                },
            };
            mockExploreResolver.findExploreByTableName.mockImplementation(
                async (_projectUuid: string, table: string) =>
                    table === 'lookup' ? gatedLookupDimension : sourceExplore,
            );

            await expect(
                getFieldValuesMetricQuery({
                    account: mockAccount,
                    ...defaultArgs,
                    table: 'a',
                    initialFieldId: 'a_dim1',
                    userAttributes: {},
                }),
            ).rejects.toThrow(ForbiddenError);
        });
    });

    test('throws ParameterError when filters is truthy but missing .and', async () => {
        await expect(
            getFieldValuesMetricQuery({
                account: mockAccount,
                projectUuid: 'project-uuid',
                table: 'a',
                initialFieldId: 'a_dim1',
                search: '',
                limit: 10,
                maxLimit: 5000,
                filters: { id: 'bad-filter' } as unknown as AndFilterGroup,
                exploreResolver: mockExploreResolver,
                userAttributes: {},
            }),
        ).rejects.toThrow(ParameterError);
    });
});

describe('getFieldValuesMetricQuery on a live source', () => {
    const liveExplore = (operators: FilterOperator[]): Explore => ({
        ...validExplore,
        type: ExploreType.API_SOURCE,
        apiSource: {
            connectionUuid: 'connection-uuid',
            integration: ApiConnectorType.HUBSPOT,
            baseVersion: 1,
            filterGroups: { or: false, nested: false },
            maxDimensions: null,
            maxMetrics: null,
            dateRange: null,
            fields: {
                a_dim1: { apiName: 'dealstage', filterOperators: operators },
            },
            incompatible: [],
        },
    });

    const build = async (explore: Explore, search: string) => {
        mockExploreResolver.findExploreByTableName.mockResolvedValue(explore);
        mockExploreResolver.findJoinAliasExplore.mockResolvedValue(undefined);
        mockExploreResolver.findExploreContainingTable.mockResolvedValue(
            undefined,
        );
        return getFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            table: 'a',
            initialFieldId: 'a_dim1',
            search,
            limit: 10,
            maxLimit: 5000,
            filters: undefined,
            exploreResolver: mockExploreResolver,
            userAttributes: {},
        });
    };

    const filterRules = (result: Awaited<ReturnType<typeof build>>) => {
        const dims = result.metricQuery.filters?.dimensions;
        return dims && 'and' in dims ? dims.and : [];
    };

    test('searches with "contains" where the field takes it, without "is not null"', async () => {
        const result = await build(
            liveExplore([FilterOperator.EQUALS, FilterOperator.INCLUDE]),
            'sign',
        );

        expect(filterRules(result)).toEqual([
            expect.objectContaining({
                operator: FilterOperator.INCLUDE,
                values: ['sign'],
            }),
        ]);
        expect(result.liveMatch).toEqual({
            search: '',
            valueFieldId: 'a_dim1',
            searchFieldIds: ['a_dim1'],
            sortFieldId: 'a_dim1',
            limit: 10,
        });
    });

    test('reads one unsorted page and matches it here where the field takes only "equals"', async () => {
        const result = await build(
            liveExplore([FilterOperator.EQUALS]),
            'sign',
        );

        expect(filterRules(result)).toEqual([]);
        // One page of HubSpot's search, sorted after de-duplicating
        expect(result.metricQuery.limit).toBe(200);
        expect(result.metricQuery.sorts).toEqual([]);
        expect(result.liveMatch).toMatchObject({ search: 'sign', limit: 10 });
    });

    test('sends no filter for an empty search', async () => {
        const result = await build(liveExplore([FilterOperator.INCLUDE]), '');

        expect(filterRules(result)).toEqual([]);
    });

    test('keeps "contains", "is not null" and the sort for a warehouse explore', async () => {
        const result = await build(validExplore, 'sign');

        expect(
            filterRules(result).map(
                (rule) => 'operator' in rule && rule.operator,
            ),
        ).toEqual([FilterOperator.INCLUDE, FilterOperator.NOT_NULL]);
        expect(result.metricQuery.limit).toBe(10);
        expect(result.metricQuery.sorts).toHaveLength(1);
        expect(result.liveMatch).toBeNull();
    });
});

describe('matchLiveFieldValues', () => {
    const rows = [
        { a_dim1: 'signup', a_label: 'Sign up' },
        { a_dim1: null, a_label: 'Signed' },
        { a_dim1: 'plan', a_label: 'Signature plan' },
        { a_dim1: 'signup', a_label: 'Sign up' },
        { a_dim1: 'login', a_label: null },
    ];
    const match = {
        valueFieldId: 'a_dim1',
        searchFieldIds: ['a_label', 'a_dim1'],
        sortFieldId: 'a_label',
    };

    test('keeps distinct values matching the search on the value or its label, sorted, up to the limit', () => {
        expect(
            matchLiveFieldValues(rows, { ...match, search: 'SIGN', limit: 10 }),
        ).toEqual([rows[0], rows[2]]);
        expect(
            matchLiveFieldValues(rows, { ...match, search: 'sign', limit: 1 }),
        ).toEqual([rows[0]]);
    });

    test('drops rows without a value when the integration searched', () => {
        expect(
            matchLiveFieldValues(rows, { ...match, search: '', limit: 10 }),
        ).toEqual([rows[4], rows[0], rows[2]]);
    });

    test('sorts numbers in number order and a value without a label by its value', () => {
        const numbers = [{ n: 10 }, { n: 9 }, { n: '100' }, { n: '20' }];
        expect(
            matchLiveFieldValues(numbers, {
                search: '',
                valueFieldId: 'n',
                searchFieldIds: ['n'],
                sortFieldId: 'n',
                limit: 10,
            }).map(({ n }) => n),
        ).toEqual([9, 10, '20', '100']);
    });
});

describe('getCustomDimensionFieldValuesMetricQuery', () => {
    const build = (
        table: string,
        {
            sql = `\${${table}.dim1}`,
            dimensionType = DimensionType.STRING,
            explore = validExplore,
            userAttributes = {},
        }: {
            sql?: string;
            dimensionType?: DimensionType;
            explore?: Explore;
            userAttributes?: Record<string, string[]>;
        } = {},
    ) =>
        getCustomDimensionFieldValuesMetricQuery({
            account: mockAccount,
            projectUuid: 'project-uuid',
            exploreName: validExplore.name,
            customDimension: {
                id: `${table}_tier`,
                name: 'tier',
                table,
                type: CustomDimensionType.SQL,
                sql,
                dimensionType,
            },
            search: 'x',
            limit: 10,
            maxLimit: 100,
            filters: {
                id: 'f',
                and: [
                    {
                        id: 'visible',
                        target: { fieldId: 'a_dim1' },
                        operator: FilterOperator.EQUALS,
                        values: ['1'],
                    },
                    {
                        id: 'unknown',
                        target: { fieldId: 'z_hidden' },
                        operator: FilterOperator.EQUALS,
                        values: ['1'],
                    },
                ],
            },
            exploreResolver: {
                findExploreByTableName: vi.fn(async () => explore),
            },
            userAttributes,
        });

    const exploreWithGatedB: Explore = {
        ...validExplore,
        tables: {
            ...validExplore.tables,
            b: {
                ...validExplore.tables.b,
                dimensions: {
                    dim1: {
                        ...validExplore.tables.b.dimensions.dim1,
                        requiredAttributes: { is_admin: 'true' },
                    },
                },
            },
        },
    };

    test('queries the custom dimension with visible sibling filters', async () => {
        const { metricQuery } = await build('a');
        expect(metricQuery.dimensions).toEqual(['a_tier']);
        expect(metricQuery.customDimensions).toHaveLength(1);
        expect(metricQuery.filters.dimensions).toMatchObject({
            and: [{}, {}, { id: 'visible' }],
        });
    });

    test('refuses a custom dimension on a table missing from the explore', async () => {
        await expect(build('not_in_explore')).rejects.toThrow(ForbiddenError);
    });

    test('refuses SQL that reads a dimension the user attributes hide', async () => {
        await expect(
            build('a', { sql: '${b.dim1}', explore: exploreWithGatedB }),
        ).rejects.toThrow(ForbiddenError);
    });

    test('allows SQL that reads a gated dimension when attributes match', async () => {
        const { explore } = await build('a', {
            sql: '${b.dim1}',
            explore: exploreWithGatedB,
            userAttributes: { is_admin: ['true'] },
        });
        expect(explore.tables.b.dimensions.dim1).toBeDefined();
    });

    test('returns the attribute-filtered explore for compilation', async () => {
        const { explore } = await build('a', { explore: exploreWithGatedB });
        expect(explore.tables.b?.dimensions.dim1).toBeUndefined();
    });

    test('refuses a non-string custom dimension', async () => {
        await expect(
            build('a', { dimensionType: DimensionType.NUMBER }),
        ).rejects.toThrow(ParameterError);
    });
});
