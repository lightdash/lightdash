import { Ability } from '@casl/ability';
import {
    AgentCapability,
    AI_DEEP_RESEARCH_DEFAULT_LIMITS,
    AiOrganizationSettings,
    DATA_APP_ANALYSIS_DEFAULT_LIMITS,
    ForbiddenError,
    ParameterError,
    type McpProjectAccess,
} from '@lightdash/common';
import {
    fromOauth,
    fromSession,
    toSessionUser,
} from '../../auth/account/account';
import { aiCopilotConfigSchema } from '../../config/aiConfigSchema';
import * as auditLogger from '../../logging/winston';
import { AgentCapabilityPolicyModel } from '../../models/AgentCapabilityPolicyModel';
import { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import type { ModelPreset, ModelPresetProvider } from './ai/models/presets';
import {
    AiOrganizationSettingsService,
    areReviewsEnabledForSettings,
    describeRequestedAiSettingsFields,
    diffAiOrganizationSettings,
    findBaseUrlRemovalsBlockedByInstanceGateway,
    findUnconfiguredProviderKeyWrites,
    isModelConfigAvailable,
    normalizeAnalysisDefaultInstructions,
    pickReplacementDefaultModelConfig,
    validateDataAppAnalysisLimits,
    validateDeepResearchLimits,
} from './AiOrganizationSettingsService';

const settingsWithKeys: AiOrganizationSettings = {
    organizationUuid: 'org-uuid',
    aiAgentsVisible: true,
    aiAgentReviewsEnabled: false,
    aiAgentMemoryEnabled: false,
    deepResearchLimits: AI_DEEP_RESEARCH_DEFAULT_LIMITS,
    deepResearchRawSqlEnabled: false,
    mcpContentWritesEnabled: true,
    mcpAgentsEnabled: true,
    requireExplicitSlackChannelLinking: false,
    defaultAiAgentModelConfig: null,
    modelVisibility: null,
    providerApiKeysSet: {
        anthropic: true,
        google: false,
        openai: false,
        bedrock: false,
    },
    providerApiKeyHints: {
        anthropic: 'sk-ant-api03-R2D...igAA',
        google: null,
        openai: null,
        bedrock: null,
    },
    bedrockConfig: null,
    providerBaseUrls: { anthropic: null, google: null, openai: null },
};

describe('diffAiOrganizationSettings', () => {
    type Stored = Parameters<typeof diffAiOrganizationSettings>[1];
    const stored = (overrides: Record<string, unknown>) =>
        ({
            aiAgentsVisible: true,
            providerBaseUrls: { anthropic: null, google: null, openai: null },
            ...overrides,
        }) as unknown as Stored;

    it('reports only the fields whose stored value changed', () => {
        const to = {
            anthropic: null,
            google: 'https://gateway.example.com',
            openai: null,
        };
        expect(
            diffAiOrganizationSettings(
                stored({}),
                stored({ providerBaseUrls: to }),
            ),
        ).toEqual({
            providerBaseUrls: {
                from: { anthropic: null, google: null, openai: null },
                to,
            },
        });
    });

    it('clips long free text so the event fits in one log entry', () => {
        const { to } = diffAiOrganizationSettings(
            stored({ dataAppAnalysisDefaultInstructions: null }),
            stored({ dataAppAnalysisDefaultInstructions: 'x'.repeat(5000) }),
        ).dataAppAnalysisDefaultInstructions;
        expect(to).toBe(`${'x'.repeat(2000)}… (5000 chars)`);
    });

    it('clips large nested values, which a caller can store', () => {
        const junk = Object.fromEntries(
            Array.from({ length: 500 }, (_, i) => [`junk-${i}`, 1]),
        );
        const { to } = diffAiOrganizationSettings(
            stored({}),
            stored({ deepResearchLimits: junk }),
        ).deepResearchLimits;
        expect(typeof to).toBe('string');
        expect((to as string).length).toBeLessThan(2100);
    });

    it('keeps the whole diff small when many fields are large', () => {
        const big = (seed: string) =>
            Object.fromEntries(
                Array.from({ length: 12 }, (_, i) => [
                    `field${i}`,
                    seed.repeat(5000),
                ]),
            );
        const changes = diffAiOrganizationSettings(
            stored(big('a')),
            stored(big('b')),
        );
        expect(Object.keys(changes)).toHaveLength(12);
        expect(JSON.stringify(changes).length).toBeLessThan(16_000);
    });

    it('reports every set field when no settings were stored', () => {
        expect(
            diffAiOrganizationSettings(null, stored({})).aiAgentsVisible,
        ).toEqual({ from: null, to: true });
    });
});

describe('describeRequestedAiSettingsFields', () => {
    it('never echoes field names the caller invented', () => {
        expect(
            describeRequestedAiSettingsFields({
                mcpEnabled: true,
                ...{ ['x'.repeat(1000)]: 1, constructor: 1 },
            }),
        ).toEqual({ requestedFields: ['mcpEnabled'], unknownFieldCount: 2 });
    });
});

describe('validateDeepResearchLimits', () => {
    it('accepts the default limits', () => {
        expect(() =>
            validateDeepResearchLimits(AI_DEEP_RESEARCH_DEFAULT_LIMITS),
        ).not.toThrow();
    });

    it('allows positive integer values in unrecognized fields', () => {
        const limits = { ...AI_DEEP_RESEARCH_DEFAULT_LIMITS, extraLimit: 1 };

        expect(() => validateDeepResearchLimits(limits)).not.toThrow();
    });

    it.each([0, -1, 1.5, 'invalid'])(
        'rejects invalid values in unrecognized fields: %s',
        (extraLimit) => {
            const limits = { ...AI_DEEP_RESEARCH_DEFAULT_LIMITS, extraLimit };

            expect(() => validateDeepResearchLimits(limits)).toThrow(
                'extraLimit must be a positive integer',
            );
        },
    );

    it.each([
        ['maxTokens', 0],
        ['maxToolCalls', -1],
        ['maxWarehouseQueries', 0],
        ['maxSteps', 2.5],
        ['deadlineMs', 0],
    ] as const)('rejects invalid %s', (key, value) => {
        expect(() =>
            validateDeepResearchLimits({
                ...AI_DEEP_RESEARCH_DEFAULT_LIMITS,
                [key]: value,
            }),
        ).toThrow(ParameterError);
    });
});

describe('validateDataAppAnalysisLimits', () => {
    it('accepts the defaults and uncapped days', () => {
        expect(() =>
            validateDataAppAnalysisLimits(DATA_APP_ANALYSIS_DEFAULT_LIMITS),
        ).not.toThrow();
        expect(() =>
            validateDataAppAnalysisLimits({
                ...DATA_APP_ANALYSIS_DEFAULT_LIMITS,
                dailyDetectCap: null,
                dailyInvestigateCap: null,
            }),
        ).not.toThrow();
    });

    it.each([
        ['investigateMaxSteps', null],
        ['investigateMaxSteps', 0],
        ['investigateMaxWarehouseQueries', 2.5],
        ['investigateMaxWarehouseQueries', 201],
        ['dailyDetectCap', 0],
        ['dailyInvestigateCap', -1],
        ['textMaxChars', 1999],
        ['textMaxChars', 100_001],
    ] as const)('rejects %s = %s', (key, value) => {
        expect(() =>
            validateDataAppAnalysisLimits({
                ...DATA_APP_ANALYSIS_DEFAULT_LIMITS,
                [key]: value,
            }),
        ).toThrow(ParameterError);
    });

    it('accepts a raised or omitted text cap', () => {
        const { textMaxChars, ...withoutTextCap } =
            DATA_APP_ANALYSIS_DEFAULT_LIMITS;
        expect(() =>
            validateDataAppAnalysisLimits(withoutTextCap),
        ).not.toThrow();
        expect(() =>
            validateDataAppAnalysisLimits({
                ...withoutTextCap,
                textMaxChars: 100_000,
            }),
        ).not.toThrow();
    });

    it('rejects unknown limit keys', () => {
        expect(() =>
            validateDataAppAnalysisLimits({
                ...DATA_APP_ANALYSIS_DEFAULT_LIMITS,
                extra: 1,
            } as never),
        ).toThrow('Unknown limit extra');
    });
});

describe('normalizeAnalysisDefaultInstructions', () => {
    it('trims and maps blank input to null (cleared)', () => {
        expect(
            normalizeAnalysisDefaultInstructions('  British English.  '),
        ).toBe('British English.');
        expect(normalizeAnalysisDefaultInstructions('   ')).toBeNull();
        expect(normalizeAnalysisDefaultInstructions(null)).toBeNull();
    });

    it('rejects instructions beyond the length cap', () => {
        expect(() =>
            normalizeAnalysisDefaultInstructions('x'.repeat(2001)),
        ).toThrow('limited to 2000 characters');
        expect(() =>
            normalizeAnalysisDefaultInstructions('x'.repeat(2000)),
        ).not.toThrow();
    });

    it('honours a raised cap', () => {
        expect(() =>
            normalizeAnalysisDefaultInstructions('x'.repeat(2001), 5000),
        ).not.toThrow();
        expect(() =>
            normalizeAnalysisDefaultInstructions('x'.repeat(5001), 5000),
        ).toThrow('limited to 5000 characters');
    });
});

describe('findBaseUrlRemovalsBlockedByInstanceGateway', () => {
    const { providers } = aiCopilotConfigSchema.parse({
        enabled: true,
        requiresFeatureFlag: false,
        telemetryEnabled: false,
        threadDumpEnabled: false,
        debugLoggingEnabled: false,
        askAiButtonEnabled: false,
        maxQueryLimit: 100,
        runSqlMaxLimit: 100,
        defaultProvider: 'openai',
        providers: {
            anthropic: {
                apiKey: 'instance-anthropic-key',
                baseUrl: 'https://llm-gateway.example',
            },
            google: { apiKey: 'instance-google-key' },
            openai: {
                apiKey: 'instance-openai-key',
                baseUrl: 'https://openai-gateway.example',
            },
        },
    });

    it('blocks clearing an Anthropic or Google URL when the instance has a gateway', () => {
        expect(
            findBaseUrlRemovalsBlockedByInstanceGateway(
                { providerBaseUrls: { anthropic: null, google: null } },
                providers,
            ),
        ).toEqual(['anthropic']);
    });

    it('never blocks OpenAI, setting a URL, or removing the key itself', () => {
        expect(
            findBaseUrlRemovalsBlockedByInstanceGateway(
                {
                    anthropic: null,
                    providerBaseUrls: {
                        openai: null,
                        anthropic: 'https://litellm.example.com',
                    },
                },
                providers,
            ),
        ).toEqual([]);
    });
});

describe('findUnconfiguredProviderKeyWrites', () => {
    it('flags setting a key for a provider the instance does not configure', () => {
        expect(
            findUnconfiguredProviderKeyWrites(
                { anthropic: 'sk-ant-123' },
                { openai: {} },
            ),
        ).toEqual(['anthropic']);
    });

    it('allows setting a key for a configured provider', () => {
        expect(
            findUnconfiguredProviderKeyWrites(
                { openai: 'sk-123' },
                { openai: {} },
            ),
        ).toEqual([]);
    });

    it('applies the same configured-provider guard to Google keys', () => {
        expect(
            findUnconfiguredProviderKeyWrites(
                { google: 'AIza-fake-gemini-key' },
                { openai: {} },
            ),
        ).toEqual(['google']);
        expect(
            findUnconfiguredProviderKeyWrites(
                { google: 'AIza-fake-gemini-key' },
                { google: {} },
            ),
        ).toEqual([]);
    });

    it('always allows removing a key (null) regardless of instance config', () => {
        expect(
            findUnconfiguredProviderKeyWrites({ anthropic: null }, {}),
        ).toEqual([]);
    });

    it('ignores providers not present in the update', () => {
        expect(
            findUnconfiguredProviderKeyWrites(
                { openai: 'sk-123' },
                { openai: {} },
            ),
        ).toEqual([]);
    });
});

describe('areReviewsEnabledForSettings', () => {
    const on = { aiAgentReviewsEnabled: true };
    const noByo = {
        hasActiveByoKey: false,
        canJudgeOnByoKey: false,
        byoJudgeProvider: null,
    };

    it('returns false when there are no settings', () => {
        expect(areReviewsEnabledForSettings(null, noByo)).toBe(false);
    });

    it('returns false when reviews are off', () => {
        expect(
            areReviewsEnabledForSettings(
                { aiAgentReviewsEnabled: false },
                noByo,
            ),
        ).toBe(false);
    });

    it('returns true when reviews are on and no BYO key is active', () => {
        expect(areReviewsEnabledForSettings(on, noByo)).toBe(true);
    });

    it('pauses reviews when a BYO key cannot serve the review model', () => {
        expect(
            areReviewsEnabledForSettings(on, {
                hasActiveByoKey: true,
                canJudgeOnByoKey: false,
                byoJudgeProvider: null,
            }),
        ).toBe(false);
    });

    it('keeps reviews on when the BYO key can serve the review model', () => {
        expect(
            areReviewsEnabledForSettings(on, {
                hasActiveByoKey: true,
                canJudgeOnByoKey: true,
                byoJudgeProvider: 'anthropic',
            }),
        ).toBe(true);
    });
});

const preset = (
    name: string,
    modelId: string,
    supportsReasoning = true,
): ModelPreset<ModelPresetProvider> =>
    ({
        name,
        provider: 'anthropic',
        modelId,
        displayName: name,
        description: '',
        contextWindowTokens: 200000,
        supportsReasoning,
        callOptions: {},
        providerOptions: undefined,
    }) as ModelPreset<ModelPresetProvider>;

// Mirrors the real presets, where modelId is a dated variant of name.
const SONNET = preset('claude-sonnet-4-5', 'claude-sonnet-4-5-20250929');
const HAIKU = preset('claude-haiku-4-5', 'claude-haiku-4-5-20251001');
const NO_REASONING = preset('claude-legacy', 'claude-legacy', false);

describe('isModelConfigAvailable', () => {
    it('matches a default stored as the preset name', () => {
        expect(
            isModelConfigAvailable(
                { modelName: 'claude-sonnet-4-5', modelProvider: 'anthropic' },
                [SONNET, HAIKU],
            ),
        ).toBe(true);
    });

    // An exact-name comparison would miss this and silently wipe the default
    // on every visibility update.
    it('matches a default stored as the dated model id', () => {
        expect(
            isModelConfigAvailable(
                {
                    modelName: 'claude-sonnet-4-5-20250929',
                    modelProvider: 'anthropic',
                },
                [SONNET, HAIKU],
            ),
        ).toBe(true);
    });

    it('does not match once the model is filtered out', () => {
        expect(
            isModelConfigAvailable(
                { modelName: 'claude-sonnet-4-5', modelProvider: 'anthropic' },
                [HAIKU],
            ),
        ).toBe(false);
    });

    it('does not match the same model name under another provider', () => {
        expect(
            isModelConfigAvailable(
                { modelName: 'claude-sonnet-4-5', modelProvider: 'openai' },
                [SONNET],
            ),
        ).toBe(false);
    });
});

describe('pickReplacementDefaultModelConfig', () => {
    const previous = {
        modelName: 'claude-sonnet-4-5',
        modelProvider: 'anthropic',
        reasoning: true,
    };

    it('prefers the instance default when it survived the filter', () => {
        expect(
            pickReplacementDefaultModelConfig(
                [SONNET, HAIKU],
                { name: 'claude-haiku-4-5', provider: 'anthropic' },
                previous,
            ),
        ).toEqual({
            modelName: 'claude-haiku-4-5',
            modelProvider: 'anthropic',
            reasoning: true,
        });
    });

    // The whole point of returning a concrete model: visibility filters
    // listings only, so falling through to the instance default could resolve
    // to the very model the org just restricted.
    it('falls back to a remaining model when the instance default was filtered out', () => {
        expect(
            pickReplacementDefaultModelConfig(
                [HAIKU],
                { name: 'claude-sonnet-4-5', provider: 'anthropic' },
                previous,
            ),
        ).toEqual({
            modelName: 'claude-haiku-4-5',
            modelProvider: 'anthropic',
            reasoning: true,
        });
    });

    it('drops the reasoning preference on a model that cannot support it', () => {
        expect(
            pickReplacementDefaultModelConfig([NO_REASONING], null, previous),
        ).toEqual({
            modelName: 'claude-legacy',
            modelProvider: 'anthropic',
            reasoning: undefined,
        });
    });

    it('returns null when nothing remains', () => {
        expect(
            pickReplacementDefaultModelConfig([], null, previous),
        ).toBeNull();
    });
});

describe('upsertSettings model validation', () => {
    const ANTHROPIC_ONLY_CONFIG = {
        ai: {
            copilot: {
                defaultProvider: 'anthropic',
                providers: { anthropic: { modelName: 'claude-sonnet-5' } },
            },
        },
    };

    const buildService = ({
        storedVisibility = null,
        storedDefault = null,
        storedMcpAgentsEnabled,
        storedMcpContentWritesEnabled,
        organizationMcpEnabled = null,
        storedMcpProjectAccess,
        canManageAi = true,
    }: {
        storedVisibility?: unknown;
        storedDefault?: unknown;
        storedMcpAgentsEnabled?: boolean;
        storedMcpContentWritesEnabled?: boolean;
        organizationMcpEnabled?: boolean | null;
        storedMcpProjectAccess?: McpProjectAccess;
        canManageAi?: boolean;
    } = {}) => {
        const upsert = vi.fn(async (_org: string, data: unknown) => data);
        const findMcpEnabled = vi.fn(async () => organizationMcpEnabled);
        const findAiOrganizationSettings = vi.fn(async () => ({
            defaultAiAgentModelConfig: storedDefault,
            mcpProjectAccess: storedMcpProjectAccess,
            mcpAgentsEnabled: storedMcpAgentsEnabled,
            mcpContentWritesEnabled: storedMcpContentWritesEnabled,
        }));
        const getAllByOrganizationUuid = vi
            .fn()
            .mockResolvedValue([
                { projectUuid: 'project-a' },
                { projectUuid: 'project-b' },
            ]);
        const service = new AiOrganizationSettingsService({
            projectModel: { getAllByOrganizationUuid },
            featureFlagModel: {
                get: vi.fn().mockResolvedValue({ enabled: true }),
            } as Pick<FeatureFlagModel, 'get'> as FeatureFlagModel,
            aiOrganizationSettingsModel: {
                findByOrganizationUuid: findAiOrganizationSettings,
                findMcpEnabled,
                upsert,
            },
            organizationModel: {},
            commercialFeatureFlagModel: {
                get: async () => ({ enabled: true }),
            },
            lightdashConfig: ANTHROPIC_ONLY_CONFIG,
            orgAiCopilotConfigResolver: {
                // Writing modelVisibility is gated on the BYO-keys flag.
                isEnabled: async () => true,
                getOrgModelOverrides: async () => ({
                    modelVisibility: storedVisibility,
                    keyAccessibleModelIds: null,
                }),
                resolveEffectiveModelVisibilityForOrg: async (
                    _org: string,
                    submitted: unknown,
                ) => submitted,
            },
        } as never);
        // Bypass real CASL — this covers validation flow, not authorization.
        (
            service as unknown as { createAuditedAbility: () => unknown }
        ).createAuditedAbility = () => ({ can: () => canManageAi });
        return {
            service,
            upsert,
            findMcpEnabled,
            findAiOrganizationSettings,
            getAllByOrganizationUuid,
        };
    };

    const user = fromSession({
        organizationUuid: 'org-uuid',
        ability: new Ability([{ action: 'manage', subject: 'all' }]),
        abilityRules: [{ action: 'manage', subject: 'all' }],
    } as never);

    it('requires AI settings management before validating project selections', async () => {
        const { service, upsert, getAllByOrganizationUuid } = buildService({
            canManageAi: false,
        });
        await expect(
            service.upsertSettings(user, {
                mcpProjectAccess: {
                    mode: 'selected',
                    projectUuids: ['project-a'],
                },
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(upsert).not.toHaveBeenCalled();
        expect(getAllByOrganizationUuid).not.toHaveBeenCalled();
    });

    it('rejects a foreign project without writing any settings', async () => {
        const { service, upsert } = buildService();
        await expect(
            service.upsertSettings(user, {
                mcpProjectAccess: {
                    mode: 'selected',
                    projectUuids: ['foreign-project'],
                },
            }),
        ).rejects.toThrow(ParameterError);
        expect(upsert).not.toHaveBeenCalled();
    });

    it('rejects a foreign project in the AI analysis selection without writing any settings', async () => {
        const { service, upsert } = buildService();
        await expect(
            service.upsertSettings(user, {
                dataAppAnalysisProjectAccess: {
                    mode: 'selected',
                    projectUuids: ['foreign-project'],
                },
            }),
        ).rejects.toThrow(ParameterError);
        expect(upsert).not.toHaveBeenCalled();
    });

    it('deduplicates the AI analysis allow-list, audits it and ignores the MCP switch', async () => {
        const audit = vi
            .spyOn(auditLogger, 'logAuditEvent')
            .mockImplementation(() => undefined);
        try {
            const { service, upsert } = buildService({
                organizationMcpEnabled: false,
            });
            const policy = {
                mode: 'selected' as const,
                projectUuids: ['project-a'],
            };
            await service.upsertSettings(user, {
                dataAppAnalysisProjectAccess: {
                    mode: 'selected',
                    projectUuids: ['project-a', 'project-a'],
                },
            });
            expect(upsert).toHaveBeenCalledWith('org-uuid', {
                dataAppAnalysisProjectAccess: policy,
            });
            expect(audit).toHaveBeenCalledWith(
                expect.objectContaining({
                    resource: expect.objectContaining({
                        metadata: expect.objectContaining({
                            dataAppAnalysisProjectAccess: policy,
                            requestedFields: ['dataAppAnalysisProjectAccess'],
                        }),
                    }),
                    status: 'allowed',
                }),
            );
        } finally {
            audit.mockRestore();
        }
    });

    it('records a refused save with the fields that were sent', async () => {
        const audit = vi
            .spyOn(auditLogger, 'logAuditEvent')
            .mockImplementation(() => undefined);
        try {
            const { service } = buildService();
            await expect(
                service.upsertSettings(user, {
                    mcpProjectAccess: {
                        mode: 'selected',
                        projectUuids: ['foreign-project'],
                    },
                }),
            ).rejects.toThrow(ParameterError);
            expect(audit).toHaveBeenCalledWith(
                expect.objectContaining({
                    status: 'denied',
                    reason: 'Invalid MCP project selection',
                    resource: expect.objectContaining({
                        metadata: {
                            requestedFields: ['mcpProjectAccess'],
                            unknownFieldCount: 0,
                        },
                    }),
                }),
            );
        } finally {
            audit.mockRestore();
        }
    });

    it('deduplicates the allow-list and audits the saved policy', async () => {
        const audit = vi
            .spyOn(auditLogger, 'logAuditEvent')
            .mockImplementation(() => undefined);
        try {
            const { service, upsert } = buildService();
            const policy = {
                mode: 'selected' as const,
                projectUuids: ['project-a'],
            };
            await service.upsertSettings(user, {
                mcpProjectAccess: {
                    mode: 'selected',
                    projectUuids: ['project-a', 'project-a'],
                },
            });
            expect(upsert).toHaveBeenCalledWith('org-uuid', {
                mcpProjectAccess: policy,
            });
            expect(audit).toHaveBeenCalledWith(
                expect.objectContaining({
                    resource: expect.objectContaining({
                        metadata: expect.objectContaining({
                            mcpProjectAccess: policy,
                            requestedFields: ['mcpProjectAccess'],
                        }),
                    }),
                    status: 'allowed',
                }),
            );
        } finally {
            audit.mockRestore();
        }
    });

    it('allows a selected-policy echo with reordered and duplicate stored UUIDs while MCP is disabled', async () => {
        const { service } = buildService({
            organizationMcpEnabled: false,
            storedMcpProjectAccess: {
                mode: 'selected',
                projectUuids: ['project-b', 'project-a', 'project-a'],
            },
        });
        await expect(
            service.upsertSettings(user, {
                mcpProjectAccess: {
                    mode: 'selected',
                    projectUuids: ['project-a', 'project-b'],
                },
            }),
        ).resolves.toMatchObject({
            mcpProjectAccess: {
                mode: 'selected',
                projectUuids: ['project-a', 'project-b'],
            },
        });
    });

    it('rejects policy changes while MCP is disabled, allowing a default policy echo', async () => {
        const { service, upsert } = buildService({
            organizationMcpEnabled: false,
        });
        await expect(
            service.upsertSettings(user, {
                mcpProjectAccess: { mode: 'selected', projectUuids: [] },
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(upsert).not.toHaveBeenCalled();
        await expect(
            service.upsertSettings(user, { mcpProjectAccess: { mode: 'all' } }),
        ).resolves.toMatchObject({ mcpProjectAccess: { mode: 'all' } });
    });

    it.each(
        (['mcpAgentsEnabled', 'mcpContentWritesEnabled'] as const).flatMap(
            (setting) => [false, true].map((enabled) => ({ setting, enabled })),
        ),
    )(
        'rejects $setting=$enabled while organization MCP is disabled',
        async ({ setting, enabled }) => {
            const { service, upsert } = buildService({
                organizationMcpEnabled: false,
                storedMcpAgentsEnabled: !enabled,
                storedMcpContentWritesEnabled: !enabled,
            });
            await expect(
                service.upsertSettings(user, {
                    [setting]: enabled,
                    deepResearchRawSqlEnabled: true,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(upsert).not.toHaveBeenCalled();
        },
    );

    it.each([true, false, undefined])(
        'allows unchanged MCP preferences with unrelated changes when stored values are %s',
        async (stored) => {
            const { service, upsert } = buildService({
                organizationMcpEnabled: false,
                storedMcpAgentsEnabled: stored,
                storedMcpContentWritesEnabled: stored,
            });
            const update = {
                mcpAgentsEnabled: stored ?? true,
                mcpContentWritesEnabled: stored ?? true,
                aiAgentsVisible: false,
            };
            await service.upsertSettings(user, update);
            expect(upsert).toHaveBeenCalledExactlyOnceWith('org-uuid', update);
        },
    );

    it('rejects a mixed patch when only one MCP preference changes', async () => {
        const { service, upsert } = buildService({
            organizationMcpEnabled: false,
            storedMcpAgentsEnabled: true,
            storedMcpContentWritesEnabled: true,
        });
        await expect(
            service.upsertSettings(user, {
                mcpAgentsEnabled: true,
                mcpContentWritesEnabled: false,
                aiAgentsVisible: false,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(upsert).not.toHaveBeenCalled();
    });

    it('does not write preferences when the saved AI settings cannot be read', async () => {
        const { service, upsert, findAiOrganizationSettings } = buildService({
            organizationMcpEnabled: false,
        });
        findAiOrganizationSettings.mockRejectedValueOnce(
            new Error('AI settings read failed'),
        );
        await expect(
            service.upsertSettings(user, { mcpAgentsEnabled: true }),
        ).rejects.toThrow('AI settings read failed');
        expect(upsert).not.toHaveBeenCalled();
    });

    it.each([true, null])(
        'allows MCP preferences when organization consent is %s',
        async (organizationMcpEnabled) => {
            const { service, upsert } = buildService({
                organizationMcpEnabled,
            });
            await service.upsertSettings(user, { mcpAgentsEnabled: false });
            expect(upsert).toHaveBeenCalledExactlyOnceWith('org-uuid', {
                mcpAgentsEnabled: false,
            });
        },
    );

    it('keeps unrelated AI settings writable while MCP is disabled', async () => {
        const { service, upsert, findMcpEnabled } = buildService({
            organizationMcpEnabled: false,
        });
        await service.upsertSettings(user, { aiAgentsVisible: false });
        expect(upsert).toHaveBeenCalledExactlyOnceWith('org-uuid', {
            aiAgentsVisible: false,
        });
        expect(findMcpEnabled).not.toHaveBeenCalled();
    });

    it('does not write MCP preferences when organization settings cannot be read', async () => {
        const { service, upsert, findMcpEnabled } = buildService();
        findMcpEnabled.mockRejectedValueOnce(new Error('Read failed'));
        await expect(
            service.upsertSettings(user, { mcpContentWritesEnabled: true }),
        ).rejects.toThrow('Read failed');
        expect(upsert).not.toHaveBeenCalled();
    });

    it('checks AI permissions before reporting organization MCP consent', async () => {
        const { service, upsert, findMcpEnabled } = buildService({
            organizationMcpEnabled: false,
            canManageAi: false,
        });
        await expect(
            service.upsertSettings(user, { mcpAgentsEnabled: true }),
        ).rejects.toThrow(
            'Insufficient permissions to manage AI agent settings',
        );
        expect(findMcpEnabled).not.toHaveBeenCalled();
        expect(upsert).not.toHaveBeenCalled();
    });
    it('refuses an OAuth admin enabling agent admission without OAuth scope metadata', async () => {
        const { service, upsert } = buildService();
        const policy = vi
            .spyOn(AgentCapabilityPolicyModel.prototype, 'get')
            .mockResolvedValue({
                allowedGroupUuids: null,
                version: 1,
                allowedCapabilities: Object.values(AgentCapability),
            });
        const account = fromOauth(toSessionUser(user), {
            accessToken: 'token',
            client: { id: 'client' },
        });
        await expect(
            service.upsertSettings(account, { mcpAgentsEnabled: true }),
        ).rejects.toMatchObject({
            refusal: {
                reason: 'agent_capability_denied',
                settingsUrl: '/generalSettings/agentIdentity',
            },
        });
        expect(upsert).not.toHaveBeenCalled();
        policy.mockRestore();
    });

    const restrictToSonnet = {
        anthropic: { enabled: true, allowedModels: ['claude-sonnet-5'] },
    };

    it('repoints the org default at Bedrock when Bedrock is configured', async () => {
        const { service, upsert } = buildService({
            storedDefault: {
                modelName: 'claude-sonnet-5',
                modelProvider: 'anthropic',
            },
        });
        await service.upsertSettings(user, {
            providerApiKeys: {
                bedrock: {
                    apiKey: 'ABSKtest',
                    region: 'ap-northeast-1',
                    allowedModels: ['claude-sonnet-4-5', 'claude-haiku-4-5'],
                },
            },
        });
        expect(upsert).toHaveBeenCalledWith(
            'org-uuid',
            expect.objectContaining({
                defaultAiAgentModelConfig: {
                    modelName: 'claude-sonnet-4-5',
                    modelProvider: 'bedrock',
                },
            }),
        );
    });

    it('keeps an explicitly submitted default when Bedrock is configured', async () => {
        const { service, upsert } = buildService();
        await service.upsertSettings(user, {
            defaultAiAgentModelConfig: {
                modelName: 'claude-haiku-4-5',
                modelProvider: 'bedrock',
            },
            providerApiKeys: {
                bedrock: {
                    apiKey: 'ABSKtest',
                    region: 'us-east-1',
                    allowedModels: ['claude-sonnet-4-5', 'claude-haiku-4-5'],
                },
            },
        });
        expect(upsert).toHaveBeenCalledWith(
            'org-uuid',
            expect.objectContaining({
                defaultAiAgentModelConfig: {
                    modelName: 'claude-haiku-4-5',
                    modelProvider: 'bedrock',
                },
            }),
        );
    });

    it('rejects a default outside the allowed Bedrock models', async () => {
        const { service } = buildService();
        await expect(
            service.upsertSettings(user, {
                defaultAiAgentModelConfig: {
                    modelName: 'claude-opus-5',
                    modelProvider: 'bedrock',
                },
                providerApiKeys: {
                    bedrock: {
                        apiKey: 'ABSKtest',
                        region: 'us-east-1',
                        allowedModels: ['claude-sonnet-4-5'],
                    },
                },
            }),
        ).rejects.toThrow(
            'The default AI model must be one of the allowed Bedrock models',
        );
    });

    // Regression: this validation used to live inside the modelVisibility
    // branch, so a default-only request skipped it entirely — and because
    // visibility filters listings but never resolution, that default would
    // still be served.
    it('rejects a default that the ALREADY-STORED visibility hides, with no visibility in the request', async () => {
        const { service } = buildService({
            storedVisibility: restrictToSonnet,
        });
        await expect(
            service.upsertSettings(user, {
                defaultAiAgentModelConfig: {
                    modelName: 'claude-haiku-4-5',
                    modelProvider: 'anthropic',
                },
            }),
        ).rejects.toThrow(
            'The default AI model is not available under this model visibility',
        );
    });

    it('accepts a default the stored visibility allows', async () => {
        const { service, upsert } = buildService({
            storedVisibility: restrictToSonnet,
        });
        await service.upsertSettings(user, {
            defaultAiAgentModelConfig: {
                modelName: 'claude-sonnet-5',
                modelProvider: 'anthropic',
            },
        });
        expect(upsert).toHaveBeenCalled();
    });

    it('accepts any default when the org has no visibility restrictions', async () => {
        const { service, upsert } = buildService();
        await service.upsertSettings(user, {
            defaultAiAgentModelConfig: {
                modelName: 'claude-haiku-4-5',
                modelProvider: 'anthropic',
            },
        });
        expect(upsert).toHaveBeenCalled();
    });

    it('accepts clearing the default', async () => {
        const { service, upsert } = buildService({
            storedVisibility: restrictToSonnet,
        });
        await service.upsertSettings(user, {
            defaultAiAgentModelConfig: null,
        });
        expect(upsert).toHaveBeenCalled();
    });

    it('rejects invalid Deep Research limits before writing', async () => {
        const { service, upsert } = buildService();

        await expect(
            service.upsertSettings(user, {
                deepResearchLimits: {
                    maxTokens: 10_000_000,
                    maxToolCalls: 0,
                    maxWarehouseQueries: 7,
                    maxSteps: 16,
                    deadlineMs: 600_000,
                },
            }),
        ).rejects.toThrow('maxToolCalls must be a positive integer');
        expect(upsert).not.toHaveBeenCalled();
    });

    it.each([
        ['maxToolCalls', 1],
        ['maxToolCalls', 2],
        ['deadlineMs', 1],
        ['deadlineMs', 999],
        ['maxTokens', 10_000_001],
        ['maxSteps', 1_001],
        ['maxToolCalls', 1_001],
        ['maxWarehouseQueries', 1_001],
        ['deadlineMs', 3_600_001],
    ] as const)(
        'rejects out-of-range %s=%s before writing',
        async (key, value) => {
            const { service, upsert } = buildService();

            await expect(
                service.upsertSettings(user, {
                    deepResearchLimits: {
                        ...AI_DEEP_RESEARCH_DEFAULT_LIMITS,
                        [key]: value,
                    },
                }),
            ).rejects.toThrow(ParameterError);
            expect(upsert).not.toHaveBeenCalled();
        },
    );

    it.each([
        {
            maxTokens: 1,
            maxSteps: 1,
            maxToolCalls: 3,
            maxWarehouseQueries: 1,
            deadlineMs: 1_000,
        },
        {
            maxTokens: 10_000_000,
            maxSteps: 1_000,
            maxToolCalls: 1_000,
            maxWarehouseQueries: 1_000,
            deadlineMs: 3_600_000,
        },
    ])(
        'persists inclusive limit boundaries: %j',
        async (deepResearchLimits) => {
            const { service, upsert } = buildService();

            await service.upsertSettings(user, { deepResearchLimits });

            expect(upsert).toHaveBeenCalledWith('org-uuid', {
                deepResearchLimits,
            });
        },
    );

    it('forwards valid Deep Research limits to the model', async () => {
        const { service, upsert } = buildService();
        const deepResearchLimits = {
            maxTokens: 9_000_000,
            maxToolCalls: 42,
            maxWarehouseQueries: 7,
            maxSteps: 16,
            deadlineMs: 600_000,
        };

        await service.upsertSettings(user, { deepResearchLimits });

        expect(upsert).toHaveBeenCalledWith('org-uuid', {
            deepResearchLimits,
        });
    });

    it('forwards the Deep Research raw SQL policy to the model', async () => {
        const { service, upsert } = buildService();

        await service.upsertSettings(user, {
            deepResearchRawSqlEnabled: true,
        });

        expect(upsert).toHaveBeenCalledWith('org-uuid', {
            deepResearchRawSqlEnabled: true,
        });
    });

    it('repoints a stored default that the new visibility hides', async () => {
        const { service, upsert } = buildService({
            storedDefault: {
                modelName: 'claude-haiku-4-5',
                modelProvider: 'anthropic',
            },
        });
        await service.upsertSettings(user, {
            modelVisibility: restrictToSonnet,
        });
        expect(upsert.mock.calls[0][1]).toMatchObject({
            defaultAiAgentModelConfig: {
                modelName: 'claude-sonnet-5',
                modelProvider: 'anthropic',
            },
        });
    });
});

describe('converting a legacy Bedrock configuration', () => {
    const LEGACY = {
        apiKey: 'ABSKlegacy-key',
        region: 'ap-northeast-1',
        allowedModels: ['claude-sonnet-4-5'],
    };

    const buildService = ({
        existingCount = 0,
        legacy = LEGACY,
    }: {
        existingCount?: number;
        legacy?: typeof LEGACY | null;
    } = {}) => {
        const createCredential = vi.fn(
            async (_org: string, _user: string | null, _data: unknown) =>
                'new-cred-uuid',
        );
        const updateSettings = vi.fn(async () => undefined);
        const upsertSettings = vi.fn(async () => undefined);
        const service = new AiOrganizationSettingsService({
            featureFlagModel: {
                get: vi.fn().mockResolvedValue({ enabled: true }),
            } as Pick<FeatureFlagModel, 'get'> as FeatureFlagModel,
            aiOrganizationSettingsModel: {
                findDecryptedProviderApiKeys: async () =>
                    legacy ? { bedrock: legacy } : null,
                findByOrganizationUuid: async () => ({
                    defaultAiAgentModelConfig: {
                        modelName: 'gpt-6-sol',
                        modelProvider: 'openai',
                    },
                }),
                update: updateSettings,
                upsert: upsertSettings,
            },
            aiOrganizationProviderCredentialModel: {
                countByOrganizationUuid: async () => existingCount,
                create: createCredential,
                // Mirroring and default-model reconciliation read these back
                // after every lifecycle change.
                findDefaultDecrypted: async () =>
                    legacy
                        ? {
                              status: 'ok',
                              credential: {
                                  uuid: 'new-cred-uuid',
                                  organizationUuid: 'org-uuid',
                                  provider: 'bedrock',
                                  label: legacy.region,
                                  isDefault: true,
                                  config: legacy,
                              },
                          }
                        : { status: 'none' },
                findAllByOrganizationUuid: async () => ({
                    credentials: legacy
                        ? [
                              {
                                  uuid: 'new-cred-uuid',
                                  provider: 'bedrock',
                                  label: legacy.region,
                                  region: legacy.region,
                                  allowedModels: legacy.allowedModels,
                                  apiKeyHint: 'ABSK...',
                                  isDefault: true,
                              },
                          ]
                        : [],
                    unreadable: [],
                }),
            },
            organizationModel: {},
            projectModel: {},
            commercialFeatureFlagModel: {
                get: async () => ({ enabled: true }),
            },
            lightdashConfig: { ai: { copilot: { providers: {} } } },
            orgAiCopilotConfigResolver: {},
        } as never);
        (
            service as unknown as { createAuditedAbility: () => unknown }
        ).createAuditedAbility = () => ({ can: () => true });
        return { service, createCredential, updateSettings, upsertSettings };
    };

    const user = {
        organizationUuid: 'org-uuid',
        userUuid: 'user-uuid',
    } as never;

    // Without this an org that configured Bedrock before named credentials
    // could see its configuration but never edit or remove it.
    it('converts the legacy config into a managed credential', async () => {
        const { service, createCredential, upsertSettings } = buildService();
        await service.adoptLegacyProviderCredential(user);

        expect(createCredential).toHaveBeenCalledTimes(1);
        expect(createCredential.mock.calls[0][2]).toEqual({
            provider: 'bedrock',
            label: 'ap-northeast-1',
            region: 'ap-northeast-1',
            allowedModels: ['claude-sonnet-4-5'],
            apiKey: 'ABSKlegacy-key',
        });
        // Mirrored, not cleared — an N-1 pod reads only this blob.
        expect(upsertSettings).toHaveBeenCalledWith('org-uuid', {
            providerApiKeys: { bedrock: LEGACY },
        });
    });

    it('refuses when the org already manages credentials', async () => {
        const { service, createCredential } = buildService({
            existingCount: 1,
        });
        await expect(
            service.adoptLegacyProviderCredential(user),
        ).rejects.toThrow(/already manages/);
        expect(createCredential).not.toHaveBeenCalled();
    });

    it('refuses when there is no legacy configuration', async () => {
        const { service, createCredential } = buildService({ legacy: null });
        await expect(
            service.adoptLegacyProviderCredential(user),
        ).rejects.toThrow(/No legacy Bedrock/);
        expect(createCredential).not.toHaveBeenCalled();
    });
});

describe('pinning a project to a credential', () => {
    const buildService = ({
        resolution = { status: 'ok' as const, credential: {} },
        customProvidersEnabled = true,
    } = {}) => {
        const setProjectCredential = vi.fn(async () => undefined);
        const service = new AiOrganizationSettingsService({
            featureFlagModel: {
                get: vi.fn().mockResolvedValue({
                    enabled: customProvidersEnabled,
                }),
            } as Pick<FeatureFlagModel, 'get'> as FeatureFlagModel,
            aiOrganizationSettingsModel: {},
            aiOrganizationProviderCredentialModel: {
                findDecrypted: async () => resolution,
                setProjectCredential,
            },
            organizationModel: {},
            projectModel: {
                getSummary: async () => ({ organizationUuid: 'org-uuid' }),
            },
            commercialFeatureFlagModel: {
                get: async () => ({ enabled: true }),
            },
            lightdashConfig: { ai: { copilot: { providers: {} } } },
            orgAiCopilotConfigResolver: {},
        } as never);
        (
            service as unknown as { createAuditedAbility: () => unknown }
        ).createAuditedAbility = () => ({ can: () => true });
        return { service, setProjectCredential };
    };

    const user = {
        organizationUuid: 'org-uuid',
        userUuid: 'user-uuid',
    } as never;

    it('stores the pin for a readable credential', async () => {
        const { service, setProjectCredential } = buildService();
        await service.setProjectProviderCredential(user, 'project-1', 'cred-1');
        expect(setProjectCredential).toHaveBeenCalledWith(
            'project-1',
            'cred-1',
        );
    });

    it('rejects a credential that does not exist', async () => {
        const { service, setProjectCredential } = buildService({
            resolution: { status: 'none' } as never,
        });
        await expect(
            service.setProjectProviderCredential(user, 'project-1', 'cred-1'),
        ).rejects.toThrow(/not found/);
        expect(setProjectCredential).not.toHaveBeenCalled();
    });

    // Caught at pin time, not at the project's first AI request, which would
    // otherwise fail with no obvious cause.
    it('rejects an unreadable credential', async () => {
        const { service, setProjectCredential } = buildService({
            resolution: {
                status: 'unreadable',
                uuid: 'cred-1',
                label: 'Japan (Tokyo)',
            } as never,
        });
        await expect(
            service.setProjectProviderCredential(user, 'project-1', 'cred-1'),
        ).rejects.toThrow(/cannot be read/);
        expect(setProjectCredential).not.toHaveBeenCalled();
    });

    it('clears the pin without looking up a credential', async () => {
        const { service, setProjectCredential } = buildService({
            resolution: { status: 'none' } as never,
        });
        await service.setProjectProviderCredential(user, 'project-1', null);
        expect(setProjectCredential).toHaveBeenCalledWith('project-1', null);
    });

    // A pin saved while the flag is off would be inert at best and rerouted
    // at worst, so the write is refused outright — same contract as agent pins.
    it('rejects a pin while custom providers are disabled', async () => {
        const { service, setProjectCredential } = buildService({
            customProvidersEnabled: false,
        });
        await expect(
            service.setProjectProviderCredential(user, 'project-1', 'cred-1'),
        ).rejects.toThrow(/not enabled/);
        expect(setProjectCredential).not.toHaveBeenCalled();
    });

    // Cleanup must stay possible for a flag-off organization.
    it('clears the pin while custom providers are disabled', async () => {
        const { service, setProjectCredential } = buildService({
            customProvidersEnabled: false,
        });
        await service.setProjectProviderCredential(user, 'project-1', null);
        expect(setProjectCredential).toHaveBeenCalledWith('project-1', null);
    });
});

describe('credential writes while custom providers are disabled', () => {
    const buildService = () => {
        const credentialModel = {
            create: vi.fn(async () => 'new-cred-uuid'),
            update: vi.fn(async () => undefined),
            replace: vi.fn(async () => undefined),
            setDefault: vi.fn(async () => undefined),
            delete: vi.fn(async () => undefined),
            countByOrganizationUuid: vi.fn(async () => 0),
            findDefaultDecrypted: vi.fn(async () => ({
                status: 'none' as const,
            })),
            findAllByOrganizationUuid: vi.fn(async () => ({
                credentials: [],
                unreadable: [],
            })),
        };
        const service = new AiOrganizationSettingsService({
            featureFlagModel: {
                get: vi.fn().mockResolvedValue({ enabled: false }),
            } as Pick<FeatureFlagModel, 'get'> as FeatureFlagModel,
            aiOrganizationSettingsModel: {
                findDecryptedProviderApiKeys: async () => null,
                findByOrganizationUuid: async () => null,
                update: vi.fn(async () => undefined),
            },
            aiOrganizationProviderCredentialModel: credentialModel,
            organizationModel: {},
            projectModel: {},
            commercialFeatureFlagModel: {
                get: async () => ({ enabled: true }),
            },
            lightdashConfig: { ai: { copilot: { providers: {} } } },
            orgAiCopilotConfigResolver: {},
        } as never);
        (
            service as unknown as { createAuditedAbility: () => unknown }
        ).createAuditedAbility = () => ({ can: () => true });
        return { service, credentialModel };
    };

    const user = {
        organizationUuid: 'org-uuid',
        userUuid: 'user-uuid',
    } as never;

    const credentialData = {
        provider: 'bedrock' as const,
        label: 'Japan (Tokyo)',
        region: 'ap-northeast-1',
        allowedModels: ['claude-sonnet-4-5'],
        apiKey: 'ABSKkey',
    };

    // Stored org provider config is inert while the flag is off, so these
    // writes would save successfully and then silently do nothing.
    it('rejects creating a credential', async () => {
        const { service, credentialModel } = buildService();
        await expect(
            service.createProviderCredential(user, credentialData),
        ).rejects.toThrow(/not enabled/);
        expect(credentialModel.create).not.toHaveBeenCalled();
    });

    it('rejects updating a credential', async () => {
        const { service, credentialModel } = buildService();
        await expect(
            service.updateProviderCredential(user, 'cred-1', {
                label: 'renamed',
            }),
        ).rejects.toThrow(/not enabled/);
        expect(credentialModel.update).not.toHaveBeenCalled();
    });

    it('rejects replacing a credential', async () => {
        const { service, credentialModel } = buildService();
        await expect(
            service.replaceProviderCredential(user, 'cred-1', credentialData),
        ).rejects.toThrow(/not enabled/);
        expect(credentialModel.replace).not.toHaveBeenCalled();
    });

    it('rejects changing the default credential', async () => {
        const { service, credentialModel } = buildService();
        await expect(
            service.setDefaultProviderCredential(user, 'cred-1'),
        ).rejects.toThrow(/not enabled/);
        expect(credentialModel.setDefault).not.toHaveBeenCalled();
    });

    it('rejects adopting the legacy configuration', async () => {
        const { service, credentialModel } = buildService();
        await expect(
            service.adoptLegacyProviderCredential(user),
        ).rejects.toThrow(/not enabled/);
        expect(credentialModel.create).not.toHaveBeenCalled();
    });

    it('records a refused credential write in the audit log', async () => {
        const audit = vi
            .spyOn(auditLogger, 'logAuditEvent')
            .mockImplementation(() => undefined);
        try {
            const { service } = buildService();
            await expect(
                service.setDefaultProviderCredential(user, 'cred-1'),
            ).rejects.toThrow(/not enabled/);
            expect(audit).toHaveBeenCalledTimes(1);
            expect(audit).toHaveBeenCalledWith(
                expect.objectContaining({
                    status: 'denied',
                    resource: expect.objectContaining({
                        type: 'AiProviderCredential',
                        metadata: {
                            operation: 'setDefaultCredential',
                            credentialUuid: 'cred-1',
                        },
                    }),
                }),
            );
        } finally {
            audit.mockRestore();
        }
    });

    it('records a credential deletion in the audit log', async () => {
        const audit = vi
            .spyOn(auditLogger, 'logAuditEvent')
            .mockImplementation(() => undefined);
        try {
            const { service } = buildService();
            await service.deleteProviderCredential(user, 'cred-1');
            expect(audit).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'delete',
                    status: 'allowed',
                    resource: expect.objectContaining({
                        type: 'AiProviderCredential',
                        metadata: expect.objectContaining({
                            operation: 'deleteCredential',
                            credentialUuid: 'cred-1',
                        }),
                    }),
                }),
            );
        } finally {
            audit.mockRestore();
        }
    });

    // Deletion stays allowed so a flag-off organization can clean up.
    it('still deletes a credential', async () => {
        const { service, credentialModel } = buildService();
        await service.deleteProviderCredential(user, 'cred-1');
        expect(credentialModel.delete).toHaveBeenCalledWith(
            'org-uuid',
            'cred-1',
        );
    });
});

describe('validating an agent credential pin', () => {
    const credential = {
        uuid: 'cred-1',
        organizationUuid: 'org-uuid',
        provider: 'bedrock' as const,
        label: 'Japan (Tokyo)',
        isDefault: false,
        config: {
            apiKey: 'key',
            region: 'ap-northeast-1',
            allowedModels: ['claude-sonnet-4-5'],
        },
    };

    const buildService = ({
        resolution = { status: 'ok' as const, credential },
        customProvidersEnabled = true,
    } = {}) =>
        new AiOrganizationSettingsService({
            aiOrganizationSettingsModel: {},
            aiOrganizationProviderCredentialModel: {
                findDecrypted: async () => resolution,
            },
            organizationModel: {},
            projectModel: {},
            commercialFeatureFlagModel: {},
            featureFlagModel: {
                get: async () => ({ enabled: customProvidersEnabled }),
            },
            lightdashConfig: { ai: { copilot: { providers: {} } } },
            orgAiCopilotConfigResolver: {},
        } as never);

    // A pin saved while the flag is off would be inert at best and rerouted
    // at worst, so the write is refused outright.
    it('rejects a pin while custom providers are disabled', async () => {
        await expect(
            buildService({
                customProvidersEnabled: false,
            }).validateAgentProviderCredential('org-uuid', 'cred-1', null),
        ).rejects.toThrow(/not enabled/);
    });

    it('accepts a readable credential when the agent pins no model', async () => {
        await expect(
            buildService().validateAgentProviderCredential(
                'org-uuid',
                'cred-1',
                null,
            ),
        ).resolves.toBeUndefined();
    });

    it('rejects a credential that does not exist', async () => {
        await expect(
            buildService({
                resolution: { status: 'none' } as never,
            }).validateAgentProviderCredential('org-uuid', 'cred-1', null),
        ).rejects.toThrow(/not found/);
    });

    // Caught at save time, not at the agent's first prompt, which would
    // otherwise fail with no obvious cause.
    it('rejects an unreadable credential', async () => {
        await expect(
            buildService({
                resolution: {
                    status: 'unreadable',
                    uuid: 'cred-1',
                    label: 'Japan (Tokyo)',
                } as never,
            }).validateAgentProviderCredential('org-uuid', 'cred-1', null),
        ).rejects.toThrow(/cannot be read/);
    });

    it("rejects a model from another provider than the credential's", async () => {
        await expect(
            buildService().validateAgentProviderCredential(
                'org-uuid',
                'cred-1',
                { modelName: 'gpt-5.4', modelProvider: 'openai' },
            ),
        ).rejects.toThrow(/bedrock/);
    });

    it("rejects a model outside the credential's allowed models", async () => {
        await expect(
            buildService().validateAgentProviderCredential(
                'org-uuid',
                'cred-1',
                { modelName: 'claude-opus-4-8', modelProvider: 'bedrock' },
            ),
        ).rejects.toThrow(/not in the allowed models/);
    });

    it('accepts a model the credential can serve', async () => {
        await expect(
            buildService().validateAgentProviderCredential(
                'org-uuid',
                'cred-1',
                { modelName: 'claude-sonnet-4-5', modelProvider: 'bedrock' },
            ),
        ).resolves.toBeUndefined();
    });
});

describe('legacy Bedrock adoption', () => {
    const LEGACY_BEDROCK = {
        apiKey: 'ABSKlegacy-key',
        region: 'ap-northeast-1',
        allowedModels: ['claude-sonnet-4-5'],
    };

    const buildService = ({
        existingCount = 0,
        legacy = LEGACY_BEDROCK,
    }: {
        existingCount?: number;
        legacy?: typeof LEGACY_BEDROCK | null;
    } = {}) => {
        const createCredential = vi.fn(
            async (_org: string, _user: string | null, _data: unknown) =>
                'new-cred-uuid',
        );
        const updateSettings = vi.fn(async () => undefined);
        const upsertSettings = vi.fn(async () => undefined);
        const service = new AiOrganizationSettingsService({
            featureFlagModel: {
                get: vi.fn().mockResolvedValue({ enabled: true }),
            } as Pick<FeatureFlagModel, 'get'> as FeatureFlagModel,
            aiOrganizationSettingsModel: {
                findDecryptedProviderApiKeys: async () =>
                    legacy ? { bedrock: legacy } : null,
                findByOrganizationUuid: async () => ({
                    defaultAiAgentModelConfig: {
                        modelName: 'gpt-6-sol',
                        modelProvider: 'openai',
                    },
                }),
                update: updateSettings,
                upsert: upsertSettings,
            },
            aiOrganizationProviderCredentialModel: {
                countByOrganizationUuid: async () => existingCount,
                create: createCredential,
                // Mirroring and default-model reconciliation read these back
                // after every lifecycle change.
                findDefaultDecrypted: async () =>
                    legacy
                        ? {
                              status: 'ok',
                              credential: {
                                  uuid: 'new-cred-uuid',
                                  organizationUuid: 'org-uuid',
                                  provider: 'bedrock',
                                  label: legacy.region,
                                  isDefault: true,
                                  config: legacy,
                              },
                          }
                        : { status: 'none' },
                findAllByOrganizationUuid: async () => ({
                    credentials: legacy
                        ? [
                              {
                                  uuid: 'new-cred-uuid',
                                  provider: 'bedrock',
                                  label: legacy.region,
                                  region: legacy.region,
                                  allowedModels: legacy.allowedModels,
                                  apiKeyHint: 'ABSK...',
                                  isDefault: true,
                              },
                          ]
                        : [],
                    unreadable: [],
                }),
            },
            organizationModel: {},
            projectModel: {},
            commercialFeatureFlagModel: {
                get: async () => ({ enabled: true }),
            },
            lightdashConfig: { ai: { copilot: { providers: {} } } },
            orgAiCopilotConfigResolver: {},
        } as never);
        (
            service as unknown as { createAuditedAbility: () => unknown }
        ).createAuditedAbility = () => ({ can: () => true });
        return { service, createCredential, updateSettings, upsertSettings };
    };

    const user = {
        organizationUuid: 'org-uuid',
        userUuid: 'user-uuid',
    } as never;

    const newCredential = {
        provider: 'bedrock' as const,
        label: 'US (Virginia)',
        region: 'us-east-1',
        allowedModels: ['claude-sonnet-4-5'],
        apiKey: 'ABSKus-key',
    };

    // Without adoption, adding a second region would leave the original
    // org-wide config unreachable from the credential list.
    it('adopts the legacy blob as a credential before the first create', async () => {
        const { service, createCredential } = buildService();
        await service.createProviderCredential(user, newCredential);

        expect(createCredential).toHaveBeenCalledTimes(2);
        expect(createCredential.mock.calls[0][2]).toEqual({
            provider: 'bedrock',
            label: 'ap-northeast-1',
            region: 'ap-northeast-1',
            allowedModels: ['claude-sonnet-4-5'],
            apiKey: 'ABSKlegacy-key',
        });
        expect(createCredential.mock.calls[1][2]).toEqual(newCredential);
    });

    // An N-1 pod mid-rollout can only read the legacy blob. Clearing it on
    // adoption would make that pod see no Bedrock key and fall through to
    // another provider — a residency break, not just an outage. The blob is
    // mirrored to the default credential instead.
    it('keeps the legacy blob as a mirror of the default credential', async () => {
        const { service, updateSettings, upsertSettings } = buildService();
        await service.createProviderCredential(user, newCredential);

        expect(updateSettings).not.toHaveBeenCalledWith('org-uuid', {
            providerApiKeys: { bedrock: null },
        });
        expect(upsertSettings).toHaveBeenCalledWith('org-uuid', {
            providerApiKeys: { bedrock: LEGACY_BEDROCK },
        });
    });

    // Model resolution honours a pinned provider and never falls back, so a
    // default left on OpenAI while the config is Bedrock-only fails every turn.
    it('repoints the default model at the adopted Bedrock credential', async () => {
        const { service, updateSettings } = buildService();
        await service.createProviderCredential(user, newCredential);

        expect(updateSettings).toHaveBeenCalledWith('org-uuid', {
            defaultAiAgentModelConfig: {
                modelName: LEGACY_BEDROCK.allowedModels[0],
                modelProvider: 'bedrock',
            },
        });
    });

    it('does not adopt again once the org has credentials', async () => {
        const { service, createCredential, updateSettings } = buildService({
            existingCount: 2,
        });
        await service.createProviderCredential(user, newCredential);

        // Only the requested credential is created — no second adoption.
        expect(createCredential).toHaveBeenCalledTimes(1);
        // Mirroring still runs on every lifecycle change, but it must never
        // clear the blob out from under an N-1 pod.
        expect(updateSettings).not.toHaveBeenCalledWith('org-uuid', {
            providerApiKeys: { bedrock: null },
        });
    });

    it('does nothing to adopt when there is no legacy blob', async () => {
        const { service, createCredential, updateSettings, upsertSettings } =
            buildService({
                legacy: null,
            });
        await service.createProviderCredential(user, newCredential);

        expect(createCredential).toHaveBeenCalledTimes(1);
        expect(updateSettings).not.toHaveBeenCalled();
        expect(upsertSettings).not.toHaveBeenCalled();
    });

    // Regression for lightdash/lightdash#31001: an org that has never saved
    // AI settings has no settings row, so mirroring with `update` threw
    // NotFoundError after the credential row was already inserted — the API
    // returned 404 while the credential silently persisted.
    it('creates the settings row when the org has never saved AI settings', async () => {
        const { service, upsertSettings } = buildService({ legacy: null });
        const notFound = new Error('AI organization settings not found');
        // Simulate the missing-row org: update would throw, upsert must be
        // used instead.
        const updateThrowing = vi.fn(async () => {
            throw notFound;
        });
        const internals = service as unknown as {
            aiOrganizationSettingsModel: {
                update: typeof updateThrowing;
                findByOrganizationUuid: () => Promise<null>;
                findDecryptedProviderApiKeys: () => Promise<null>;
            };
            aiOrganizationProviderCredentialModel: {
                findDefaultDecrypted: () => Promise<unknown>;
            };
        };
        internals.aiOrganizationSettingsModel.update = updateThrowing;
        internals.aiOrganizationSettingsModel.findByOrganizationUuid =
            async () => null;
        internals.aiOrganizationSettingsModel.findDecryptedProviderApiKeys =
            async () => null;
        internals.aiOrganizationProviderCredentialModel.findDefaultDecrypted =
            async () => ({
                status: 'ok',
                credential: {
                    uuid: 'new-cred-uuid',
                    organizationUuid: 'org-uuid',
                    provider: 'bedrock',
                    label: newCredential.label,
                    isDefault: true,
                    config: {
                        apiKey: newCredential.apiKey,
                        region: newCredential.region,
                        allowedModels: newCredential.allowedModels,
                    },
                },
            });

        await expect(
            service.createProviderCredential(user, newCredential),
        ).resolves.toEqual({ uuid: 'new-cred-uuid' });
        expect(updateThrowing).not.toHaveBeenCalled();
        expect(upsertSettings).toHaveBeenCalledWith('org-uuid', {
            providerApiKeys: {
                bedrock: {
                    apiKey: newCredential.apiKey,
                    region: newCredential.region,
                    allowedModels: newCredential.allowedModels,
                },
            },
        });
    });
});

describe('isDeepResearchRawSqlEnabled', () => {
    const buildService = (settings: AiOrganizationSettings | null) =>
        new AiOrganizationSettingsService({
            featureFlagModel: {
                get: vi.fn().mockResolvedValue({ enabled: true }),
            } as Pick<FeatureFlagModel, 'get'> as FeatureFlagModel,
            aiOrganizationSettingsModel: {
                findByOrganizationUuid: vi.fn().mockResolvedValue(settings),
            },
        } as never);

    it('fails closed when the organization has no stored settings', async () => {
        await expect(
            buildService(null).isDeepResearchRawSqlEnabled({
                organizationUuid: 'org-uuid',
            }),
        ).resolves.toBe(false);
    });

    it.each([false, true])(
        'returns the current stored raw SQL policy when it is %s',
        async (deepResearchRawSqlEnabled) => {
            await expect(
                buildService({
                    ...settingsWithKeys,
                    deepResearchRawSqlEnabled,
                }).isDeepResearchRawSqlEnabled({
                    organizationUuid: 'org-uuid',
                }),
            ).resolves.toBe(deepResearchRawSqlEnabled);
        },
    );
});

describe('isExplicitSlackChannelLinkingRequired', () => {
    const buildService = (settings: AiOrganizationSettings | null) =>
        new AiOrganizationSettingsService({
            featureFlagModel: {
                get: vi.fn().mockResolvedValue({ enabled: true }),
            } as Pick<FeatureFlagModel, 'get'> as FeatureFlagModel,
            aiOrganizationSettingsModel: {
                findByOrganizationUuid: vi.fn().mockResolvedValue(settings),
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);

    it('returns false when the organization has no settings row', async () => {
        const service = buildService(null);
        await expect(
            service.isExplicitSlackChannelLinkingRequired('org-uuid'),
        ).resolves.toBe(false);
    });

    it('returns false when the setting is off', async () => {
        const service = buildService({
            ...settingsWithKeys,
            requireExplicitSlackChannelLinking: false,
        });
        await expect(
            service.isExplicitSlackChannelLinkingRequired('org-uuid'),
        ).resolves.toBe(false);
    });

    it('returns true when the setting is on', async () => {
        const service = buildService({
            ...settingsWithKeys,
            requireExplicitSlackChannelLinking: true,
        });
        await expect(
            service.isExplicitSlackChannelLinkingRequired('org-uuid'),
        ).resolves.toBe(true);
    });
});

describe('isDataAppContinueInAskAiEnabled', () => {
    const buildService = (
        stored: { dataAppContinueInAskAiEnabled?: boolean } | null,
    ) =>
        new AiOrganizationSettingsService({
            featureFlagModel: {
                get: vi.fn().mockResolvedValue({ enabled: true }),
            } as Pick<FeatureFlagModel, 'get'> as FeatureFlagModel,
            aiOrganizationSettingsModel: {
                findByOrganizationUuid: vi.fn().mockResolvedValue(stored),
            },
        } as never);

    it.each([
        [null, true],
        [{}, true],
        [{ dataAppContinueInAskAiEnabled: true }, true],
        [{ dataAppContinueInAskAiEnabled: false }, false],
    ])('resolves stored=%j as %s (on by default)', async (stored, expected) => {
        await expect(
            buildService(stored).isDataAppContinueInAskAiEnabled('org-uuid'),
        ).resolves.toBe(expected);
    });
});

describe('getDataAppAnalysisBlock', () => {
    const buildService = (
        consent: { enabled: boolean; projectAllowed: boolean } | null,
    ) => {
        const findDataAppAnalysisConsent = vi.fn().mockResolvedValue(consent);
        const service = new AiOrganizationSettingsService({
            aiOrganizationSettingsModel: { findDataAppAnalysisConsent },
        } as never);
        return { service, findDataAppAnalysisConsent };
    };

    it.each([
        [null, 'org_setting_disabled'],
        [{ enabled: false, projectAllowed: true }, 'org_setting_disabled'],
        // The org switch wins over the project list.
        [{ enabled: false, projectAllowed: false }, 'org_setting_disabled'],
        [{ enabled: true, projectAllowed: false }, 'project_not_enabled'],
        [{ enabled: true, projectAllowed: true }, null],
    ])('resolves consent=%j as %s', async (consent, expected) => {
        const { service, findDataAppAnalysisConsent } = buildService(consent);
        await expect(
            service.getDataAppAnalysisBlock('org-uuid', 'project-a'),
        ).resolves.toBe(expected);
        // One read decides, so a concurrent save is never seen half-applied.
        expect(findDataAppAnalysisConsent).toHaveBeenCalledTimes(1);
        expect(findDataAppAnalysisConsent).toHaveBeenCalledWith(
            'org-uuid',
            'project-a',
        );
    });
});

describe('isDataAppAnalysisProjectAllowed', () => {
    it.each([
        [null, true],
        [{ enabled: true, projectAllowed: true }, true],
        [{ enabled: true, projectAllowed: false }, false],
        // The project list is read even while the org switch is off.
        [{ enabled: false, projectAllowed: true }, true],
        [{ enabled: false, projectAllowed: false }, false],
    ])('resolves consent=%j as %s', async (consent, expected) => {
        const service = new AiOrganizationSettingsService({
            aiOrganizationSettingsModel: {
                findDataAppAnalysisConsent: vi.fn().mockResolvedValue(consent),
            },
        } as never);
        await expect(
            service.isDataAppAnalysisProjectAllowed('org-uuid', 'project-a'),
        ).resolves.toBe(expected);
    });
});

describe('toViewerProjectAccess', () => {
    const toViewerProjectAccess = (
        access: McpProjectAccess,
        {
            rules = [],
            isAnalyticsProjectEnabled = true,
        }: {
            rules?: Array<{ action: string; subject: string }>;
            isAnalyticsProjectEnabled?: boolean;
        } = {},
    ) => {
        const service = new AiOrganizationSettingsService({
            projectModel: {
                getAllByOrganizationUuid: vi.fn().mockResolvedValue([
                    { projectUuid: 'project-a', name: 'A' },
                    { projectUuid: 'project-hidden', name: 'Hidden' },
                    {
                        projectUuid: 'project-analytics',
                        name: 'Analytics',
                        provisioningSource: 'analytics',
                    },
                ]),
            },
            isAnalyticsProjectEnabled: () => isAnalyticsProjectEnabled,
        } as never);
        return (
            service as unknown as {
                toViewerProjectAccess: (
                    user: { ability: Ability },
                    organizationUuid: string,
                    access: McpProjectAccess,
                ) => Promise<McpProjectAccess>;
            }
        ).toViewerProjectAccess(
            {
                ability: new Ability([
                    {
                        action: 'view',
                        subject: 'Project',
                        conditions: {
                            projectUuid: {
                                $in: ['project-a', 'project-analytics'],
                            },
                        },
                    },
                    ...rules,
                ]),
            },
            'org-uuid',
            access,
        );
    };

    it('drops selected projects the member cannot view', async () => {
        await expect(
            toViewerProjectAccess({
                mode: 'selected',
                projectUuids: ['project-a', 'project-hidden'],
            }),
        ).resolves.toEqual({ mode: 'selected', projectUuids: ['project-a'] });
    });

    it('drops a managed analytics project from a member who can only view projects', async () => {
        await expect(
            toViewerProjectAccess({
                mode: 'selected',
                projectUuids: ['project-a', 'project-analytics'],
            }),
        ).resolves.toEqual({ mode: 'selected', projectUuids: ['project-a'] });
    });

    it('keeps a managed analytics project for a member who can view system analytics', async () => {
        const access: McpProjectAccess = {
            mode: 'selected',
            projectUuids: ['project-a', 'project-analytics'],
        };
        const rules = [{ action: 'view', subject: 'SystemAnalytics' }];
        await expect(toViewerProjectAccess(access, { rules })).resolves.toEqual(
            access,
        );
        // Not while managed analytics is unavailable on the instance.
        await expect(
            toViewerProjectAccess(access, {
                rules,
                isAnalyticsProjectEnabled: false,
            }),
        ).resolves.toEqual({ mode: 'selected', projectUuids: ['project-a'] });
    });

    it('keeps "all" as is', async () => {
        await expect(toViewerProjectAccess({ mode: 'all' })).resolves.toEqual({
            mode: 'all',
        });
    });
});
