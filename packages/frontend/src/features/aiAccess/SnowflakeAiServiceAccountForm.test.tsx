import {
    SnowflakeAuthenticationType,
    WarehouseTypes,
    type AiServiceAccountSlot,
    type ApiAiServiceAccountSaveResponse,
} from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedLightdashApi } from '../../api';
import { mockedLightdashApi } from '../../testing/mockedLightdashApi';
import { renderWithProviders } from '../../testing/testUtils';
import { SnowflakeAiServiceAccountForm } from './SnowflakeAiServiceAccountForm';

vi.mock('../../api');
vi.mock('../../hooks/toaster/useToaster', () => ({
    default: () => ({ showToastSuccess: vi.fn(), showToastApiError: vi.fn() }),
}));
const pem = '-----BEGIN PRIVATE KEY-----\nYWJj\n-----END PRIVATE KEY-----';
const observation = {
    ok: true,
    principal: 'OBSERVED_USER',
    observed: { currentUser: 'OBSERVED_USER', currentRole: 'OBSERVED_ROLE' },
    message: 'Connection works.',
    checkedAt: new Date('2026-10-09T12:00:00Z'),
};
const slot = { identityUuid: 'generation' } as AiServiceAccountSlot;
class StubFileReader {
    result: string | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    abort = vi.fn();
    readAsText = vi.fn();
    constructor() {
        readers.push(this);
    }
}
let readers: StubFileReader[] = [];
const setup = () => {
    const client = new QueryClient({
        defaultOptions: { mutations: { retry: false } },
    });
    const onClose = vi.fn();
    const onSaved = vi.fn();
    const view = renderWithProviders(
        <QueryClientProvider client={client}>
            <SnowflakeAiServiceAccountForm
                projectUuid="project"
                onClose={onClose}
                onSaved={onSaved}
            />
        </QueryClientProvider>,
    );
    return { ...view, client, onClose, onSaved };
};
const change = (label: string, value: string) =>
    fireEvent.change(
        screen.getByLabelText(label, {
            exact: false,
            selector: 'input, textarea',
        }),
        { target: { value } },
    );
const fill = () => {
    change('User', 'submitted_user');
    change('Role', 'submitted_role');
    change('Warehouse', 'warehouse');
    fireEvent.click(screen.getByLabelText('Paste key'));
    change('Private key', pem);
};
const upload = (name = 'agent.p8') =>
    fireEvent.change(document.querySelector('input[type="file"]')!, {
        target: { files: [new File(['key'], name)] },
    });
const save = () => screen.getByRole('button', { name: 'Test and save' });
const fileInput = () =>
    screen.getByLabelText('Private key', { exact: false, selector: 'button' });
beforeEach(() => {
    vi.clearAllMocks();
    readers = [];
    vi.stubGlobal('FileReader', StubFileReader);
    mockedLightdashApi.mockResolvedValue(observation);
    mockedLightdashApi.response.mockResolvedValue({
        status: 'ok',
        results: slot,
        verification: observation,
    } as ApiAiServiceAccountSaveResponse);
});
afterEach(() => vi.unstubAllGlobals());

