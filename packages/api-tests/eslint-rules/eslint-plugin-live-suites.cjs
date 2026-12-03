// `**/api/...` is a Playwright route mock, which stays in one browser.
const FLAG_URL = /(?<!\*\*\/)api\/v2\/feature-flag/;

const noFeatureFlagApi = {
    meta: {
        type: 'problem',
        docs: {
            description:
                'Keep live suites off the feature flag API, whose overrides apply to the whole shared organization.',
        },
        messages: {
            noFeatureFlagApi:
                'Flag overrides apply to the whole organization, which other suites are using. Previews have flags on already; cover other flag states in a unit test.',
        },
        schema: [],
    },
    create(context) {
        const check = (node, text) => {
            if (FLAG_URL.test(text))
                context.report({ node, messageId: 'noFeatureFlagApi' });
        };
        return {
            Literal: (node) => {
                if (typeof node.value === 'string') check(node, node.value);
            },
            TemplateElement: (node) => check(node, node.value.raw),
        };
    },
};

module.exports = {
    meta: { name: 'eslint-plugin-live-suites' },
    rules: { 'no-feature-flag-api': noFeatureFlagApi },
};
