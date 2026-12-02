import type { Express } from 'express';
import expressStaticGzip from 'express-static-gzip';
import {
    createStaticAssetsFallbackHandler,
    type StaticAssetsReader,
} from '../clients/StaticAssets/staticAssetsFallbackMiddleware';
import {
    expressWinstonMiddleware,
    expressWinstonPreResponseMiddleware,
} from '../logging/winston';

type FrontendAssetsArgs = {
    assetsDir: string;
    staticAssetsClient: StaticAssetsReader;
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
        // CORS headers differ per origin, so a shared cache must not reuse one origin's response for another
        res.vary('Origin');
        expressWinstonPreResponseMiddleware(req, res, () =>
            expressWinstonMiddleware(req, res, next),
        );
    });

    // Immutable because vite appends a content hash to filenames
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
                    // The gzip middleware replaces Vary, dropping Origin
                    const vary = String(res.getHeader('Vary') ?? '');
                    if (!/\bOrigin\b/i.test(vary)) {
                        res.setHeader(
                            'Vary',
                            vary ? `Origin, ${vary}` : 'Origin',
                        );
                    }
                },
            },
        }),
    );

    expressApp.get(
        '/assets/*',
        createStaticAssetsFallbackHandler(staticAssetsClient),
    );

    // 404 for missing assets, so a chunk request never gets index.html
    expressApp.use('/assets/*', (req, res) => {
        res.status(404).send('Not found');
    });
};
