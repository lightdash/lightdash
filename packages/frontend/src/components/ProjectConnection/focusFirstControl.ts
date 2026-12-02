const FORM_CONTROLS = [
    'button:not(:disabled)',
    'input:not(:disabled):not([type="hidden"])',
    'select:not(:disabled)',
    'textarea:not(:disabled)',
].join(', ');

export const focusFirstControl = (container: HTMLElement | null) => {
    const control =
        container?.querySelector<HTMLElement>(FORM_CONTROLS) ??
        container?.querySelector<HTMLElement>('a[href]');
    control?.focus();
};
