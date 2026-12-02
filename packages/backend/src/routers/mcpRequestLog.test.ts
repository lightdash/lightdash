import { getMcpRequestLogFields } from './mcpRequestLog';

describe('getMcpRequestLogFields', () => {
    it('reads the method of a single message', () => {
        expect(
            getMcpRequestLogFields({
                jsonrpc: '2.0',
                id: 1,
                method: 'tools/list',
                params: {},
            }),
        ).toEqual({ mcpMethods: ['tools/list'], mcpToolNames: [] });
    });

    it('reads the tool name of a tools/call and never its arguments', () => {
        const fields = getMcpRequestLogFields({
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: { name: 'query', arguments: { secret: 'customer data' } },
        });
        expect(fields).toEqual({
            mcpMethods: ['tools/call'],
            mcpToolNames: ['query'],
        });
        expect(JSON.stringify(fields)).not.toContain('customer data');
    });

    it('reads every message of a batch', () => {
        expect(
            getMcpRequestLogFields([
                { jsonrpc: '2.0', method: 'notifications/initialized' },
                {
                    jsonrpc: '2.0',
                    id: 3,
                    method: 'tools/call',
                    params: { name: 'get_lightdash_version' },
                },
                { jsonrpc: '2.0', id: 4, result: {} },
            ]),
        ).toEqual({
            mcpMethods: ['notifications/initialized', 'tools/call'],
            mcpToolNames: ['get_lightdash_version'],
        });
    });

    it.each([undefined, null, 'not json', 42, [null, 7], { method: 5 }])(
        'returns empty fields for a malformed body: %j',
        (body) => {
            expect(getMcpRequestLogFields(body)).toEqual({
                mcpMethods: [],
                mcpToolNames: [],
            });
        },
    );
});
