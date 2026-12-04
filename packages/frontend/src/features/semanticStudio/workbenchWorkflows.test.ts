import { describe, expect, it } from 'vitest';
import { DBT_WORKFLOW, DRAFT_WORKFLOW } from './workbenchWorkflows';

type FactsInput = Parameters<typeof DRAFT_WORKFLOW.facts>[0];

const input = (overrides: Partial<FactsInput>): FactsInput => ({
    hasChat: true,
    view: null,
    isGithubProject: false,
    canAskForModels: false,
    hasCheckout: false,
    routeWorkspace: null,
    isRouteCheckedOut: false,
    isOnChangePage: false,
    pullRequest: null,
    pendingChange: null,
    proposal: [],
    hasDraft: false,
    isBuildingFirstModel: false,
    isReviewingDraft: false,
    ...overrides,
});

describe('the Code option', () => {
    // With the editing flag off the status is never read, so the project is taken to keep a draft and there is no chat
    it('is not offered on a draft project without chat, where the code pane never shows', () => {
        const facts = DRAFT_WORKFLOW.facts(
            input({ hasChat: false, view: 'code' }),
        );
        expect(facts.isCode).toBe(false);
        expect(facts.canOpenCode).toBe(false);
    });

    it('is offered on a draft project with chat, where it opens the code pane', () => {
        expect(DRAFT_WORKFLOW.facts(input({})).canOpenCode).toBe(true);
        expect(DRAFT_WORKFLOW.facts(input({ view: 'code' })).isCode).toBe(true);
    });

    it('is not offered on a GitHub dbt project to someone who cannot edit, where Sources never shows', () => {
        const facts = DBT_WORKFLOW.facts(
            input({ hasChat: false, isGithubProject: true, view: 'sources' }),
        );
        expect(facts.readsSources).toBe(false);
        expect(facts.canOpenCode).toBe(false);
    });

    it('is offered on a GitHub dbt project with chat, and on no other host', () => {
        expect(
            DBT_WORKFLOW.facts(input({ isGithubProject: true })).canOpenCode,
        ).toBe(true);
        expect(
            DBT_WORKFLOW.facts(input({ isGithubProject: false })).canOpenCode,
        ).toBe(false);
    });
});
