import {
    DashboardTileTypes,
    DimensionType,
    FilterOperator,
    type DashboardFieldTarget,
    type DashboardFilterableField,
    type DashboardFilterRule,
    type DashboardTab,
    type DashboardTile,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    applyFieldToAllTiles,
    getDefaultTileField,
    getEffectiveTabUuid,
    getFieldCount,
    getFieldScope,
    getFilterChips,
    getFilterFields,
    getFilterRows,
    getMissingTileFieldId,
    getTabCounts,
    getTabCountsForField,
    getTileField,
    getTileRowKey,
    getTilesOnTab,
    isSqlColumnRow,
    isTargetOnRow,
    isTileFieldKnown,
    isTileInRow,
    canTileTakeFilter,
    removeField,
    removeFieldFromAll,
    setTileField,
    toSqlColumnTarget,
    withoutDefaultTileTargets,
    type SqlColumnsByTile,
} from './peers';

const field = (table: string, name: string) =>
    ({ table, name }) as DashboardFilterableField;

const tile = (uuid: string, tabUuid: string) =>
    ({
        uuid,
        tabUuid,
        type: DashboardTileTypes.SAVED_CHART,
    }) as DashboardTile;

const ORDERS: DashboardFieldTarget = {
    fieldId: 'orders_status',
    tableName: 'orders',
};
const PAYMENTS: DashboardFieldTarget = {
    fieldId: 'payments_status',
    tableName: 'payments',
};

// a: orders only, b: both fields, c: payments only, d: neither, e: not a chart
const tiles = [
    tile('a', 't1'),
    tile('b', 't1'),
    tile('c', 't2'),
    tile('d', 't2'),
    tile('e', 't2'),
];
const [a, b, c, d] = tiles;
const fieldsByTile: Record<string, DashboardFilterableField[]> = {
    a: [field('orders', 'status')],
    b: [field('orders', 'status'), field('payments', 'status')],
    c: [field('payments', 'status')],
    d: [field('customers', 'name')],
};
const tabs = [
    { uuid: 't1', name: 'One', order: 0 },
    { uuid: 't2', name: 'Two', order: 1 },
] as DashboardTab[];

const rule = (
    tileTargets?: DashboardFilterRule['tileTargets'],
): DashboardFilterRule => ({
    id: 'f1',
    label: undefined,
    operator: FilterOperator.EQUALS,
    target: ORDERS,
    values: [],
    ...(tileTargets ? { tileTargets } : {}),
});

