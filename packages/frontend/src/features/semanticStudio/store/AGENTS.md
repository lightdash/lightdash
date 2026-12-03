# Studio store

The client state Studio's components share, for as long as Studio is open:
the agent filter (`lens`), the person's place between the model and code views
(`place`), what waits to go to the chat (`chat`), what was published this
visit (`published`) and unsaved field edits (`fieldDrafts`).
`SemanticStudioPage` mounts one store through `StudioStoreProvider`.

## Rules

- **Server data stays in React Query.** The store holds only what the person
  did in Studio. Models, drafts, agents and the table selection are queries;
  what is derived from them is computed where it is read.
- **Component-only state stays in the component.** A search box, an open
  section or a form's typing belongs to its component. Move state here when a
  second component needs it.
- **Use the Studio hooks, never plain `useSelector`/`useDispatch`.** The store
  lives on its own context so it can't shadow the chat's store or an explorer
  store mounted inside Studio.
- **Read at call time what is never drawn.** `place` and `fieldDrafts` are read
  in handlers and effects with `useStudioStore().getState()`, so a caret move
  or a keystroke re-renders nothing. Subscribe with `useStudioSelector` only
  to what the component shows.
- **A component shown outside Studio uses `useOptionalStudioStore`.** The
  chat's publish window opens from Ask AI too, where there is no store.
- **Tests wrap in `StudioStoreProvider`**; don't mock the hooks.
