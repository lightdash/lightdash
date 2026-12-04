const MAX_COLUMNS = 4;

/**
 * Columns that keep the rows even: the fewest rows that fit, then the cards
 * spread across them (5 or 6 cards sit 3 across, 8 sit 4 across, 9 sit 3x3).
 */
export const getPickerColumns = (cardCount: number): number => {
    const rows = Math.max(1, Math.ceil(cardCount / MAX_COLUMNS));
    return Math.max(1, Math.ceil(cardCount / rows));
};
