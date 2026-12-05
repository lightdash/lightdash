import {
    LIVE_INTEGRATION_CATALOG,
    type CreateExternalConnection,
    type ExternalConnection,
    type ExternalConnectionApiSource,
    type UpdateExternalConnection,
} from '@lightdash/common';
import { useForm } from '@mantine/form';

/** One of the fields an account id is entered through. */
export type AccountPart = {
    label: string;
    description: string;
    placeholder: string;
    /** Tags hold a comma-separated list. */
    kind: 'text' | 'tags';
    invalidMessage: string;
    isValid: (value: string) => boolean;
    /** Tidies what was typed or pasted, so it can't spill into another part. */
    clean?: (value: string) => string;
};

/** Several fields shown in place of one; together they make the account id. */
export type AccountParts = {
    fields: AccountPart[];
    split: (accountId: string) => string[];
    join: (values: string[]) => string;
};

/**
 * A live source connected with one account id and one API token. Every
 * integration of this kind is a form definition and shares the dialog.
 */
export type TokenLiveSourceForm = {
    /** The API host, or how the token picks it when the API has regions. */
    origin: string | ((token: string) => string);
    /** Null when the token alone decides what the source reads. */
    account: {
        label: string;
        description: string;
        placeholder: string;
        invalidMessage: string;
        /** Accepts the forms the provider's own UI shows the id in. */
        normalize: (value: string) => string;
        isValid: (normalizedValue: string) => boolean;
        parts?: AccountParts;
    } | null;
    tokenLabel: string;
    /** Shown under the token field; defaults to "Read access is enough". */
    tokenHint?: string;
    /**
     * The header the API reads the key from, for APIs that don't take a
     * bearer token. Absent, the token is sent as `Authorization: Bearer`.
     */
    apiKeyHeader?: string;
    /**
     * Sign-in settings the account id decides, for sources whose token is an
     * OAuth client secret. Absent, the token is sent as is.
     */
    getAuth?: (
        accountId: string,
    ) => Pick<
        CreateExternalConnection,
        | 'type'
        | 'oauthTokenUrl'
        | 'oauthClientId'
        | 'oauthClientAuthMethod'
        | 'oauthScopes'
    >;
    /** A saved source's settings, when editing it, so settings outside the form stay. */
    toApiSource: (
        accountId: string,
        existing?: ExternalConnectionApiSource,
    ) => ExternalConnectionApiSource;
    /** The account id of a saved source, or blank for another integration's. */
    getAccountId: (connection: ExternalConnection) => string;
    /** The server pins the access rules for live sources; these match them. */
    getAccess: (
        accountId: string,
    ) => Pick<
        CreateExternalConnection,
        'allowedMethods' | 'allowedPathPrefixes' | 'allowedContentTypes'
    >;
    /** A small read that proves the token reaches the account; none when the integration calls nothing. */
    getTestRequest?: (accountId: string) => {
        method: 'GET' | 'POST';
        path: string;
        query: Record<string, string>;
    };
};

export type TokenLiveSourceValues = {
    name: string;
    accountId: string;
    token: string;
};

/** A saved token stays when the field is blank. */
export const useTokenLiveSourceForm = (
    form: TokenLiveSourceForm,
    connection: ExternalConnection | null,
) =>
    useForm<TokenLiveSourceValues>({
        initialValues: connection
            ? {
                  name: connection.name,
                  accountId: form.getAccountId(connection),
                  token: '',
              }
            : {
                  name: LIVE_INTEGRATION_CATALOG[form.toApiSource('').connector]
                      .defaultName,
                  accountId: '',
                  token: '',
              },
        validate: {
            name: (value) =>
                value.trim().length === 0 ? 'Give it a name' : null,
            accountId: (value) =>
                !form.account ||
                form.account.isValid(form.account.normalize(value))
                    ? null
                    : form.account.invalidMessage,
            token: (value) =>
                !connection && value.trim().length === 0
                    ? `Paste the ${form.tokenLabel.toLowerCase()}`
                    : null,
        },
    });

/** The account id as the API takes it; blank for forms without one. */
export const normalizeAccountId = (form: TokenLiveSourceForm, value: string) =>
    form.account ? form.account.normalize(value) : '';

const toOrigin = (form: TokenLiveSourceForm, token: string) =>
    typeof form.origin === 'function' ? form.origin(token) : form.origin;

export const toTokenLiveSourceCreatePayload = (
    form: TokenLiveSourceForm,
    values: TokenLiveSourceValues,
): CreateExternalConnection => {
    const accountId = normalizeAccountId(form, values.accountId);
    return {
        name: values.name.trim(),
        ...(form.getAuth
            ? form.getAuth(accountId)
            : form.apiKeyHeader
              ? {
                    type: 'api_key',
                    apiKeyName: form.apiKeyHeader,
                    apiKeyLocation: 'header',
                }
              : { type: 'bearer_token' }),
        origin: toOrigin(form, values.token.trim()),
        secret: values.token.trim(),
        apiSource: form.toApiSource(accountId),
        ...form.getAccess(accountId),
        allowBrowserImages: false,
        allowDataAppBuilderLinking: false,
        forwardUserIdentity: false,
        instructions: null,
    };
};

export const toTokenLiveSourceUpdatePayload = (
    form: TokenLiveSourceForm,
    values: TokenLiveSourceValues,
    existing?: ExternalConnectionApiSource,
): UpdateExternalConnection => {
    const token = values.token.trim();
    const accountId = normalizeAccountId(form, values.accountId);
    return {
        name: values.name.trim(),
        apiSource: form.toApiSource(accountId, existing),
        // The account id can name another app, so its sign-in goes with it
        ...(form.getAuth ? form.getAuth(accountId) : {}),
        ...(token ? { secret: token } : {}),
        // A new token can belong to another region; the origin goes with it
        ...(token && typeof form.origin === 'function'
            ? { origin: form.origin(token) }
            : {}),
    };
};
