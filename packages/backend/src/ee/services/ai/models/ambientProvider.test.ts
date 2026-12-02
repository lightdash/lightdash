import { type CopilotConfigForModel } from '.';
import { pickAmbientProvider } from './ambientProvider';

const config = (
    overrides: Pick<CopilotConfigForModel, 'defaultProvider'> & {
        byoProviders?: CopilotConfigForModel['byoProviders'];
    },
) =>
    ({
        providers: {
            anthropic: { apiKey: 'anthropic-key' },
            openai: { apiKey: 'openai-key' },
        },
        ...overrides,
    }) as CopilotConfigForModel;

describe('pickAmbientProvider', () => {
    it('uses the instance Anthropic key when the org brings no keys', () => {
        const managed = config({ defaultProvider: 'openai' });
        expect(pickAmbientProvider(managed)).toBe('anthropic');
    });

    it("uses the org's Anthropic key when it brings one", () => {
        const byo = config({
            defaultProvider: 'openai',
            byoProviders: ['openai', 'anthropic'],
        });
        expect(pickAmbientProvider(byo)).toBe('anthropic');
    });

    it('never uses the instance Anthropic key for an org that only brought another provider', () => {
        const byo = config({
            defaultProvider: 'openai',
            byoProviders: ['openai'],
        });
        expect(pickAmbientProvider(byo)).toBe('openai');
    });

    it('falls back to the default provider when no Anthropic key is configured', () => {
        const bedrock = {
            providers: { bedrock: { apiKey: 'bedrock-key' } },
            defaultProvider: 'bedrock',
            byoProviders: ['bedrock'],
        } as CopilotConfigForModel;
        expect(pickAmbientProvider(bedrock)).toBe('bedrock');
    });
});
