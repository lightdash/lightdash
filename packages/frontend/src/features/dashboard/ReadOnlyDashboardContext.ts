import { createContext } from 'react';

/** True where a dashboard shows as saved: tiles have no menus and nothing can filter it. */
export const ReadOnlyDashboardContext = createContext(false);
