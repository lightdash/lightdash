import { type DashboardParameterControl } from '@lightdash/common';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDashboardTestStore } from '../../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../../testing/DashboardStoreTestProvider';
import { dashboardParametersActions } from '../../dashboard/store';
import { DashboardSchedulersModal } from './SchedulerModals';

const mocks = vi.hoisted(() => ({ modal: vi.fn((_props: unknown) => null) }));

vi.mock('./SchedulerModal', () => ({ default: mocks.modal }));
vi.mock('../hooks/useDashboardSchedulers', () => ({
    useDashboardSchedulers: vi.fn(() => ({})),
    useDashboardSchedulerCreateMutation: vi.fn(() => ({})),
}));
vi.mock('../../../providers/Dashboard/useDashboardContext', () => ({
    default: vi.fn(() => undefined),
}));

const control = (id: string): DashboardParameterControl => ({
    id,
    label: id,
    value: 'EU',
    valueType: { type: 'string', multiple: false },
    parameters: { region: 'all' },
});

const renderModal = (isSaved: boolean | null) => {
    const store = createDashboardTestStore({
        parameterValues: { region: 'EU' },
        tileParameterReferences: { tile: ['region'] },
    });
    if (isSaved !== null) {
        store.dispatch(
            dashboardParametersActions.syncParameterControls({
                controls: [control('c1')],
                isSaved,
            }),
        );
        store.dispatch(
            dashboardParametersActions.setParameterControlPick({
                id: 'c1',
                value: 'US',
            }),
        );
    }
    render(
        <DashboardStoreTestProvider store={store}>
            <DashboardSchedulersModal
                dashboardUuid="dashboard"
                name="Dashboard"
                isOpen
                onClose={vi.fn()}
            />
        </DashboardStoreTestProvider>,
    );
    return mocks.modal.mock.calls[0][0];
};

describe('DashboardSchedulersModal parameter seeding', () => {
    beforeEach(() => mocks.modal.mockClear());

    it('seeds a changed saved control by its id, not by parameter name', () => {
        expect(renderModal(true)).toMatchObject({
            initialFormValues: {
                parameters: undefined,
                parameterControlValues: { c1: 'US' },
            },
        });
    });

    it('seeds a changed generated control by parameter name', () => {
        expect(renderModal(false)).toMatchObject({
            initialFormValues: {
                parameters: { region: 'US' },
                parameterControlValues: undefined,
            },
        });
    });

    it('seeds from the dashboard values without parameter controls', () => {
        expect(renderModal(null)).toMatchObject({
            currentParameterValues: { region: 'EU' },
            initialFormValues: undefined,
        });
    });
});