describe('peers', () => {
    it('drops only the field entries that say what the tile does by default', () => {
        // a by default, b and c not; x is not a tile of this dashboard. An
        // exclusion stays: tabs read it when a tile is added
        const r = rule({
            a: ORDERS,
            b: false,
            c: PAYMENTS,
            d: false,
            x: false,
        });
        expect(
            withoutDefaultTileTargets(r, tiles, fieldsByTile).tileTargets,
        ).toEqual({ b: false, c: PAYMENTS, d: false, x: false });
        // Tile targets stay present: tabs apply a rule without them everywhere
        expect(
            withoutDefaultTileTargets(rule({ a: ORDERS }), tiles, fieldsByTile)
                .tileTargets,
        ).toEqual({});
        // Unknown fields or tiles: nothing is known to be a default
        expect(withoutDefaultTileTargets(r, tiles, undefined)).toBe(r);
        expect(withoutDefaultTileTargets(r, undefined, fieldsByTile)).toBe(r);
    });

    // A query reads the entry's table, so the same field id on another table
    // is not the default: a stale target table is the real-world case
    it('keeps an entry on the target field id but another table', () => {
        const staleTarget = { ...ORDERS, tableName: 'orders_old' };
        const onTile = { ...rule({ a: ORDERS }), target: staleTarget };
        expect(
            withoutDefaultTileTargets(onTile, tiles, fieldsByTile).tileTargets,
        ).toEqual({ a: ORDERS });
        const leftOut = setTileField(onTile, a, null, fieldsByTile);
        expect(
            setTileField(leftOut, a, ORDERS, fieldsByTile).tileTargets,
        ).toEqual({ a: ORDERS });
    });

    it('resolves auto, excluded and peer tiles', () => {
        const r = rule({ b: false, c: PAYMENTS });
        expect(getTileField(r, a, fieldsByTile)).toEqual(ORDERS);
        expect(getTileField(r, b, fieldsByTile)).toBeNull();
        expect(getTileField(r, c, fieldsByTile)).toEqual(PAYMENTS);
        expect(getTileField(r, d, fieldsByTile)).toBeNull();
        expect(getDefaultTileField(r, b, fieldsByTile)).toEqual(ORDERS);
        expect(getDefaultTileField(r, c, fieldsByTile)).toBeNull();
    });

    it('lists fields in order without duplicates', () => {
        expect(
            getFilterFields(
                rule({ b: PAYMENTS, c: PAYMENTS, d: false }),
                tiles,
            ),
        ).toEqual(['orders_status', 'payments_status']);
    });

    it('never lists the empty id of a placeholder', () => {
        const placeholder: DashboardFilterRule = {
            ...rule(),
            target: { fieldId: '', tableName: '' },
            tileTargets: {},
        };
        expect(getFilterFields(placeholder, tiles)).toEqual([]);
        expect(
            getFilterFields(
                rule({ b: { fieldId: '', tableName: '' }, c: PAYMENTS }),
                tiles,
            ),
        ).toEqual(['orders_status', 'payments_status']);
    });

    it('counts applied and possible charts per field', () => {
        const r = rule({ c: PAYMENTS });
        expect(getFieldCount(r, 'orders_status', tiles, fieldsByTile)).toEqual({
            applied: 2,
            possible: 2,
        });
        expect(
            getFieldCount(r, 'payments_status', tiles, fieldsByTile),
        ).toEqual({ applied: 1, possible: 2 });
    });

    it('setTileField writes minimal entries and deletes ones equal to the default', () => {
        const excluded = setTileField(rule(), a, null, fieldsByTile);
        expect(excluded.tileTargets).toEqual({ a: false });
        const back = setTileField(excluded, a, ORDERS, fieldsByTile);
        expect(back).not.toHaveProperty('tileTargets');

        const peer = setTileField(rule(), c, PAYMENTS, fieldsByTile);
        expect(peer.tileTargets).toEqual({ c: PAYMENTS });
        expect(setTileField(peer, c, null, fieldsByTile)).not.toHaveProperty(
            'tileTargets',
        );
        expect(
            setTileField(rule({ d: false }), d, null, fieldsByTile),
        ).not.toHaveProperty('tileTargets');
    });

    it('keeps per-source fields while the tile keeps its field, never as a default', () => {
        const merged = {
            ...ORDERS,
            sources: { orders: ORDERS, payments: PAYMENTS },
        };
        const onB = rule({ b: merged });
        expect(withoutDefaultTileTargets(onB, tiles, fieldsByTile)).toBe(onB);
        expect(setTileField(onB, b, ORDERS, fieldsByTile).tileTargets).toEqual({
            b: merged,
        });
        expect(
            applyFieldToAllTiles(onB, PAYMENTS, tiles, fieldsByTile).tileTargets
                ?.b,
        ).toEqual(PAYMENTS);
    });

    it("applying a field to all never copies a tile's per-source fields", () => {
        const withSources = {
            ...ORDERS,
            sources: { orders: ORDERS, payments: false as const },
        };
        const onPayments = { ...rule(), target: PAYMENTS };
        const applied = applyFieldToAllTiles(
            onPayments,
            withSources,
            tiles,
            fieldsByTile,
        );
        expect(applied.tileTargets).toEqual({ a: ORDERS, b: ORDERS });
    });

    describe('applyFieldToAllTiles', () => {
        it('puts every tile that offers the field on it: no entry, left out or another field', () => {
            // a left out, b on payments
            const r = applyFieldToAllTiles(
                rule({ a: false, b: PAYMENTS }),
                ORDERS,
                tiles,
                fieldsByTile,
            );
            // Both are back on the first field, its default: no entry left
            expect(r).not.toHaveProperty('tileTargets');
            expect(getTileField(r, a, fieldsByTile)).toEqual(ORDERS);
            expect(getTileField(r, b, fieldsByTile)).toEqual(ORDERS);
        });

        it('moves tiles off the first field onto another one, and fills the unfiltered', () => {
            const r = applyFieldToAllTiles(
                rule(),
                PAYMENTS,
                tiles,
                fieldsByTile,
            );
            // b was on orders, c was unfiltered; a and d do not offer it
            expect(r.tileTargets).toEqual({ b: PAYMENTS, c: PAYMENTS });
            expect(getTileField(r, a, fieldsByTile)).toEqual(ORDERS);
            expect(getTileField(r, d, fieldsByTile)).toBeNull();
        });

        it('only touches the tiles it is given', () => {
            const r = applyFieldToAllTiles(
                rule({ b: false, c: false }),
                PAYMENTS,
                [b],
                fieldsByTile,
            );
            expect(r.tileTargets).toEqual({ b: PAYMENTS, c: false });
        });

        it('changes nothing when every tile that offers it is on it', () => {
            const r = rule({ b: PAYMENTS, c: PAYMENTS });
            expect(applyFieldToAllTiles(r, PAYMENTS, tiles, fieldsByTile)).toBe(
                r,
            );
        });

        it('never touches a data app tile', () => {
            const appTile = {
                uuid: 'app',
                type: DashboardTileTypes.DATA_APP,
            } as DashboardTile;
            const withApp = {
                ...fieldsByTile,
                app: [field('payments', 'status')],
            };
            const r = applyFieldToAllTiles(
                rule({ app: false }),
                PAYMENTS,
                [...tiles, appTile],
                withApp,
            );
            expect(r.tileTargets?.app).toBe(false);
        });

        it('maps a column onto the SQL chart tiles that have it, never a field of the same id', () => {
            const sqlTile = {
                uuid: 's',
                type: DashboardTileTypes.SQL_CHART,
            } as DashboardTile;
            const otherSqlTile = {
                uuid: 's2',
                type: DashboardTileTypes.SQL_CHART,
            } as DashboardTile;
            const sqlColumns: SqlColumnsByTile = {
                s: [
                    { reference: 'status', type: DimensionType.STRING },
                    { reference: 'region', type: DimensionType.STRING },
                ],
                s2: [{ reference: 'region', type: DimensionType.STRING }],
            };
            const column = toSqlColumnTarget('status');
            const r = applyFieldToAllTiles(
                rule({ s: toSqlColumnTarget('region') }),
                column,
                [...tiles, sqlTile, otherSqlTile],
                fieldsByTile,
                sqlColumns,
            );
            // s moves off the other column; s2 has no "status"; chart tiles
            // are not SQL chart tiles and stay as they were
            expect(r.tileTargets).toEqual({ s: column });
        });
    });

    it('removeFieldFromAll stops filtering the charts using the field', () => {
        const base = rule({ c: PAYMENTS });
        expect(
            removeFieldFromAll(base, 'orders_status', tiles, fieldsByTile)
                .tileTargets,
        ).toEqual({ a: false, b: false, c: PAYMENTS });
        expect(
            removeFieldFromAll(base, 'payments_status', tiles, fieldsByTile),
        ).not.toHaveProperty('tileTargets');
    });

    it('removeField on a peer leaves its charts unfiltered', () => {
        const r = removeField(
            rule({ a: false, b: PAYMENTS, c: PAYMENTS }),
            'payments_status',
            tiles,
            fieldsByTile,
        );
        // b offers the first field too, and still stops being filtered
        expect(r.tileTargets).toEqual({ a: false, b: false });
        expect(getTileField(r, b, fieldsByTile)).toBeNull();
        expect(getTileField(r, c, fieldsByTile)).toBeNull();
        expect(getFilterFields(r, tiles)).toEqual(['orders_status']);
    });

    it('removeField on a peer leaves out its charts while the fields load', () => {
        const r = removeField(
            rule({ b: PAYMENTS, c: PAYMENTS }),
            'payments_status',
            tiles,
            undefined,
        );
        expect(r.tileTargets).toEqual({ b: false, c: false });
    });

    it('removeField on the target promotes the next field and keeps other charts', () => {
        const before = rule({ c: PAYMENTS });
        const r = removeField(before, 'orders_status', tiles, fieldsByTile);
        expect(r.target).toEqual(PAYMENTS);
        // c keeps payments (now the default); a and b used the removed field
        // so they stop being filtered, even though b offers the new target.
        expect(r.tileTargets).toEqual({ b: false });
        expect(getTileField(r, a, fieldsByTile)).toBeNull();
        expect(getTileField(r, b, fieldsByTile)).toBeNull();
        expect(getTileField(r, c, fieldsByTile)).toEqual(PAYMENTS);
    });

    it('removeField on the target keeps explicit exclusions of other charts', () => {
        const r = removeField(
            rule({ b: PAYMENTS, c: false }),
            'orders_status',
            tiles,
            fieldsByTile,
        );
        expect(r.target).toEqual(PAYMENTS);
        expect(r.tileTargets).toEqual({ c: false });
    });

    it('removeField on the only field is a no-op', () => {
        const only = rule({ a: false });
        expect(removeField(only, 'orders_status', tiles, fieldsByTile)).toBe(
            only,
        );
    });

    it('counts reached tiles per tab out of every tile on the tab', () => {
        expect(
            getTabCounts(rule({ c: PAYMENTS }), tiles, tabs, fieldsByTile),
        ).toEqual({
            t1: { applied: 2, total: 2 },
            t2: { applied: 1, total: 3 },
        });
    });

    it('counts, per tab, the tiles on one field out of the tiles that could be', () => {
        const r = rule({ c: PAYMENTS });
        expect(
            getTabCountsForField(r, 'orders_status', tiles, tabs, fieldsByTile),
        ).toEqual({
            t1: { applied: 2, total: 2 },
            t2: { applied: 0, total: 0 },
        });
        expect(
            getTabCountsForField(
                r,
                'payments_status',
                tiles,
                tabs,
                fieldsByTile,
            ),
        ).toEqual({
            t1: { applied: 0, total: 1 },
            t2: { applied: 1, total: 1 },
        });
    });

    it('does not count a tile whose filter is disabled', () => {
        expect(
            getTabCountsForField(
                rule({ a: false }),
                'orders_status',
                tiles,
                tabs,
                fieldsByTile,
            ),
        ).toEqual({
            t1: { applied: 1, total: 2 },
            t2: { applied: 0, total: 0 },
        });
    });
});

