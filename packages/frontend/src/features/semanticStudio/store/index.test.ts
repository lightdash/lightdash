import { describe, expect, it } from 'vitest';
import {
    chatActions,
    createStudioStore,
    fieldDraftsActions,
    lensActions,
    placeActions,
    publishedActions,
} from '.';
import { type StudioChatRef } from '../studioChatRefs';

const ref = (text: string): StudioChatRef => ({
    modelName: 'orders',
    fieldName: null,
    modelLabel: 'Orders',
    fieldLabel: null,
    fieldKind: null,
    fieldType: null,
    code: { path: 'orders.yml', from: 1, to: 2, text },
});

describe('Studio store', () => {
    it('moves only the parts of the place it is given', () => {
        const store = createStudioStore();
        store.dispatch(placeActions.moved({ openField: 'amount' }));
        store.dispatch(placeActions.moved({ wantsCode: true }));
        expect(store.getState().place).toMatchObject({
            openField: 'amount',
            wantsCode: true,
            caret: null,
        });
    });

    it('replaces the same lines attached again, and clears them once sent', () => {
        const store = createStudioStore();
        store.dispatch(chatActions.attached(ref('old')));
        store.dispatch(chatActions.attached(ref('new')));
        expect(store.getState().chat.attached).toEqual([ref('new')]);
        store.dispatch(chatActions.attachedSent());
        expect(store.getState().chat.attached).toEqual([]);
    });

    it('keeps earlier published marks when more models publish', () => {
        const store = createStudioStore();
        store.dispatch(
            publishedActions.marked({
                orders: { kind: 'changed', fields: [] },
            }),
        );
        store.dispatch(
            publishedActions.marked({ users: { kind: 'new', fields: [] } }),
        );
        expect(Object.keys(store.getState().published)).toEqual([
            'orders',
            'users',
        ]);
    });

    it('drops a field draft set back to nothing', () => {
        const store = createStudioStore();
        const draft = {
            label: 'Amount',
            description: '',
            aiHint: '',
            group: '',
            inUse: true,
        };
        store.dispatch(fieldDraftsActions.set({ key: 'orders:amount', draft }));
        expect(store.getState().fieldDrafts['orders:amount']).toEqual(draft);
        store.dispatch(
            fieldDraftsActions.set({ key: 'orders:amount', draft: null }),
        );
        expect(store.getState().fieldDrafts).toEqual({});
    });

    it('starts each Studio with no agent filter', () => {
        const first = createStudioStore();
        first.dispatch(lensActions.agentPicked('a-1'));
        expect(createStudioStore().getState().lens.agentUuid).toBeNull();
    });
});
