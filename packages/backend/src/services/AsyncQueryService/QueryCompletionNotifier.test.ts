import { describe, expect, it, vi } from 'vitest';
import { QueryCompletionNotifier } from './QueryCompletionNotifier';

describe('QueryCompletionNotifier', () => {
    it('wakes only waiters for the completed query in the same process', () => {
        const waiter = new QueryCompletionNotifier();
        const producer = new QueryCompletionNotifier();
        const completed = vi.fn();
        const other = vi.fn();
        const unsubscribe = waiter.subscribe('completed', completed);
        const unsubscribeOther = waiter.subscribe('other', other);

        try {
            producer.notify('completed');
            expect(completed).toHaveBeenCalledOnce();
            expect(other).not.toHaveBeenCalled();
            unsubscribe();
            producer.notify('completed');
            expect(completed).toHaveBeenCalledOnce();
        } finally {
            unsubscribe();
            unsubscribeOther();
        }
    });

    it('publishes and receives through core NATS and unsubscribes once', () => {
        const detach = vi.fn();
        const nats = {
            publishCore: vi.fn(),
            subscribeCore: vi.fn(
                (_subject: string, _callback: () => void) => detach,
            ),
        };
        const notifier = new QueryCompletionNotifier(nats);
        const onNotify = vi.fn();
        const unsubscribe = notifier.subscribe('remote', onNotify);

        try {
            expect(nats.subscribeCore).toHaveBeenCalledWith(
                'query.completed.remote',
                expect.any(Function),
            );
            const [, receive] = nats.subscribeCore.mock.calls[0];
            receive();
            expect(onNotify).toHaveBeenCalledOnce();

            notifier.notify('remote');
            expect(nats.publishCore).toHaveBeenCalledExactlyOnceWith(
                'query.completed.remote',
            );
            expect(onNotify).toHaveBeenCalledTimes(2);
            unsubscribe();
            unsubscribe();
            expect(detach).toHaveBeenCalledOnce();
            receive();
            notifier.notify('remote');
            expect(onNotify).toHaveBeenCalledTimes(2);
        } finally {
            unsubscribe();
        }
    });

    it('keeps notifying when a subscriber throws and NATS is disconnected', () => {
        const nats = { publishCore: vi.fn(), subscribeCore: vi.fn(() => null) };
        const notifier = new QueryCompletionNotifier(nats);
        const failing = notifier.subscribe('failure', () => {
            throw new Error('waiter failed');
        });
        const onNotify = vi.fn();
        const healthy = notifier.subscribe('failure', onNotify);

        try {
            expect(() => notifier.notify('failure')).not.toThrow();
            expect(onNotify).toHaveBeenCalledOnce();
            expect(nats.publishCore).toHaveBeenCalledOnce();
        } finally {
            failing();
            healthy();
        }
    });
});
