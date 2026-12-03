// FIXES ts2742 issue with useDispatch and useSelector
// eslint-disable-next-line @typescript-eslint/no-unused-vars, no-unused-vars
import type * as rtk from '@reduxjs/toolkit';
import { createContext, useContext } from 'react';
import {
    createDispatchHook,
    createSelectorHook,
    createStoreHook,
    type ReactReduxContextValue,
} from 'react-redux';
import {
    type StudioStore,
    type StudioStoreDispatch,
    type StudioStoreState,
} from '.';

// Own context, so Studio's store never shadows the chat's or an explorer's store mounted inside it, nor they it
export const StudioStoreContext =
    createContext<ReactReduxContextValue<StudioStoreState> | null>(null);

export const useStudioSelector =
    createSelectorHook(StudioStoreContext).withTypes<StudioStoreState>();
export const useStudioDispatch =
    createDispatchHook(StudioStoreContext).withTypes<StudioStoreDispatch>();
/** The store itself, for reading at call time what a component never draws. */
export const useStudioStore =
    createStoreHook(StudioStoreContext).withTypes<StudioStore>();

/** Studio's store, or null where a Studio component is shown outside Studio, as the chat's publish window is. */
export const useOptionalStudioStore = () =>
    useContext(StudioStoreContext)?.store ?? null;
