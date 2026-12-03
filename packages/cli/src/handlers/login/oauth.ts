// Helper function to open browser

import { exec } from 'child_process';
import { promisify } from 'util';
import {
    getAgentConnectionChildEnvironment,
    getAgentConnectionSelection,
} from '../../credentials';
import GlobalState from '../../globalState';

const execAsync = promisify(exec);

const openers: Partial<Record<NodeJS.Platform, string>> = {
    darwin: 'open',
    win32: 'start',
};

export const openBrowser = async (url: string): Promise<boolean> => {
    const childEnv =
        getAgentConnectionSelection() !== null
            ? await getAgentConnectionChildEnvironment()
            : null;
    try {
        const opener = openers[process.platform] ?? 'xdg-open';
        if (childEnv !== null)
            await execAsync(`${opener} "${url}"`, { env: childEnv });
        else await execAsync(`${opener} "${url}"`);
        return true;
    } catch (error) {
        GlobalState.debug(`> Could not open browser automatically: ${error}`);
        return false;
    }
};