describe('Snowflake AI service account form', () => {
    it.each(['Upload file', 'Paste key'])(
        'labels the private key before the mode control and %s input',
        (mode) => {
            setup();
            fireEvent.click(screen.getByLabelText(mode));
            const label = screen.getByText('Private key');
            const control = screen.getByLabelText('Private key input');
            const input = screen.getByLabelText('Private key', {
                exact: false,
                selector: mode === 'Paste key' ? 'textarea' : 'button',
            });
            expect(input).toHaveAccessibleName('Private key');
            expect(label.compareDocumentPosition(control)).toBe(
                Node.DOCUMENT_POSITION_FOLLOWING,
            );
            expect(control.compareDocumentPosition(input)).toBe(
                Node.DOCUMENT_POSITION_FOLLOWING,
            );
        },
    );
    it('names each blank required field when Test and save is clicked', () => {
        setup();
        fill();
        expect(save()).toBeEnabled();
        for (const [label, message] of [
            ['User', 'Enter a user.'],
            ['Role', 'Enter a role.'],
            ['Warehouse', 'Enter a warehouse.'],
            ['Private key', 'Upload or paste the private key.'],
        ]) {
            const field = screen.getByLabelText(label, {
                exact: false,
                selector: 'input, textarea',
            }) as HTMLInputElement;
            const previous = field.value;
            change(label, ' ');
            fireEvent.click(save());
            expect(screen.getByText(message)).toBeVisible();
            change(label, previous);
            expect(screen.queryByText(message)).not.toBeInTheDocument();
        }
        expect(sharedLightdashApi).not.toHaveBeenCalled();
        expect(sharedLightdashApi.response).not.toHaveBeenCalled();
    });
    it('accepts an encrypted PKCS#1 PEM with traditional headers and sends the key unchanged', async () => {
        const { privateKey } = generateKeyPairSync('rsa', {
            modulusLength: 2048,
        });
        const encryptedPem = privateKey
            .export({
                format: 'pem',
                type: 'pkcs1',
                cipher: 'aes-256-cbc',
                passphrase: 'passphrase',
            })
            .toString();
        expect(encryptedPem).toContain('BEGIN RSA PRIVATE KEY');
        expect(encryptedPem).toContain('Proc-Type: 4,ENCRYPTED');
        expect(encryptedPem).toContain('DEK-Info:');
        setup();
        fill();
        change('Private key', encryptedPem);
        change('Passphrase (optional)', 'passphrase');
        expect(save()).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Test' })).toBeEnabled();
        fireEvent.click(save());
        await waitFor(() =>
            expect(sharedLightdashApi.response).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: JSON.stringify({
                        type: WarehouseTypes.SNOWFLAKE,
                        authenticationType:
                            SnowflakeAuthenticationType.PRIVATE_KEY,
                        user: 'submitted_user',
                        privateKey: encryptedPem,
                        privateKeyPass: 'passphrase',
                        role: 'submitted_role',
                        warehouse: 'warehouse',
                    }),
                }),
            ),
        );
    });
    it.each([
        '-----BEGIN PRIVATE KEY-----\n   \n-----END PRIVATE KEY-----',
        '-----BEGIN PRIVATE KEY-----\nYWJj\n-----END RSA PRIVATE KEY-----',
    ])('rejects empty or mismatched PEM envelopes: %s', (invalid) => {
        setup();
        fill();
        change('Private key', invalid);
        fireEvent.click(save());
        expect(
            screen.getByText('Paste the whole private key', { exact: false }),
        ).toBeVisible();
        expect(sharedLightdashApi.response).not.toHaveBeenCalled();
    });
    it('saves without a prior Test and returns the server observation', async () => {
        const { onSaved, onClose } = setup();
        fill();
        fireEvent.click(save());
        await waitFor(() =>
            expect(onSaved).toHaveBeenCalledWith(
                slot,
                'OBSERVED_USER with role OBSERVED_ROLE',
                observation,
            ),
        );
        expect(sharedLightdashApi.response).toHaveBeenCalledWith({
            version: 'v2',
            url: '/projects/project/ai-access/service-account',
            method: 'PUT',
            sensitive: true,
            body: JSON.stringify({
                type: WarehouseTypes.SNOWFLAKE,
                authenticationType: SnowflakeAuthenticationType.PRIVATE_KEY,
                user: 'submitted_user',
                privateKey: pem,
                privateKeyPass: null,
                role: 'submitted_role',
                warehouse: 'warehouse',
            }),
        });
        expect(sharedLightdashApi).not.toHaveBeenCalled();
        expect(onClose).toHaveBeenCalledOnce();
    });
    it.each([
        'User',
        'Role',
        'Warehouse',
        'Private key',
        'Passphrase (optional)',
    ])(
        'clears the submitted test observation when %s changes',
        async (label) => {
            setup();
            fill();
            fireEvent.click(screen.getByRole('button', { name: 'Test' }));
            expect(await screen.findByRole('status')).toHaveTextContent(
                'Signs in as OBSERVED_USER with role OBSERVED_ROLE',
            );
            change(label, 'changed');
            expect(screen.queryByRole('status')).not.toBeInTheDocument();
        },
    );
    it('sends exact values and explicitly clears an empty passphrase', async () => {
        setup();
        fill();
        change('Passphrase (optional)', ' spaces stay ');
        fireEvent.click(screen.getByRole('button', { name: 'Test' }));
        await screen.findByRole('status');
        expect(sharedLightdashApi).toHaveBeenLastCalledWith(
            expect.objectContaining({
                sensitive: true,
                body: JSON.stringify({
                    credentials: {
                        type: WarehouseTypes.SNOWFLAKE,
                        authenticationType:
                            SnowflakeAuthenticationType.PRIVATE_KEY,
                        user: 'submitted_user',
                        privateKey: pem,
                        privateKeyPass: ' spaces stay ',
                        role: 'submitted_role',
                        warehouse: 'warehouse',
                    },
                }),
            }),
        );
        change('Passphrase (optional)', '');
        fireEvent.click(save());
        await waitFor(() =>
            expect(sharedLightdashApi.response).toHaveBeenCalled(),
        );
        expect(
            JSON.parse(
                mockedLightdashApi.response.mock.calls[0][0].body as string,
            ).privateKeyPass,
        ).toBeNull();
    });
    it('retains all values on failure and disables modal actions while saving', async () => {
        let reject: (reason: unknown) => void = () => {};
        mockedLightdashApi.response.mockImplementation(
            () =>
                new Promise((_, rejectRequest) => {
                    reject = rejectRequest;
                }),
        );
        const { onClose, onSaved } = setup();
        fill();
        change('Passphrase (optional)', 'secret');
        fireEvent.click(save());
        await waitFor(() =>
            expect(
                screen.getByRole('button', { name: 'Checking and saving…' }),
            ).toBeDisabled(),
        );
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Test' })).toBeDisabled();
        expect(
            screen.queryByRole('button', { name: 'Close' }),
        ).not.toBeInTheDocument();
        act(() => reject({ error: { message: 'Sign-in failed.' } }));
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Sign-in failed.',
        );
        expect(
            screen.getByLabelText('Private key', {
                exact: false,
                selector: 'input, textarea',
            }),
        ).toHaveValue(pem);
        expect(screen.getByLabelText('Passphrase (optional)')).toHaveValue(
            'secret',
        );
        expect(
            screen.getByLabelText('User', {
                exact: false,
                selector: 'input, textarea',
            }),
        ).toHaveValue('submitted_user');
        expect(onClose).not.toHaveBeenCalled();
        expect(onSaved).not.toHaveBeenCalled();
        expect(save()).toBeEnabled();
    });
    it('reports a failed Test as an alert', async () => {
        mockedLightdashApi.mockResolvedValue({
            ...observation,
            ok: false,
            principal: null,
            message: 'Access denied.',
        });
        setup();
        fill();
        fireEvent.click(screen.getByRole('button', { name: 'Test' }));
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Access denied.',
        );
    });
    it.each(['agent.p8', 'agent.pem'])(
        'reads %s and clears the file when switching to paste',
        (name) => {
            setup();
            change('User', 'user');
            change('Role', 'role');
            change('Warehouse', 'warehouse');
            upload(name);
            expect(save()).toBeDisabled();
            act(() => {
                readers[0].result = pem;
                readers[0].onload?.();
            });
            expect(save()).toBeEnabled();
            fireEvent.click(screen.getByLabelText('Paste key'));
            expect(
                screen.getByLabelText('Private key', {
                    exact: false,
                    selector: 'input, textarea',
                }),
            ).toHaveValue('');
            fireEvent.click(save());
            expect(
                screen.getByText('Upload or paste the private key.'),
            ).toBeVisible();
            change('Private key', pem);
            fireEvent.click(screen.getByLabelText('Upload file'));
            fireEvent.click(save());
            expect(
                screen.getByText('Upload or paste the private key.'),
            ).toBeVisible();
            expect(sharedLightdashApi.response).not.toHaveBeenCalled();
        },
    );
    it('ignores stale reads and reports file read errors', () => {
        setup();
        upload();
        const first = readers[0];
        upload('new.pem');
        expect(first.abort).toHaveBeenCalled();
        act(() => {
            first.result = pem;
            first.onload?.();
            readers[1].onerror?.();
        });
        expect(fileInput()).toHaveAccessibleDescription(
            'Could not read the private key file.',
        );
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        fireEvent.click(save());
        expect(sharedLightdashApi.response).not.toHaveBeenCalled();
    });
    it('ignores a pending file read after switching to paste or unmounting', () => {
        const { unmount } = setup();
        upload();
        const first = readers[0];
        fireEvent.click(screen.getByLabelText('Paste key'));
        change('Private key', pem);
        act(() => {
            first.result = 'stale';
            first.onload?.();
        });
        expect(
            screen.getByLabelText('Private key', {
                exact: false,
                selector: 'input, textarea',
            }),
        ).toHaveValue(pem);
        fireEvent.click(screen.getByLabelText('Upload file'));
        upload();
        unmount();
        expect(readers[1].abort).toHaveBeenCalled();
    });
    it('rejects other file extensions', () => {
        setup();
        upload('key.txt');
        expect(fileInput()).toHaveAccessibleDescription(
            'Choose a .p8 or .pem file.',
        );
        expect(readers).toHaveLength(0);
    });
    it('clears secrets and mutation state when closed and reopened', async () => {
        const { client, unmount, onClose } = setup();
        fill();
        change('Passphrase (optional)', 'secret');
        fireEvent.click(screen.getByRole('button', { name: 'Test' }));
        await screen.findByRole('status');
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onClose).toHaveBeenCalledOnce();
        expect(
            screen.getByLabelText('Private key', {
                exact: false,
                selector: 'input, textarea',
            }),
        ).toHaveValue('');
        expect(screen.getByLabelText('Passphrase (optional)')).toHaveValue('');
        unmount();
        await waitFor(() =>
            expect(client.getMutationCache().getAll()).toHaveLength(0),
        );
        setup();
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
        fireEvent.click(save());
        expect(screen.getByText('Enter a user.')).toBeVisible();
        expect(sharedLightdashApi.response).not.toHaveBeenCalled();
    });
});