describe('peers with SQL chart tiles', () => {
    const sqlTile = {
        uuid: 's',
        tabUuid: 't2',
        type: DashboardTileTypes.SQL_CHART,
    } as DashboardTile;
    const sqlColumns: SqlColumnsByTile = {
        s: [{ reference: 'status', type: DimensionType.STRING }],
    };
    const allTiles = [...tiles, sqlTile];
    const SQL_STATUS = toSqlColumnTarget('status');

    it('writes the isSqlColumn target shape', () => {
        expect(SQL_STATUS).toEqual({
            fieldId: 'status',
            tableName: 'mock_table',
            isSqlColumn: true,
        });
    });

    it('is not filtered on auto and uses its mapped column', () => {
        expect(getTileField(rule(), sqlTile, fieldsByTile, sqlColumns)).toBe(
            null,
        );
        expect(
            getTileField(
                rule({ s: SQL_STATUS }),
                sqlTile,
                fieldsByTile,
                sqlColumns,
            ),
        ).toEqual(SQL_STATUS);
    });

    it('setTileField keeps the SQL entry and clears it back to auto', () => {
        const mapped = setTileField(
            rule(),
            sqlTile,
            SQL_STATUS,
            fieldsByTile,
            sqlColumns,
        );
        expect(mapped.tileTargets).toEqual({ s: SQL_STATUS });
        const cleared = setTileField(
            mapped,
            sqlTile,
            null,
            fieldsByTile,
            sqlColumns,
        );
        expect(cleared.tileTargets).toBeUndefined();
    });

    it('withoutDefaultTileTargets keeps a column and an exclusion on a SQL tile', () => {
        const mapped = setTileField(
            rule(),
            sqlTile,
            SQL_STATUS,
            fieldsByTile,
            sqlColumns,
        );
        expect(
            withoutDefaultTileTargets(mapped, allTiles, fieldsByTile),
        ).toEqual(mapped);
        const excluded = rule({ s: false });
        expect(
            withoutDefaultTileTargets(excluded, allTiles, fieldsByTile),
        ).toEqual(excluded);
    });

    // The column row only exists on a SQL column filter
    const columnRule = (
        tileTargets?: DashboardFilterRule['tileTargets'],
    ): DashboardFilterRule => ({ ...rule(tileTargets), target: SQL_STATUS });

    it('counts a SQL tile among possible and applied', () => {
        expect(
            getFieldCount(
                columnRule({ s: SQL_STATUS }),
                'status',
                allTiles,
                fieldsByTile,
                sqlColumns,
            ),
            // No tile offers a column as a field, but the tile on it counts
        ).toEqual({ possible: 1, applied: 1 });
        expect(
            getFieldCount(
                columnRule(),
                'status',
                allTiles,
                fieldsByTile,
                sqlColumns,
            ).applied,
        ).toBe(0);
    });

    it('counts a SQL tile in its tab', () => {
        expect(
            getTabCounts(
                rule({ s: SQL_STATUS }),
                allTiles,
                tabs,
                fieldsByTile,
                sqlColumns,
            ).t2,
        ).toEqual({ total: 4, applied: 1 });
        expect(
            getTabCountsForField(
                columnRule({ s: SQL_STATUS }),
                'status',
                allTiles,
                tabs,
                fieldsByTile,
                sqlColumns,
            ).t2,
        ).toEqual({ total: 1, applied: 1 });
    });

    it('counts every tile on the tab, even a SQL tile without a column of the kind', () => {
        expect(
            getTabCounts(rule(), allTiles, tabs, fieldsByTile, { s: [] }).t2
                .total,
        ).toBe(4);
    });
});

