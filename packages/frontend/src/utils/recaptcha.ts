import { type ApiError } from '@lightdash/common';

type RecaptchaEnterprise = {
    ready: (callback: () => void) => void;
    // reCAPTCHA returns its own thenable, which has no `finally`.
    execute: (
        siteKey: string,
        options: { action: string },
    ) => PromiseLike<string>;
};

function getEnterprise() {
    return (
        window as Window & {
            grecaptcha?: { enterprise?: RecaptchaEnterprise };
        }
    ).grecaptcha?.enterprise;
}

function loadScript(siteKey: string): Promise<RecaptchaEnterprise> {
    const enterprise = getEnterprise();
    if (enterprise) {
        return Promise.resolve(enterprise);
    }

    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const timeout = window.setTimeout(failed, 8000);

        function failed() {
            window.clearTimeout(timeout);
            script.remove();
            reject(new Error('Could not load reCAPTCHA'));
        }

        script.src = `https://www.google.com/recaptcha/enterprise.js?render=${encodeURIComponent(siteKey)}`;
        script.async = true;
        script.onerror = failed;
        script.onload = () => {
            const loaded = getEnterprise();
            if (!loaded) {
                failed();
                return;
            }
            window.clearTimeout(timeout);
            resolve(loaded);
        };
        document.head.append(script);
    });
}

export async function getRecaptchaToken(
    siteKey: string,
    action: string,
): Promise<string> {
    try {
        const enterprise = await loadScript(siteKey);
        return await new Promise<string>((resolve, reject) => {
            const timeout = window.setTimeout(() => {
                reject(new Error('reCAPTCHA timed out'));
            }, 8000);
            enterprise.ready(() => {
                Promise.resolve(enterprise.execute(siteKey, { action }))
                    .then(resolve, reject)
                    .finally(() => window.clearTimeout(timeout));
            });
        });
    } catch {
        throw {
            status: 'error',
            error: {
                name: 'RecaptchaUnavailable',
                statusCode: 503,
                message:
                    'Verification is temporarily unavailable. Please try again.',
                data: {},
            },
        } satisfies ApiError;
    }
}
