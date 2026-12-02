import { useState } from 'react';

export const useListSelection = (
    keys: string[],
    preferredKey?: string,
): [string | undefined, (key: string) => void] => {
    const [chosen, setChosen] = useState<string | undefined>(preferredKey);
    const selected =
        (chosen !== undefined && keys.includes(chosen) ? chosen : undefined) ??
        (preferredKey !== undefined && keys.includes(preferredKey)
            ? preferredKey
            : undefined) ??
        keys[0];
    return [selected, setChosen];
};
