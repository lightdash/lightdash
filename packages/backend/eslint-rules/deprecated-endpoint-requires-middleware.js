const routeDecorators = new Set(['Get', 'Post', 'Put', 'Patch', 'Delete']);

module.exports = {
    meta: {
        type: 'problem',
        docs: {
            description:
                'A deprecated endpoint carries both @Deprecated() and the deprecation middleware.',
        },
        messages: {
            missingMiddleware:
                'a deprecated endpoint needs getDeprecatedRouteMiddleware in its @Middlewares, so calls are logged and counted',
            missingDecorator:
                'an endpoint with the deprecation middleware needs the @Deprecated() decorator',
        },
        schema: [],
    },
    create(context) {
        const { sourceCode } = context;

        const decoratorName = (decorator) => {
            const { expression } = decorator;
            const callee =
                expression.type === 'CallExpression'
                    ? expression.callee
                    : expression;
            return callee.type === 'Identifier' ? callee.name : null;
        };

        const hasDeprecatedTag = (node, decorators) =>
            [node, decorators[0]]
                .flatMap((target) => sourceCode.getCommentsBefore(target))
                .some(
                    (comment) =>
                        comment.type === 'Block' &&
                        comment.value.startsWith('*') &&
                        /@deprecated\b/.test(comment.value),
                );

        return {
            MethodDefinition(node) {
                const decorators = node.decorators ?? [];
                const names = decorators.map(decoratorName);
                if (!names.some((name) => routeDecorators.has(name))) return;

                const hasDecorator = names.includes('Deprecated');
                const hasMiddleware = decorators.some(
                    (decorator) =>
                        decoratorName(decorator) === 'Middlewares' &&
                        /deprecat/i.test(sourceCode.getText(decorator)),
                );

                if (
                    !hasMiddleware &&
                    (hasDecorator || hasDeprecatedTag(node, decorators))
                ) {
                    context.report({
                        node: node.key,
                        messageId: 'missingMiddleware',
                    });
                } else if (hasMiddleware && !hasDecorator) {
                    context.report({
                        node: node.key,
                        messageId: 'missingDecorator',
                    });
                }
            },
        };
    },
};
