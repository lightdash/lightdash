import { LightdashMode } from '@lightdash/common';
import { Button, Checkbox, Switch, TextInput } from '@mantine/core';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import useApp from '../../providers/App/useApp';
import { renderWithProviders } from '../../testing/testUtils';
import { DemoReadOnly } from './DemoReadOnly';

const LoadedMode = () => <output>{useApp().health.data?.mode}</output>;

const renderForm = (mode: LightdashMode) =>
    renderWithProviders(
        <>
            <LoadedMode />
            <DemoReadOnly>
                <TextInput label="Project name" defaultValue="Jaffle shop" />
                <Checkbox label="Use as default" />
                <Switch label="Allow exports" />
                <Button>Save</Button>
                <a href="https://docs.lightdash.com">Documentation</a>
            </DemoReadOnly>
        </>,
        { health: { mode } },
    );

describe('DemoReadOnly', () => {
    it('disables every control inside it in demo mode', async () => {
        renderForm(LightdashMode.DEMO);

        expect(await screen.findByRole('group')).toBeDisabled();
        expect(
            screen.getByRole('textbox', { name: 'Project name' }),
        ).toBeDisabled();
        expect(
            screen.getByRole('checkbox', { name: 'Use as default' }),
        ).toBeDisabled();
        expect(
            screen.getByRole('switch', { name: 'Allow exports' }),
        ).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    it('keeps the value visible and links working in demo mode', async () => {
        renderForm(LightdashMode.DEMO);

        await screen.findByRole('group');
        expect(
            screen.getByRole('textbox', { name: 'Project name' }),
        ).toHaveValue('Jaffle shop');
        expect(
            screen.getByRole('link', { name: 'Documentation' }),
        ).toHaveAttribute('href', 'https://docs.lightdash.com');
    });

    it('renders its children unchanged outside demo mode', async () => {
        renderForm(LightdashMode.DEFAULT);

        // Health loads after the first render; wait for it before checking.
        await screen.findByText(LightdashMode.DEFAULT);
        expect(screen.queryByRole('group')).not.toBeInTheDocument();
        expect(
            screen.getByRole('textbox', { name: 'Project name' }),
        ).toBeEnabled();
        expect(
            screen.getByRole('checkbox', { name: 'Use as default' }),
        ).toBeEnabled();
        expect(
            screen.getByRole('switch', { name: 'Allow exports' }),
        ).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    });
});
