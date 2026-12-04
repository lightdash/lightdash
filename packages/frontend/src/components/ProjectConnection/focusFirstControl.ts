const FORM_CONTROLS = [
    'button:not(:disabled)',
    'input:not(:disabled):not([type="hidden"])',
    'select:not(:disabled)',
    'textarea:not(:disabled)',
].join(', ');

const OPENS_LIST_ON_FOCUS = 'input[aria-haspopup="listbox"]:not([readonly])';

export const focusFirstControl = (container: HTMLElement | null) => {
    const control =
        container?.querySelector<HTMLElement>(FORM_CONTROLS) ??
        container?.querySelector<HTMLElement>('a[href]');
    if (control?.matches(OPENS_LIST_ON_FOCUS)) return;
    control?.focus();
};