describe('peers with a tile that has fields and SQL columns', () => {
    // A composer chart tile with both fields, returning SQL columns too
    const b = {
        ...tiles[1],
        type: DashboardTileTypes.COMPOSER_CHART,
    } as DashboardTile;
    const sqlColumns: SqlColumnsByTile = {
        b: [
            { reference: 'status', type: DimensionType.STRING },
            { reference: 'n', type: DimensionType.NUMBER },
        ],
    };
    const ON_N = toSqlColumnTarget('n');

    it('follows its field by default and a column only when mapped', () => {
        expect(getTileField(rule(), b, fieldsByTile, sqlColumns)).toEqual(
            ORDERS,
        );
        expect(
            getTileField(rule({ b: ON_N }), b, fieldsByTile, sqlColumns),
        ).toEqual(ON_N);
    });

    it('keeps a column entry, an exclusion, and drops a default field entry', () => {
        const onColumn = setTileField(
            rule(),
            b,
            ON_N,
            fieldsByTile,
            sqlColumns,
        );
        expect(onColumn.tileTargets).toEqual({ b: ON_N });
        expect(
            setTileField(onColumn, b, null, fieldsByTile, sqlColumns)
                .tileTargets,
        ).toEqual({ b: false });
        expect(
            setTileField(onColumn, b, ORDERS, fieldsByTile, sqlColumns)
                .tileTargets,
        ).toBeUndefined();
        expect(
            setTileField(onColumn, b, PAYMENTS, fieldsByTile, sqlColumns)
                .tileTargets,
        ).toEqual({ b: PAYMENTS });
    });

    it('counts it on the column it is mapped to, as a row of its own', () => {
        const all = [a, b, c, d];
        const onN = rule({ b: ON_N });
        expect(getFilterRows(onN, all)).toEqual(['orders_status', 'n']);
        expect(getFieldCount(onN, 'n', all, fieldsByTile, sqlColumns)).toEqual({
            applied: 1,
            possible: 1,
        });
        expect(
            getFieldCount(onN, 'orders_status', all, fieldsByTile, sqlColumns),
        ).toEqual({ applied: 1, possible: 2 });
        expect(
            getTabCounts(onN, all, tabs, fieldsByTile, sqlColumns).t1,
        ).toEqual({ applied: 2, total: 2 });
        // Back on the field it has
        expect(
            applyFieldToAllTiles(onN, ORDERS, all, fieldsByTile, sqlColumns)
                .tileTargets,
        ).toBeUndefined();
    });

    it('does not call a column mapping missing before the tile reports its columns', () => {
        expect(
            getMissingTileFieldId(rule({ b: ON_N }), b, fieldsByTile, {}),
        ).toBe(null);
    });

    it('calls a column mapping missing once the tile reports no columns', () => {
        expect(
            getMissingTileFieldId(rule({ b: ON_N }), b, fieldsByTile, {
                b: [],
            }),
        ).toBe('n');
    });

    it('calls a mapping missing by its own kind', () => {
        const missing = (target: DashboardFieldTarget) =>
            getMissingTileFieldId(
                rule({ b: target }),
                b,
                fieldsByTile,
                sqlColumns,
            );
        expect(missing(ON_N)).toBe(null);
        expect(missing(toSqlColumnTarget('gone'))).toBe('gone');
        expect(missing(PAYMENTS)).toBe(null);
        expect(missing({ fieldId: 'orders_gone', tableName: 'orders' })).toBe(
            'orders_gone',
        );
        // A column is not a field of the same name, nor a field a column
        expect(missing(toSqlColumnTarget('orders_status'))).toBe(
            'orders_status',
        );
        expect(missing({ fieldId: 'n', tableName: 'orders' })).toBe('n');
    });
});

