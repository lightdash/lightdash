/**
 * What a SQL engine means by the operators where engines most often
 * disagree. LQL means what DuckDB means (`LOCAL_STEP_SEMANTICS`); a
 * SQL-kind integration declares its own, and each difference is handled
 * where the integration compiles or translates: the vendor's form is
 * written to mean DuckDB's, the part stays with the local step, or the
 * explore declares the vendor's meaning. `lql/semantics.test.ts` is the
 * grid that checks each row.
 */
export type LqlSemantics = {
    /** Whether `'a' = 'A'` is false. */
    stringEquality: 'case_sensitive' | 'case_insensitive';
    /** `1.0 / 0`; null when the vendor's language can't divide. */
    divisionByZero: 'infinity' | 'null' | 'error' | null;
    /** `7 / 2` on integers; null when the vendor's language can't divide. */
    integerDivision: 'decimal' | 'truncated' | null;
    /** `COUNT(DISTINCT x)`. */
    countDistinct: 'exact' | 'approximate';
    /** The first day of `date_trunc('week', ...)`; null when it has no weeks. */
    weekStart: 'monday' | 'sunday' | null;
    /** Where NULLs sort when ORDER BY doesn't say, ascending and descending. */
    nullOrder: { ascending: 'first' | 'last'; descending: 'first' | 'last' };
};

/** DuckDB's meaning, which every LQL expression has. */
export const LOCAL_STEP_SEMANTICS: LqlSemantics = {
    stringEquality: 'case_sensitive',
    divisionByZero: 'infinity',
    integerDivision: 'decimal',
    countDistinct: 'exact',
    weekStart: 'monday',
    nullOrder: { ascending: 'last', descending: 'last' },
};
