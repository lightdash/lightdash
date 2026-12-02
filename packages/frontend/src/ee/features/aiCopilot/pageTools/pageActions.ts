import { assertUnreachable, type ToolActOnPageArgs } from '@lightdash/common';

export type PageActionOutcome =
    | { ok: true; message: string }
    | { ok: false; error: string };

const CONSEQUENTIAL_LABEL =
    /\b(delete|remove|send|share|publish|save|invite|revoke|deploy|schedule|archive|discard|merge|promote|transfer|reset|disconnect|unlink|overwrite|confirm|submit|create|duplicate|move)\b/i;

/** Whether acting on an element with this label changes something the person should agree to first. */
export const isConsequentialLabel = (label: string): boolean =>
    CONSEQUENTIAL_LABEL.test(label);

const isDisabled = (el: Element): boolean =>
    el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true';

const mouseInit = (): MouseEventInit => ({
    bubbles: true,
    cancelable: true,
    view: window,
});

const click = (el: HTMLElement): PageActionOutcome => {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    // Menus and comboboxes open on pointer or mouse down, not on click.
    if (typeof PointerEvent !== 'undefined') {
        el.dispatchEvent(new PointerEvent('pointerdown', mouseInit()));
    }
    el.dispatchEvent(new MouseEvent('mousedown', mouseInit()));
    el.focus();
    if (typeof PointerEvent !== 'undefined') {
        el.dispatchEvent(new PointerEvent('pointerup', mouseInit()));
    }
    el.dispatchEvent(new MouseEvent('mouseup', mouseInit()));
    el.click();
    return { ok: true, message: 'Clicked.' };
};

// React tracks the value it last rendered, so only the native setter makes it see a change.
const setNativeValue = (
    el: HTMLInputElement | HTMLTextAreaElement,
    value: string,
): void => {
    const prototype =
        el instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
};

const fill = (el: HTMLElement, text: string): PageActionOutcome => {
    if (el instanceof HTMLInputElement && el.type === 'password') {
        return { ok: false, error: 'Password fields cannot be filled.' };
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        el.focus();
        setNativeValue(el, text);
        return { ok: true, message: 'Filled.' };
    }
    if (el.isContentEditable) {
        el.focus();
        el.textContent = text;
        el.dispatchEvent(new InputEvent('input', { bubbles: true }));
        return { ok: true, message: 'Filled.' };
    }
    return { ok: false, error: 'This element does not take text.' };
};

const select = (el: HTMLElement, option: string): PageActionOutcome => {
    if (!(el instanceof HTMLSelectElement)) {
        return {
            ok: false,
            error: 'Not a native select: click it, read the page, then click the option.',
        };
    }
    const wanted = option.trim().toLowerCase();
    const match = Array.from(el.options).find(
        (candidate) =>
            candidate.value.toLowerCase() === wanted ||
            (candidate.textContent ?? '').trim().toLowerCase() === wanted,
    );
    if (!match) return { ok: false, error: `No option "${option}".` };
    el.value = match.value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, message: 'Selected.' };
};

const press = (el: HTMLElement, key: string): PageActionOutcome => {
    el.focus();
    const init: KeyboardEventInit = { key, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent('keydown', init));
    el.dispatchEvent(new KeyboardEvent('keyup', init));
    return { ok: true, message: `Pressed ${key}.` };
};

/** Carries out one action on an element the latest page snapshot gave a ref to. */
export const performPageAction = (
    { action, ref, value }: ToolActOnPageArgs,
    refs: ReadonlyMap<string, Element>,
): PageActionOutcome => {
    const el = refs.get(ref);
    if (!el || !el.isConnected || !(el instanceof HTMLElement)) {
        return {
            ok: false,
            error: `Ref ${ref} is no longer on the page. Use the refs of the outline below.`,
        };
    }
    if (isDisabled(el)) {
        return { ok: false, error: `Ref ${ref} is disabled.` };
    }
    switch (action) {
        case 'click':
            return click(el);
        case 'fill':
            return fill(el, value ?? '');
        case 'select':
            return select(el, value ?? '');
        case 'press':
            return value
                ? press(el, value)
                : { ok: false, error: 'press needs a key name in value.' };
        default:
            return assertUnreachable(action, 'Unknown page action');
    }
};