describe('peers with data app tiles', () => {
    const appTile = {
        uuid: 'app',
        tabUuid: 't2',
        type: DashboardTileTypes.DATA_APP,
    } as DashboardTile;
    const allTiles = [...tiles, appTile];

    it('is filterable with no fields of its own', () => {
        expect(canTileTakeFilter(appTile, fieldsByTile)).toBe(true);
        expect(canTileTakeFilter(tiles[4], fieldsByTile)).toBe(false);
    });

    it('is on by default and off only when left out, as in the shipped popover', () => {
        expect(getTileField(rule(), appTile, fieldsByTile)).toEqual(ORDERS);
        expect(getTileField(rule({ app: false }), appTile, fieldsByTile)).toBe(
            null,
        );
    });

    it('writes false to switch it off and no entry to switch it on', () => {
        const off = setTileField(rule(), appTile, null, fieldsByTile);
        expect(off.tileTargets).toEqual({ app: false });
        const on = setTileField(off, appTile, off.target, fieldsByTile);
        expect(on.tileTargets).toBeUndefined();
    });

    it('withoutDefaultTileTargets keeps an exclusion and drops a default entry on a data app tile', () => {
        const off = setTileField(rule(), appTile, null, fieldsByTile);
        expect(withoutDefaultTileTargets(off, allTiles, fieldsByTile)).toEqual(
            off,
        );
        expect(
            withoutDefaultTileTargets(
                rule({ app: ORDERS }),
                allTiles,
                fieldsByTile,
            ),
        ).toEqual(rule({}));
    });

    it('counts in its tab while on, and never as a tile on a field', () => {
        expect(getTabCounts(rule(), allTiles, tabs, fieldsByTile).t2).toEqual({
            applied: 1,
            total: 4,
        });
        expect(
            getTabCounts(rule({ app: false }), allTiles, tabs, fieldsByTile).t2,
        ).toEqual({ applied: 0, total: 4 });
        expect(
            getFieldCount(rule(), 'orders_status', allTiles, fieldsByTile),
        ).toEqual({ applied: 2, possible: 2 });
        expect(
            getTabCountsForField(
                rule(),
                'orders_status',
                allTiles,
                tabs,
                fieldsByTile,
            ).t2,
        ).toEqual({ applied: 0, total: 0 });
    });

    it('stays as it is when a field is cleared from its tiles or removed', () => {
        expect(
            removeFieldFromAll(rule(), 'orders_status', allTiles, fieldsByTile)
                .tileTargets,
        ).toEqual({ a: false, b: false });

        const on = removeField(
            rule({ c: PAYMENTS }),
            'orders_status',
            allTiles,
            fieldsByTile,
        );
        expect(on.target).toEqual(PAYMENTS);
        expect(getTileField(on, appTile, fieldsByTile)).toEqual(PAYMENTS);

        const off = removeField(
            rule({ c: PAYMENTS, app: false }),
            'orders_status',
            allTiles,
            fieldsByTile,
        );
        expect(getTileField(off, appTile, fieldsByTile)).toBe(null);
    });

    it('is never a tile a field could be added to or replaced on', () => {
        expect(
            getFieldScope(rule(), 'orders_status', [appTile], fieldsByTile),
        ).toEqual({
            applied: 0,
            possible: 0,
            unfiltered: 0,
            replaced: 0,
            replacedFieldIds: [],
        });
    });
});

