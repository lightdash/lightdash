import { createContext, type ReactNode } from 'react';

export const CompileFeedbackContext = createContext<{
    compiling: boolean;
    justCompiled: boolean;
    failure: ReactNode;
}>({ compiling: false, justCompiled: false, failure: null });
