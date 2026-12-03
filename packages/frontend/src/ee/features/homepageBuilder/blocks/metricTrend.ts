// With flipColors an increase is unfavourable (red) and a decrease favourable.
// No change always reads as favourable, as it did before the option existed.
export const isFavorableChange = (
    change: number,
    flipColors: boolean | undefined,
): boolean => change === 0 || change > 0 !== !!flipColors;
