import {
    convertItemTypeToDimensionType,
    getResultColumnMetadataFromItem,
    ItemsMap,
    ParametersValuesMap,
    ResultColumns,
    WarehouseResults,
} from '@lightdash/common';

/**
 * The columns a query's fields describe, typed from the fields themselves.
 * For a result with no rows the warehouse never reported a batch, so this
 * is the only description of the columns its file would have held.
 */
export function getColumnsFromItemsMap(
    itemsMap: ItemsMap,
    usedParameters?: ParametersValuesMap | null,
): ResultColumns {
    return Object.fromEntries(
        Object.entries(itemsMap).map(([fieldId, item]) => [
            fieldId,
            {
                reference: fieldId,
                type: convertItemTypeToDimensionType(item),
                ...getResultColumnMetadataFromItem(
                    item,
                    fieldId,
                    usedParameters,
                ),
            },
        ]),
    );
}

export function getUnpivotedColumns(
    unpivotedColumns: ResultColumns,
    fields: WarehouseResults['fields'],
    itemsMap?: ItemsMap,
    usedParameters?: ParametersValuesMap | null,
): ResultColumns {
    if (!Object.keys(unpivotedColumns).length && fields) {
        return Object.fromEntries(
            Object.entries(fields).map(([key, value]) => {
                // For metric queries the warehouse column name is the field id,
                // so the item lookup enriches the column with display metadata.
                // Raw SQL columns never match an item (SqlQueryComposer keys
                // its virtual-view items `${table}_${column}`) and get only a
                // label derived from the column reference.
                const item =
                    itemsMap && Object.hasOwn(itemsMap, key)
                        ? itemsMap[key]
                        : undefined;
                return [
                    key,
                    {
                        reference: key,
                        type: value.type,
                        ...(value.numericKind
                            ? { numericKind: value.numericKind }
                            : {}),
                        ...getResultColumnMetadataFromItem(
                            item,
                            key,
                            usedParameters,
                        ),
                    },
                ];
            }),
        );
    }

    return unpivotedColumns;
}
