import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type FC } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { AIRTABLE_TOKEN_FORM } from './airtableConnection';
import { LiveSourceAccountRows } from './LiveSourceAccountRows';
import { SENTRY_TOKEN_FORM } from './sentryConnection';

const onChange = vi.fn();

const Harness: FC<{
    field: (typeof SENTRY_TOKEN_FORM | typeof AIRTABLE_TOKEN_FORM)['account'];
    initial?: string;
    error?: string;
    isEditing?: boolean;
}> = ({ field, initial = '', error, isEditing }) => {
    const [value, setValue] = useState(initial);
    return (
        <LiveSourceAccountRows
            field={field}
            width={240}
            value={value}
            onChange={(next) => {
                onChange(next);
                setValue(next);
            }}
            error={error}
            isEditing={isEditing}
        />
    );
};

describe('LiveSourceAccountRows', () => {
    it('joins the fields of a split account into one account id', async () => {
        renderWithProviders(<Harness field={SENTRY_TOKEN_FORM.account} />);

        await userEvent.type(
            screen.getByRole('textbox', { name: 'Organization' }),
            'acme',
        );
        await userEvent.type(
            screen.getByPlaceholderText('mobile-ios'),
            'mobile-ios,mobile-android{Enter}',
        );

        expect(onChange).toHaveBeenLastCalledWith(
            'acme/mobile-ios,mobile-android',
        );
    });

    it('keeps a pasted organization URL out of the projects', async () => {
        renderWithProviders(
            <Harness field={SENTRY_TOKEN_FORM.account} initial="/mobile-ios" />,
        );

        await userEvent.click(
            screen.getByRole('textbox', { name: 'Organization' }),
        );
        await userEvent.paste('https://acme.sentry.io/');

        expect(onChange).toHaveBeenLastCalledWith('acme/mobile-ios');
    });

    it('puts the error on the field that is wrong', () => {
        renderWithProviders(
            <Harness
                field={SENTRY_TOKEN_FORM.account}
                initial="acme/"
                error="Whole account is wrong"
            />,
        );

        expect(screen.getByText(/Add 1 to \d+ project slugs/)).toBeVisible();
        expect(
            screen.queryByText(
                'A slug has lowercase letters, digits or dashes',
            ),
        ).not.toBeInTheDocument();
    });

    it('shows a saved split account as its parts', () => {
        renderWithProviders(
            <Harness
                field={SENTRY_TOKEN_FORM.account}
                initial="acme/mobile-ios,mobile-android"
                isEditing={false}
            />,
        );

        expect(screen.getByText('acme')).toBeVisible();
        expect(screen.getByText('mobile-ios')).toBeVisible();
        expect(screen.getByText('mobile-android')).toBeVisible();
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    });

    it('keeps one field for an account that is not split', async () => {
        renderWithProviders(<Harness field={AIRTABLE_TOKEN_FORM.account} />);

        await userEvent.type(
            screen.getByRole('textbox', { name: 'Base ID' }),
            'app',
        );

        expect(onChange).toHaveBeenLastCalledWith('app');
        expect(screen.getByText('Airtable database ID')).toBeVisible();
    });
});
