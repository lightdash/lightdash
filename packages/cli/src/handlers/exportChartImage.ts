import { promises as fs } from 'fs';
import fetch, { type Response } from 'node-fetch';
import { validate as isValidUuid } from 'uuid';
import { getConfig } from '../config';
import { refuseAgentConnection } from '../credentials';
import GlobalState from '../globalState';
import * as styles from '../styles';
import { lightdashApi, lightdashRawApi } from './dbt/apiClient';
import { resolveProjectFlag } from './resolveProjectFlag';

// Older servers redirect image links to storage, which must not get credentials
const downloadImage = async (imageUrl: string): Promise<Response> => {
    const { serverUrl } = (await getConfig()).context ?? {};
    const target = new URL(imageUrl);
    if (!serverUrl || target.origin !== new URL(serverUrl).origin)
        return fetch(imageUrl);
    const response = await lightdashRawApi({
        method: 'GET',
        url: `${target.pathname}${target.search}`,
        body: undefined,
        safeToRetry: true,
        redirect: 'manual',
    });
    const location = response.headers.get('location');
    return response.status >= 300 && response.status < 400 && location
        ? fetch(new URL(location, target).href)
        : response;
};

type ExportChartImageOptions = {
    output: string;
    project?: string;
    verbose?: boolean;
};

export const exportChartImageHandler = async (
    chartUuidOrSlug: string,
    options: ExportChartImageOptions,
): Promise<void> => {
    refuseAgentConnection();
    GlobalState.setVerbose(options.verbose ?? false);

    const spinner = GlobalState.startSpinner(
        `Exporting chart image for '${chartUuidOrSlug}'...`,
    );

    const isChartUuid = isValidUuid(chartUuidOrSlug);
    const resolveDefaultProject = async () =>
        !isChartUuid ? (await getConfig()).context?.project : undefined;
    const projectUuid = options.project
        ? await resolveProjectFlag(options.project)
        : await resolveDefaultProject();
    if (!projectUuid && !isChartUuid) {
        throw new Error(
            'A project is required when exporting by slug. Pass --project <uuid or slug> or select a project first.',
        );
    }
    const projectQuery = projectUuid
        ? `?projectUuid=${encodeURIComponent(projectUuid)}`
        : '';

    const imageUrl = await lightdashApi<string>({
        method: 'POST',
        url: `/api/v1/saved/${chartUuidOrSlug}/export${projectQuery}`,
        body: undefined,
    });

    if (!imageUrl) {
        spinner.warn('No image URL returned');
        return;
    }

    GlobalState.debug(`> Image URL: ${imageUrl}`);
    spinner.text = 'Downloading image...';

    const response = await downloadImage(imageUrl);
    if (!response.ok) {
        spinner.fail('Failed to download chart image');
        throw new Error(
            `Failed to download image: ${response.status} ${response.statusText}`,
        );
    }
    const arrayBuffer = await response.arrayBuffer();
    await fs.writeFile(options.output, Buffer.from(arrayBuffer));

    spinner.succeed(
        `${styles.success('Success!')} Saved chart image to ${options.output}`,
    );
};