describe('Snowflake AI service account form key feedback', () => {
    const generated = generateKeyPairSync('rsa', { modulusLength: 2048 })
        .privateKey.export({ format: 'pem', type: 'pkcs8' })
        .toString()
        .trim();
    const keyBody = generated
        .split('\n')
        .filter((line) => !line.startsWith('-----'))
        .join('\n');
    const fillWithKey = (key: string) => {
        change('User', 'submitted_user');
        change('Role', 'submitted_role');
        change('Warehouse', 'warehouse');
        fireEvent.click(screen.getByLabelText('Paste key'));
        change('Private key', key);
    };
    it.each([
        ['without its BEGIN and END lines', keyBody],
        ['with its line breaks removed', generated.replace(/\n/g, '')],
        ['with literal \\n sequences', generated.replace(/\n/g, '\\n')],
    ])('accepts a key pasted %s and sends it unchanged', async (_, key) => {
        setup();
        fillWithKey(key);
        fireEvent.click(screen.getByRole('button', { name: 'Test' }));
        await screen.findByRole('status');
        expect(
            JSON.parse(mockedLightdashApi.mock.calls[0][0].body as string)
                .credentials.privateKey,
        ).toBe(key);
    });
    it.each([
        [
            'text that is not a key',
            'not a key',
            'including the -----BEGIN PRIVATE KEY----- and -----END PRIVATE KEY----- lines',
        ],
        [
            'a public key',
            '-----BEGIN PUBLIC KEY-----\nYWJj\n-----END PUBLIC KEY-----',
            'This is a public key.',
        ],
    ])('tells the user why %s cannot be tested or saved', (_, key, message) => {
        setup();
        fillWithKey(key);
        for (const name of ['Test', 'Test and save']) {
            fireEvent.click(screen.getByRole('button', { name }));
            expect(screen.getByText(message, { exact: false })).toBeVisible();
        }
        expect(sharedLightdashApi).not.toHaveBeenCalled();
        expect(sharedLightdashApi.response).not.toHaveBeenCalled();
    });
    it('lists every missing field when the empty form is submitted', () => {
        setup();
        fireEvent.click(save());
        for (const message of [
            'Enter a user.',
            'Upload or paste the private key.',
            'Enter a role.',
            'Enter a warehouse.',
        ])
            expect(screen.getByText(message)).toBeVisible();
        expect(sharedLightdashApi.response).not.toHaveBeenCalled();
    });
});
