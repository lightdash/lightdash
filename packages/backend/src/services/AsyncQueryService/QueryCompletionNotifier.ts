import type { UUID } from '@lightdash/common';
import { EventEmitter } from 'node:events';
import type { NatsClient } from '../../clients/NatsClient';

const completions = new EventEmitter().setMaxListeners(0);

export class QueryCompletionNotifier {
    constructor(
        private readonly nats?: Pick<
            NatsClient,
            'publishCore' | 'subscribeCore'
        >,
    ) {}

    notify(queryUuid: UUID): void {
        const subject = `query.completed.${queryUuid}`;
        completions.emit(subject);
        this.nats?.publishCore(subject);
    }

    subscribe(queryUuid: UUID, onNotify: () => void): () => void {
        const subject = `query.completed.${queryUuid}`;
        let subscribed = true;
        const wake = () => {
            if (!subscribed) return;
            try {
                onNotify();
            } catch {
                // One subscriber must not interrupt other waiters.
            }
        };
        completions.on(subject, wake);
        const unsubscribeCore = this.nats?.subscribeCore(subject, wake);
        return () => {
            if (!subscribed) return;
            subscribed = false;
            completions.off(subject, wake);
            unsubscribeCore?.();
        };
    }
}
