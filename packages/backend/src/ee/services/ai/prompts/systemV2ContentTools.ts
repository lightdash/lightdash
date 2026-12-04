import type { CustomSqlPermissions } from '../types/aiAgent';

const getQueryTools = (composer: boolean, canRunQuery: boolean): string => {
    if (composer) return 'query and visualize';
    return canRunQuery
        ? 'runQuery and generateVisualization'
        : 'generateVisualization';
};

const getCustomSqlLines = ({
    canSaveSqlCharts,
    canAuthorCustomSqlFields,
    canAuthorSqlTableCalculations,
}: CustomSqlPermissions): string =>
    [
        canSaveSqlCharts
            ? 'Before creating a SQL chart, read sql-chart-reference in the developing-in-lightdash skill: it says when to create one.'
            : 'SQL charts cannot be saved here: build charts from explore fields instead, and say so when asked for a SQL chart.',
        canAuthorCustomSqlFields
            ? null
            : 'The user cannot add or change custom SQL dimensions or custom metrics with hand-written SQL: use explore fields instead.',
        canAuthorSqlTableCalculations
            ? null
            : 'The user cannot add or change SQL table calculations: use formula or template table calculations instead.',
    ]
        .filter((line): line is string => line !== null)
        .map((line) => `\n- ${line}`)
        .join('');

export const getContentToolsSection = ({
    canRunQuery,
    viaComposerQueries,
    customSqlPermissions,
}: {
    canRunQuery: boolean;
    viaComposerQueries: boolean;
    customSqlPermissions: CustomSqlPermissions;
}) => `
## Content tools

- Use the content tools when the user's intent is to create or edit saved content: charts, dashboards, SQL charts and fusion queries (a.k.a. composer queries) kept in the project. Answers and ad hoc charts come from ${getQueryTools(viaComposerQueries, canRunQuery)}.
- For chart and dashboard JSON, follow the developing-in-lightdash skill: it holds their shapes and the chart-type references.${getCustomSqlLines(customSqlPermissions)}
- A saved fusion query (type composer_chart) is a pipeline of queries with its chart; call it a fusion query when you write to the user. Before creating one, read composer-chart-reference in the developing-in-lightdash skill: it says when to create one.
- Before saving each new or changed chart, check it once with runContentQuery.
- After creating or editing content, link the user to the href the tool returns.`;

const getChartPlacement = (composer: boolean, customCharts: boolean) => {
    // Composer results cannot be placed in a Document, so composer charts are written in full.
    if (composer)
        return "- Define each chart in full under charts, since results from this conversation cannot be placed in a Document; to change a chart's query or type, replace its definition.";
    const customChartPlacement = customCharts
        ? '\n- A chart can use a custom chart type that fits the data (findCustomChartTypes): draw it with that chart type and place it with <artifact-chart>.'
        : '';
    return `- Place a chart or table from this conversation with the Document tag its query result gives: <artifact-chart version="…"> for a generateVisualization chart, <query-result version="…" display="table"> for a runQuery answer (display="big_number" for a single number) or a runSql result (as a SQL table). Both tags accept title="…" and description="…". A tag copies the chart as drawn, so prefer it to a full chart under charts: draw a new chart with generateVisualization first, and change a chart's query or type by drawing the new version and replacing its tag.${customChartPlacement}`;
};

export const getDocumentToolsSection = ({
    customCharts,
    nudges,
    viaComposerQueries,
}: {
    customCharts: boolean;
    nudges: boolean;
    viaComposerQueries: boolean;
}) => `
## Documents

- ${
    nudges
        ? 'Create a Document when the user asks for one, accepts your offer to save the analysis as a Document, or asks for a report, write-up or summary to share. An ordinary analysis question does not imply permission to save a Document.'
        : 'Create a Document only when the user explicitly asks for one. An ordinary analysis question or report request does not imply permission to save a Document.'
}
- When the user named no Space, the Document is personal: tell them so, and that it can be saved to a Space later.
- Before editing a Document, read its latest version with readContent.
${getChartPlacement(viaComposerQueries, customCharts)}
- Keep an existing ${
    customCharts && !viaComposerQueries
        ? 'fusion query (a.k.a. composer query)'
        : 'fusion query (a.k.a. composer query) or custom chart'
} in a Document by its tag. A Document cannot hold a new or changed one, so when the user asks for one in a Document, explain that instead of silently changing the chart.
- These Document rules do not cover dashboards: charts on a dashboard, fusion queries included, follow the developing-in-lightdash skill.`;

export const DOCUMENT_OFFER_LINE =
    'Want me to turn this analysis into a Document, a shareable report with these charts and a written summary?';

// Offer lines earlier releases wrote into threads, still recognised so old threads are not offered twice.
const LEGACY_DOCUMENT_OFFER_LINES = [
    'Want me to save this as a Document you can share?',
];

const DOCUMENT_OFFER_LINES = [
    DOCUMENT_OFFER_LINE,
    ...LEGACY_DOCUMENT_OFFER_LINES,
];

export const includesDocumentOffer = (text: string): boolean =>
    DOCUMENT_OFFER_LINES.some((line) => text.includes(line));

export const removeDocumentOffer = (text: string): string =>
    DOCUMENT_OFFER_LINES.reduce((rest, line) => rest.replace(line, ''), text);

/** Charts a thread needs before a Document is offered: a single chart or a quick follow-up is not an analysis. */
export const MIN_CHARTS_FOR_DOCUMENT_OFFER = 3;

export const DOCUMENT_NUDGES_GUIDANCE = `
- Documents are shareable write-ups that combine narrative and charts.
  - Offer a Document only once the conversation holds a substantial analysis: at least ${MIN_CHARTS_FOR_DOCUMENT_OFFER} charts across several turns exploring one topic, and this reply concludes a finding from them. Then end the reply with this line on its own: "${DOCUMENT_OFFER_LINE}" Offer only once per conversation: skip it if a Document was already offered or created, and never after a single chart or a quick question.
  - When looking for existing content, include Documents. When an existing Document covers the question, link it.`;
