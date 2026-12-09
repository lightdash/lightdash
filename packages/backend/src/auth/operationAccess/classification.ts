import { AbilityAction, CaslSubjectNames } from '@lightdash/common';

const actions: Record<AbilityAction, true> = {
    create: true,
    delete: true,
    export: true,
    impersonate: true,
    manage: true,
    promote: true,
    update: true,
    view: true,
};

export const ALL_ACTIONS = Object.keys(actions) as AbilityAction[];

export const CLASSIFIED_OPERATIONS: Partial<
    Record<CaslSubjectNames, readonly AbilityAction[]>
> = {
    AiAgent: ALL_ACTIONS,
    AiAgentDocument: ALL_ACTIONS,
    AiAgentSkill: ALL_ACTIONS,
    AiAgentThread: ALL_ACTIONS,
    AiAgentThreadContext: ['view'],
    AiDeepResearch: ['create'],
    Analytics: ['view'],
    Billing: ALL_ACTIONS,
    ChangeCsvResults: ALL_ACTIONS,
    CompileProject: ALL_ACTIONS,
    CompiledSql: ['view'],
    ComposerChart: ALL_ACTIONS,
    ContentAsCode: ALL_ACTIONS,
    ContentVerification: ALL_ACTIONS,
    CustomFields: ALL_ACTIONS,
    CustomSql: ALL_ACTIONS,
    CustomSqlTableCalculations: ALL_ACTIONS,
    Dashboard: ALL_ACTIONS,
    DashboardComments: ALL_ACTIONS,
    DataApp: ALL_ACTIONS,
    DataAppDependency: ALL_ACTIONS,
    DeletedContent: ALL_ACTIONS,
    DeployProject: ALL_ACTIONS,
    Document: ALL_ACTIONS,
    EmbedAiAgent: ['view'],
    EmbedAiAgentDebug: ['view'],
    EmbedCompiledSql: ['view'],
    EmbedCsvExport: ['view'],
    EmbedDashboardCsvExport: ['view'],
    EmbedDashboardFilterAddition: ['view'],
    EmbedDashboardFilters: ['view'],
    EmbedDashboardParameters: ['view'],
    EmbedDataApps: ['view'],
    EmbedDateZoom: ['view'],
    EmbedExplore: ['view'],
    EmbedImageExport: ['view'],
    EmbedPagePdfExport: ['view'],
    EmbedUnderlyingData: ['view'],
    Explore: ALL_ACTIONS,
    ExportCsv: ALL_ACTIONS,
    ExternalConnection: ALL_ACTIONS,
    ExternalSource: ALL_ACTIONS,
    GitIntegration: ALL_ACTIONS,
    GoogleSheets: ALL_ACTIONS,
    Group: ALL_ACTIONS,
    InviteLink: ALL_ACTIONS,
    Job: ALL_ACTIONS,
    JobStatus: ['view'],
    LiveSource: ALL_ACTIONS,
    Learn: ['view'],
    MergeQuery: ALL_ACTIONS,
    MetricsTree: ALL_ACTIONS,
    Organization: ALL_ACTIONS,
    OrganizationAiAgent: ALL_ACTIONS,
    OrganizationColorPalette: ALL_ACTIONS,
    OrganizationDesign: ALL_ACTIONS,
    OrganizationMemberProfile: ALL_ACTIONS,
    OrganizationWarehouseCredentials: ALL_ACTIONS,
    PersonalAccessToken: ALL_ACTIONS,
    PinnedItems: ALL_ACTIONS,
    PreAggregation: ALL_ACTIONS,
    Project: ALL_ACTIONS,
    ProjectHomepage: ALL_ACTIONS,
    Roadmap: ALL_ACTIONS,
    SavedChart: ALL_ACTIONS,
    ScheduledDeliveries: ALL_ACTIONS,
    SemanticViewer: ALL_ACTIONS,
    SourceCode: ALL_ACTIONS,
    Space: ALL_ACTIONS,
    SpotlightTableConfig: ALL_ACTIONS,
    SqlRunner: ALL_ACTIONS,
    SystemAnalytics: ['view'],
    Tags: ALL_ACTIONS,
    UnderlyingData: ['view'],
    User: ['impersonate'],
    Validation: ALL_ACTIONS,
    VerifiedContent: ALL_ACTIONS,
    VirtualView: ALL_ACTIONS,
};

export type OperationAccess = 'read' | 'write';

const readOperations = new Set([
    'manage:Explore',
    'manage:SqlRunner',
    'manage:ExportCsv',
    'manage:PreAggregation',
    'manage:CustomSqlTableCalculations',
    'create:Job',
]);

export const classifyOperationAccess = (
    action: string,
    subjectType: string,
): OperationAccess | null => {
    if (!Object.hasOwn(CLASSIFIED_OPERATIONS, subjectType)) return null;
    const classifiedActions =
        CLASSIFIED_OPERATIONS[subjectType as CaslSubjectNames];
    if (!classifiedActions?.includes(action as AbilityAction)) return null;
    return action === 'view' ||
        action === 'export' ||
        readOperations.has(`${action}:${subjectType}`)
        ? 'read'
        : 'write';
};

export const oauthScopeAllows = (
    scopes: readonly string[],
    action: string,
    subjectType: string,
): boolean => {
    const operation = classifyOperationAccess(action, subjectType);
    if (operation === null) return false;
    return scopes.some(
        (scope) =>
            scope === 'write' ||
            scope === 'mcp:write' ||
            (operation === 'read' &&
                (scope === 'read' || scope === 'mcp:read')),
    );
};
