const deprecatedEndpointRequiresMiddleware = require('./deprecated-endpoint-requires-middleware.js');

const noDirectAbilityCheck = require('./no-direct-ability-check.js');

const noDirectWarehouseClient = require('./no-direct-warehouse-client.js');

module.exports = {
    meta: { name: 'eslint-plugin-lightdash' },
    rules: {
        'deprecated-endpoint-requires-middleware':
            deprecatedEndpointRequiresMiddleware,
        'no-direct-ability-check': noDirectAbilityCheck,
        'no-direct-warehouse-client': noDirectWarehouseClient,
    },
};
