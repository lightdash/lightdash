import type { Express } from 'express';
import expressStaticGzip from 'express-static-gzip';
import { createStaticAssetsFallbackHandler } from '../clients/StaticAssets/staticAssetsFallbackMiddleware';
import {
    expressWinstonMiddleware,
    expressWinstonPreResponseMiddleware,
} from '../logging/winston';

type FrontendAssetsArgs = {
    assetsDir: string;
    staticAssetsClient: Parameters<typeof createStaticAssetsFallbackHandler>[0];
};

/**
 * Every /assets/* request ends in these handlers. Register them before the
 * session so serving a file never reads the session store or loads the user.
 */
export const registerFrontendAssets = (
    expressApp: Express,
    { assetsDir, staticAssetsClient }: FrontendAssetsArgs,
) => {
    // Path check rather than a mount path, which would hide the full URL from the loggers
    expressApp.use((req, res, next) => {
        if (!req.path.toLowerCase().startsWith('/assets/')) {
            next();
            return;
        }
        expressWinstonPreResponseMiddleware(req, res, () =>
            expressWinstonMiddleware(req, res, next),
        );
    });

    // frontend assets - immutable because vite appends hash to filenames
    // browser caches for 1 year
    // public - CDN can cache
    expressApp.use(
        '/assets',
        expressStaticGzip(assetsDir, {
            index: false,
            customCompressions: [
                {
                    encodingName: 'gzip',
                    fileExtension: 'gzip',
                },
            ],
            serveStatic: {
                setHeaders: (res) => {
                    res.setHeader(
                        'Cache-Control',
                        'public, max-age=31536000, immutable',
                    );
                },
            },
        }),
    );

    expressApp.get(
        '/assets/*',
        createStaticAssetsFallbackHandler(staticAssetsClient),
    );

    // Return 404 for missing assets (don't fall through index.html)
    // This ensures chunks are not serving the index.html file.
    expressApp.use('/assets/*', (req, res) => {
        res.status(404).send('Not found');
    });
};
