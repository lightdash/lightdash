import { useState, type FC, type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { createStudioStore } from '.';
import { StudioStoreContext } from './hooks';

/** One store for as long as Studio is open. */
export const StudioStoreProvider: FC<{ children: ReactNode }> = ({
    children,
}) => {
    const [store] = useState(createStudioStore);
    return (
        <Provider store={store} context={StudioStoreContext}>
            {children}
        </Provider>
    );
};