describe('a tile mapped to a field it no longer offers', () => {
    const GONE: DashboardFieldTarget = {
        fieldId: 'orders_gone',
        tableName: 'orders',
    };

    it('names the missing field of a mapped tile only', () => {
        expect(getMissingTileFieldId(rule({ a: GONE }), a, fieldsByTile)).toBe(
            'orders_gone',
        );
        expect(
            getMissingTileFieldId(rule({ b: PAYMENTS }), b, fieldsByTile),
        ).toBe(null);
        // On the default rule or left out, nothing is mapped
        expect(getMissingTileFieldId(rule(), c, fieldsByTile)).toBe(null);
        expect(getMissingTileFieldId(rule({ a: false }), a, fieldsByTile)).toBe(
            null,
        );
    });

    it('says nothing while the fields of the tile are not known', () => {
        expect(getMissingTileFieldId(rule({ a: GONE }), a, undefined)).toBe(
            null,
        );
        expect(getMissingTileFieldId(rule({ a: GONE }), a, {})).toBe(null);
    });

    it('names a column a SQL chart tile no longer returns', () => {
        const sqlTile = {
            uuid: 's',
            tabUuid: 't2',
            type: DashboardTileTypes.SQL_CHART,
        } as DashboardTile;
        const sqlColumns: SqlColumnsByTile = {
            s: [{ reference: 'status', type: DimensionType.STRING }],
        };
        expect(
            getMissingTileFieldId(
                rule({ s: toSqlColumnTarget('old_status') }),
                sqlTile,
                fieldsByTile,
                sqlColumns,
            ),
        ).toBe('old_status');
        expect(
            getMissingTileFieldId(
                rule({ s: toSqlColumnTarget('status') }),
                sqlTile,
                fieldsByTile,
                sqlColumns,
            ),
        ).toBe(null);
    });

    it('still counts as filtered, as the shipped popover counts it selected', () => {
        const r = rule({ a: GONE });
        expect(getTabCounts(r, tiles, tabs, fieldsByTile).t1).toEqual({
            applied: 2,
            total: 2,
        });
    });
});

