import { type KeyboardEvent } from 'react';

export const keepEnterInEditor = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
        event.preventDefault();
    }
};

export const submitOnEnter =
    (submit: () => void) => (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        submit();
    };
