import {
    buildLiveExploreDefinitions,
    type LiveDefaultModel,
    type LiveModelDimension,
    type LiveModels,
} from '../../sdk';
import { ATTIO_MAX_RECORDS } from './api';
import { ATTIO_TABLES } from './catalog';

const ATTIO_RECORDS_HINT = `Read live, one row per record; a query lists at most ${ATTIO_MAX_RECORDS.toLocaleString('en-US')} records. There is no Count metric: count or sum by aggregating rows in the query. Multi-select attributes join several values with commas. Owner name fields are empty when the access token lacks the user_management:read scope.`;

/** The record's ID, link and creation day, as every object's model names them. */
const RECORD_DIMENSIONS: LiveModelDimension[] = [
    {
        column: 'record_id',
        label: 'Record ID',
        description: "Attio's ID for the record.",
    },
    {
        column: 'web_url',
        label: 'URL',
        description: 'Link to open the record in Attio.',
    },
    {
        column: 'created_at',
        label: 'Created',
        description: 'Day the record was created, in UTC.',
    },
];

/** A default model of one Attio object's records, with the fields every record has. */
const toAttioObjectModel = ({
    name,
    label,
    description,
}: Pick<
    LiveDefaultModel,
    'name' | 'label' | 'description'
>): LiveDefaultModel => ({
    name,
    table: name,
    label,
    description,
    aiHint: ATTIO_RECORDS_HINT,
    dimensions: RECORD_DIMENSIONS,
    metrics: [],
});

/** Companies first: an integration's first explore is its main one. */
export const ATTIO_MODELS: LiveDefaultModel[] = [
    toAttioObjectModel({
        name: 'companies',
        label: 'Companies',
        description:
            'Company records in Attio, one row per company, with their attributes.',
    }),
    toAttioObjectModel({
        name: 'people',
        label: 'People',
        description:
            'People records in Attio, one row per person, with their attributes.',
    }),
    toAttioObjectModel({
        name: 'deals',
        label: 'Deals',
        description:
            'Deal records in Attio, one row per deal, with their attributes.',
    }),
    toAttioObjectModel({
        name: 'users',
        label: 'Users',
        description:
            "User records in Attio (users of your product, from Attio's Users object), one row per user, with their attributes.",
    }),
    toAttioObjectModel({
        name: 'workspaces',
        label: 'Workspaces',
        description:
            "Workspace records in Attio (your product's customer workspaces, from Attio's Workspaces object), one row per workspace, with their attributes.",
    }),
];

export const ATTIO_EXPLORES = buildLiveExploreDefinitions(
    { tables: ATTIO_TABLES },
    ATTIO_MODELS,
);

export const [
    ATTIO_COMPANIES_EXPLORE,
    ATTIO_PEOPLE_EXPLORE,
    ATTIO_DEALS_EXPLORE,
    ATTIO_USERS_EXPLORE,
    ATTIO_WORKSPACES_EXPLORE,
] = ATTIO_EXPLORES;

const MULTISELECT_HINT =
    'Multi-select attribute: values are joined with commas.';

const MEMBER_NAME_HINT =
    'Empty when the access token lacks the user_management:read scope, or when the actor is not a workspace member.';

/**
 * A custom object's explore starts off, and the AI agent is told how a
 * multi-select attribute and an owner's name read; the rest is the default
 * model over the catalog.
 */
export const attioModels: LiveModels = {
    declared: ATTIO_MODELS,
    describeTable: () => ({ onByDefault: false, aiHint: ATTIO_RECORDS_HINT }),
    describeColumn: ({ multiple, derived }) => {
        const aiHint = [
            multiple ? MULTISELECT_HINT : '',
            derived?.as === 'name' ? MEMBER_NAME_HINT : '',
        ]
            .filter(Boolean)
            .join(' ');
        return aiHint ? { aiHint } : {};
    },
};