describe('what a field would do over the tiles in scope', () => {
    const onTab = (tabUuid: string) =>
        tiles.filter((tile) => tile.tabUuid === tabUuid);

    it('splits the tiles that offer the field into applied, unfiltered and replaced', () => {
        // a: left out, b: on payments, c: on payments
        const r = rule({ a: false, b: PAYMENTS, c: PAYMENTS });
        expect(getFieldScope(r, 'orders_status', tiles, fieldsByTile)).toEqual({
            applied: 0,
            possible: 2,
            unfiltered: 1,
            replaced: 1,
            replacedFieldIds: ['payments_status'],
        });
        expect(
            getFieldScope(r, 'payments_status', tiles, fieldsByTile),
        ).toEqual({
            applied: 2,
            possible: 2,
            unfiltered: 0,
            replaced: 0,
            replacedFieldIds: [],
        });
    });

    it('keeps the counts of getFieldCount', () => {
        const r = rule({ b: PAYMENTS, c: PAYMENTS });
        const { applied, possible } = getFieldScope(
            r,
            'orders_status',
            tiles,
            fieldsByTile,
        );
        expect({ applied, possible }).toEqual(
            getFieldCount(r, 'orders_status', tiles, fieldsByTile),
        );
    });

    it('only looks at the tiles it is given', () => {
        const r = rule({ c: false });
        expect(
            getFieldScope(r, 'payments_status', onTab('t1'), fieldsByTile),
        ).toEqual({
            applied: 0,
            possible: 1,
            unfiltered: 0,
            replaced: 1,
            replacedFieldIds: ['orders_status'],
        });
        expect(
            getFieldScope(r, 'payments_status', onTab('t2'), fieldsByTile),
        ).toEqual({
            applied: 0,
            possible: 1,
            unfiltered: 1,
            replaced: 0,
            replacedFieldIds: [],
        });
    });

    it('offers nothing where no tile has the field', () => {
        expect(
            getFieldScope(rule(), 'orders_status', onTab('t2'), fieldsByTile),
        ).toEqual({
            applied: 0,
            possible: 0,
            unfiltered: 0,
            replaced: 0,
            replacedFieldIds: [],
        });
    });

    it('lists each replaced field once', () => {
        const r = rule({ b: PAYMENTS, c: PAYMENTS });
        const both = { ...fieldsByTile, c: fieldsByTile.b };
        expect(getFieldScope(r, 'orders_status', tiles, both)).toMatchObject({
            replaced: 2,
            replacedFieldIds: ['payments_status'],
        });
    });

    it('replaces a field the tile no longer offers', () => {
        const GONE = { fieldId: 'orders_gone', tableName: 'orders' };
        expect(
            getFieldScope(
                rule({ a: GONE }),
                'orders_status',
                onTab('t1'),
                fieldsByTile,
            ),
        ).toMatchObject({
            applied: 1,
            unfiltered: 0,
            replaced: 1,
            replacedFieldIds: ['orders_gone'],
        });
    });

    describe('while the tile fields are not loaded', () => {
        it('never drops the entry of a tile it knows nothing about', () => {
            // Left out, and "not loaded" must not read as "offers nothing"
            const excluded = rule({ a: false });
            expect(
                setTileField(excluded, a, null, undefined).tileTargets,
            ).toEqual({ a: false });
            expect(
                setTileField(rule(), a, null, undefined).tileTargets,
            ).toEqual({
                a: false,
            });
            expect(
                setTileField(rule(), a, ORDERS, undefined).tileTargets,
            ).toEqual({ a: ORDERS });
        });

        it('keeps exclusions through clear and remove', () => {
            const r = rule({ a: false, b: PAYMENTS, c: PAYMENTS });
            expect(
                removeFieldFromAll(r, 'payments_status', tiles, undefined)
                    .tileTargets,
            ).toEqual({ a: false, b: false, c: false });
            const promoted = removeField(r, 'orders_status', tiles, undefined);
            expect(promoted.target).toEqual(PAYMENTS);
            expect(promoted.tileTargets?.a).toBe(false);
        });

        it('still knows a data app tile and a SQL chart tile', () => {
            const appTile = {
                uuid: 'app',
                type: DashboardTileTypes.DATA_APP,
            } as DashboardTile;
            const sqlTile = {
                uuid: 's',
                type: DashboardTileTypes.SQL_CHART,
            } as DashboardTile;
            const sqlColumns: SqlColumnsByTile = {
                s: [{ reference: 'status', type: DimensionType.STRING }],
            };
            expect(isTileFieldKnown(a, undefined, {})).toBe(false);
            expect(isTileFieldKnown(a, fieldsByTile, {})).toBe(true);
            expect(isTileFieldKnown(appTile, undefined, {})).toBe(true);
            expect(isTileFieldKnown(sqlTile, undefined, sqlColumns)).toBe(true);
            expect(
                setTileField(rule({ app: false }), appTile, ORDERS, undefined),
            ).not.toHaveProperty('tileTargets');
        });
    });

    describe('a field only on tiles that are gone', () => {
        const stale = rule({ gone: PAYMENTS });

        it('is not a field of the filter', () => {
            expect(getFilterFields(stale, tiles)).toEqual(['orders_status']);
            expect(getFilterFields(rule({ c: PAYMENTS }), tiles)).toEqual([
                'orders_status',
                'payments_status',
            ]);
        });

        it('counts while the tiles are not loaded', () => {
            expect(getFilterFields(stale, undefined)).toEqual([
                'orders_status',
                'payments_status',
            ]);
        });

        it('is never promoted when the first field is removed', () => {
            expect(
                removeField(stale, 'orders_status', tiles, fieldsByTile),
            ).toBe(stale);
        });
    });

    describe('a SQL column on a field filter', () => {
        const sqlTile = {
            uuid: 's',
            tabUuid: 't1',
            type: DashboardTileTypes.SQL_CHART,
        } as DashboardTile;
        const allTiles = [...tiles, sqlTile];
        const onColumn = rule({ s: toSqlColumnTarget('country') });

        it('is a row of the filter, after its fields, but not a field', () => {
            expect(getFilterFields(onColumn, allTiles)).toEqual([
                'orders_status',
            ]);
            expect(getFilterRows(onColumn, allTiles)).toEqual([
                'orders_status',
                'country',
            ]);
            expect(isSqlColumnRow(onColumn, 'country')).toBe(true);
            expect(
                isTargetOnRow(
                    onColumn,
                    toSqlColumnTarget('country'),
                    'country',
                ),
            ).toBe(true);
        });

        it('is no row once its tile is gone', () => {
            expect(getFilterRows(onColumn, tiles)).toEqual(['orders_status']);
        });

        it('becomes the first row when the only field is removed', () => {
            const next = removeField(
                onColumn,
                'orders_status',
                allTiles,
                fieldsByTile,
                { s: [{ reference: 'country', type: DimensionType.STRING }] },
            );
            expect(next.target).toEqual(toSqlColumnTarget('country'));
            expect(next.tileTargets).toEqual({
                s: toSqlColumnTarget('country'),
            });
        });
    });

    describe('a SQL column that reads like a field id', () => {
        const sqlTile = {
            uuid: 's',
            tabUuid: 't1',
            type: DashboardTileTypes.SQL_CHART,
        } as DashboardTile;
        const sqlColumns: SqlColumnsByTile = {
            s: [{ reference: 'orders_status', type: DimensionType.STRING }],
        };
        const allTiles = [...tiles, sqlTile];
        const onColumn = rule({ s: toSqlColumnTarget('orders_status') });

        it('is not on the field of the same id', () => {
            expect(
                getFieldCount(
                    onColumn,
                    'orders_status',
                    allTiles,
                    fieldsByTile,
                    sqlColumns,
                ),
            ).toEqual({ applied: 2, possible: 2 });
            expect(
                getTabCountsForField(
                    onColumn,
                    'orders_status',
                    allTiles,
                    tabs,
                    fieldsByTile,
                    sqlColumns,
                ).t1,
            ).toEqual({ applied: 2, total: 3 });
            expect(
                isTargetOnRow(
                    onColumn,
                    toSqlColumnTarget('orders_status'),
                    'orders_status',
                ),
            ).toBe(false);
            expect(isTargetOnRow(onColumn, ORDERS, 'orders_status')).toBe(true);
        });

        it('keeps its tile when the field is cleared', () => {
            expect(
                removeFieldFromAll(
                    onColumn,
                    'orders_status',
                    allTiles,
                    fieldsByTile,
                    sqlColumns,
                ).tileTargets,
            ).toEqual({
                a: false,
                b: false,
                s: toSqlColumnTarget('orders_status'),
            });
        });

        it('is the one row of a SQL column filter', () => {
            const columnRule: DashboardFilterRule = {
                ...rule({ s: toSqlColumnTarget('orders_status') }),
                target: toSqlColumnTarget('orders_status'),
            };
            expect(isSqlColumnRow(columnRule, 'orders_status')).toBe(true);
            expect(isSqlColumnRow(onColumn, 'orders_status')).toBe(false);
            expect(getFilterRows(onColumn, allTiles)).toEqual([
                'orders_status',
            ]);
            expect(
                getFieldCount(
                    columnRule,
                    'orders_status',
                    [sqlTile],
                    fieldsByTile,
                    sqlColumns,
                ).applied,
            ).toBe(1);
        });
    });
});

