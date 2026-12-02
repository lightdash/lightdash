// Leaf module so query-reference helpers can import these without an import cycle
// exclude lightdash prefix from variable pattern
// hyphens are allowed so references to hyphenated dbt model names resolve
export const lightdashVariablePattern =
    /\$\{((?!(lightdash|ld)\.)[a-zA-Z0-9_.-]+)\}/g;

export type Reference = {
    refTable: string;
    refName: string;
};

export const getParsedReference = (
    ref: string,
    currentTable: string,
): Reference => {
    // Reference to another dimension. The first segment is always the table
    // when there is more than one, so a nested field on the current table is
    // written with its table prefix: ${orders.customer.city}.
    const [head, ...rest] = ref.split('.');
    if (rest.length === 0) {
        return { refTable: currentTable, refName: head };
    }
    return { refTable: head, refName: rest.join('.') };
};

export const getAllReferences = (raw: string): string[] =>
    (raw.match(lightdashVariablePattern) || []).map(
        (value) => value.slice(2, value.length - 1), // value without brackets
    );

export const parseAllReferences = (
    raw: string,
    currentTable: string,
): Reference[] =>
    getAllReferences(raw).map((ref) => getParsedReference(ref, currentTable));
