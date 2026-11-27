import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
    useRegisterLauncherDesignBridge,
    type LauncherDesignBridge,
} from './launcherDesignBridge';
import { useLauncherDesignMarks } from './useLauncherDesignMarks';

const bridgeWith = (
    overrides: Partial<LauncherDesignBridge>,
): LauncherDesignBridge => ({
    on: true,
    setOn: vi.fn(),
    marks: [],
    take: vi.fn(async () => null),
    removeMark: vi.fn(),
    highlight: vi.fn(),
    ...overrides,
});

const renderWith = (bridge: LauncherDesignBridge | null) =>
    renderHook(() => {
        // A page with Design Mode publishes its bridge; others publish none.
        const Publish = bridge ? useRegisterLauncherDesignBridge : () => {};
        Publish(bridge as LauncherDesignBridge);
        return useLauncherDesignMarks();
    });

describe('useLauncherDesignMarks', () => {
    it('offers no Design Mode where the page has none', async () => {
        const { result } = renderWith(null);

        expect(result.current.designMode).toBeNull();
        expect(result.current.chips).toBeNull();
        await expect(
            result.current.withMarks({ message: 'Hello' }),
        ).resolves.toEqual({ message: 'Hello' });
    });

    it('sends a prompt as typed when nothing is marked', async () => {
        const take = vi.fn(async () => null);
        const { result } = renderWith(bridgeWith({ take }));

        await expect(
            result.current.withMarks({ message: 'Hello' }),
        ).resolves.toEqual({ message: 'Hello' });
        expect(take).not.toHaveBeenCalled();
    });

    it('sends the marks with the typed words, ahead of what was mentioned', async () => {
        const take = vi.fn(async () => ({
            prompt: 'marked: Why is this low?',
            context: [{ type: 'chart' as const, chartUuid: 'marked-chart' }],
        }));
        const { result } = renderWith(
            bridgeWith({
                marks: [{ number: 1, label: 'bar "gift_card"', color: '#f00' }],
                take,
            }),
        );

        const sent = await result.current.withMarks({
            message: 'Why is this low?',
            context: [{ type: 'chart' as const, chartUuid: 'mentioned-chart' }],
        });

        expect(take).toHaveBeenCalledWith('Why is this low?');
        expect(sent.message).toBe('marked: Why is this low?');
        expect(sent.context).toEqual([
            { type: 'chart', chartUuid: 'marked-chart' },
            { type: 'chart', chartUuid: 'mentioned-chart' },
        ]);
    });

    it('does not send when the marks cannot go out', async () => {
        const take = vi.fn(async () => {
            throw new Error('The marks could not be sent');
        });
        const { result } = renderWith(
            bridgeWith({
                marks: [{ number: 1, label: 'Tile', color: '#f00' }],
                take,
            }),
        );

        await expect(
            result.current.withMarks({ message: 'Why?' }),
        ).rejects.toThrow('The marks could not be sent');
    });

    it('turns Design Mode on and off from the input', () => {
        const setOn = vi.fn();
        const { result } = renderWith(bridgeWith({ on: false, setOn }));

        act(() => result.current.designMode?.onToggle());

        expect(setOn).toHaveBeenCalledWith(true);
    });
});