describe('effective tab', () => {
    const noTab = {
        ...tile('x', 't1'),
        tabUuid: undefined,
    } as DashboardTile;
    const staleTab = tile('y', 'deleted-tab');

    it('is the first tab for a missing or stale tabUuid, as on the grid', () => {
        expect(getEffectiveTabUuid(a, tabs)).toBe('t1');
        expect(getEffectiveTabUuid(c, tabs)).toBe('t2');
        expect(getEffectiveTabUuid(noTab, tabs)).toBe('t1');
        expect(getEffectiveTabUuid(staleTab, tabs)).toBe('t1');
        expect(getEffectiveTabUuid(noTab, [])).toBeUndefined();
    });

    it('counts such tiles on the first tab', () => {
        const every = [...tiles, noTab, staleTab];
        expect(getTilesOnTab(every, tabs, 't1').map((t) => t.uuid)).toEqual([
            'a',
            'b',
            'x',
            'y',
        ]);
        const fields = { ...fieldsByTile, x: fieldsByTile.a };
        expect(getTabCounts(rule(), every, tabs, fields).t1).toEqual({
            applied: 3,
            total: 4,
        });
        // The field's badge counts only the tiles that can be on it
        expect(
            getTabCountsForField(rule(), 'orders_status', every, tabs, fields)
                .t1,
        ).toEqual({ applied: 3, total: 3 });
    });
});

describe('a field on a tile that no longer offers it', () => {
    const GONE: DashboardFieldTarget = {
        fieldId: 'orders_gone',
        tableName: 'orders',
    };

    it('counts the tile as possible too, so applied never exceeds it', () => {
        const r = rule({ a: GONE });
        expect(getFieldCount(r, 'orders_gone', tiles, fieldsByTile)).toEqual({
            applied: 1,
            possible: 1,
        });
        const scope = getFieldScope(r, 'orders_gone', tiles, fieldsByTile);
        expect(scope).toMatchObject({
            applied: 1,
            possible: 1,
            unfiltered: 0,
            replaced: 0,
        });
        // The badge of its tab agrees
        expect(
            getTabCountsForField(r, 'orders_gone', tiles, tabs, fieldsByTile)
                .t1,
        ).toEqual({ applied: 1, total: 1 });
    });
});

describe('chips: a field id as each tile labels it', () => {
    const label = (tableLabel: string) =>
        ({
            table: 'customers',
            name: 'id',
            label: 'Id',
            tableLabel,
        }) as DashboardFilterableField;
    const payments = label('Customers');
    const orders = label('Order customer');
    const PAYMENTS_KEY = 'customers_id::Customers::Id';
    const ORDERS_KEY = 'customers_id::Order customer::Id';
    const chipTiles = [tile('p', 't1'), tile('o', 't1'), tile('x', 't1')];
    const [p, o, x] = chipTiles;
    const byTile = { p: [payments], o: [orders], x: [] };
    const fieldsMap = { customers_id: payments };
    const idRule: DashboardFilterRule = {
        ...rule(),
        target: { fieldId: 'customers_id', tableName: 'customers' },
    };

    it("keys a tile by its own explore's label, else the dashboard's", () => {
        expect(getTileRowKey(p, 'customers_id', byTile, fieldsMap)).toBe(
            PAYMENTS_KEY,
        );
        expect(getTileRowKey(o, 'customers_id', byTile, fieldsMap)).toBe(
            ORDERS_KEY,
        );
        expect(getTileRowKey(x, 'customers_id', byTile, fieldsMap)).toBe(
            PAYMENTS_KEY,
        );
        expect(getTileRowKey(x, 'gone', byTile, fieldsMap)).toBe('gone');
    });

    it('is a chip per label the tiles on the field give it', () => {
        expect(getFilterChips(idRule, chipTiles, byTile, fieldsMap)).toEqual([
            { key: PAYMENTS_KEY, fieldId: 'customers_id' },
            { key: ORDERS_KEY, fieldId: 'customers_id' },
        ]);
        // On no tile: one chip, as the dashboard labels it
        expect(
            getFilterChips(
                { ...idRule, tileTargets: { p: false, o: false } },
                chipTiles,
                byTile,
                fieldsMap,
            ),
        ).toEqual([{ key: PAYMENTS_KEY, fieldId: 'customers_id' }]);
    });

    it('keeps a column reference with "::" whole', () => {
        const column = toSqlColumnTarget('ORDER_DATE::DATE');
        expect(
            getFilterChips(
                { ...rule(), target: column },
                chipTiles,
                byTile,
                {},
            ),
        ).toEqual([{ key: 'ORDER_DATE::DATE', fieldId: 'ORDER_DATE::DATE' }]);
    });

    it("reaches only a chip's own tiles; a key that is its id reaches all", () => {
        const ordersChip = { key: ORDERS_KEY, fieldId: 'customers_id' };
        expect(
            chipTiles.filter((t) =>
                isTileInRow(t, ordersChip, byTile, fieldsMap),
            ),
        ).toEqual([o]);
        const plain = { key: 'ORDER_DATE::DATE', fieldId: 'ORDER_DATE::DATE' };
        expect(
            chipTiles.every((t) => isTileInRow(t, plain, byTile, fieldsMap)),
        ).toBe(true);
    });
});
