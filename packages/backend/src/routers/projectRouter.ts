import {
    getObjectValue,
    getRequestMethod,
    LightdashRequestMethodHeader,
    NotFoundError,
    ProjectCatalog,
    TablesConfiguration,
} from '@lightdash/common';
import express, { type Router } from 'express';
import path from 'path';
import { requireOperationAccess } from '../auth/operationAccess/guardedOperations';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
} from '../controllers/authentication';
import { logStoredFileServed } from '../logging/dataAccessAudit';

const fs = require('fs');

export const projectRouter: Router = express.Router({ mergeParams: true });

projectRouter.patch(
    '/',
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        req.services
            .getProjectService()
            .updateAndScheduleAsyncWork(
                getObjectValue(req.params, 'projectUuid'),
                req.account!,
                req.body,
                getRequestMethod(req.header(LightdashRequestMethodHeader)),
            )
            .then((results) => {
                res.json({
                    status: 'ok',
                    results,
                });
            })
            .catch(next);
    },
);

projectRouter.put(
    '/warehouse-credentials',
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        req.services
            .getProjectService()
            .updateWarehouseCredentials(
                getObjectValue(req.params, 'projectUuid'),
                req.account!,
                { warehouseConnection: req.body.warehouseConnection },
            )
            .then(() => {
                res.json({
                    status: 'ok',
                });
            })
            .catch(next);
    },
);

projectRouter.get(
    '/search/:query',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
        try {
            const { type, fromDate, toDate, createdByUuid, verifiedOnly } =
                req.query;
            const results = await req.services
                .getSearchService()
                .getSearchResults(
                    req.user!,
                    getObjectValue(req.params, 'projectUuid'),
                    getObjectValue(req.params, 'query'),
                    req.query.source as 'omnibar' | 'ai_search_box' | undefined,
                    {
                        type: type?.toString(),
                        fromDate: fromDate?.toString(),
                        toDate: toDate?.toString(),
                        createdByUuid: createdByUuid?.toString(),
                        verifiedOnly: verifiedOnly === 'true',
                    },
                );
            res.json({ status: 'ok', results });
        } catch (e) {
            next(e);
        }
    },
);

projectRouter.get(
    '/csv/:nanoId',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
        try {
            const { nanoId } = req.params;
            const projectUuid = getObjectValue(req.params, 'projectUuid');
            const { path: filePath } = await req.services
                .getDownloadFileService()
                .getDownloadFileForProject(req.account!, projectUuid, nanoId);
            const filename = path.basename(filePath);
            const normalizedPath = path.resolve('/tmp/', filename);
            if (!normalizedPath.startsWith('/tmp/')) {
                throw new NotFoundError(`File not found ${filename}`);
            }
            if (!fs.existsSync(normalizedPath)) {
                throw new NotFoundError(`File not found: ${filename}`);
            }
            logStoredFileServed({
                requester: req.account!,
                requestContext: req.account!.requestContext,
                organizationUuid:
                    req.account!.organization.organizationUuid || 'unknown',
                projectUuid,
                fileType: 'csv',
                sizeBytes:
                    fs.statSync(normalizedPath, { throwIfNoEntry: false })
                        ?.size ?? null,
                link: { kind: 'download_file', id: nanoId },
            });
            res.set('Content-Type', 'text/csv');
            res.set(
                'Content-Disposition',
                `attachment; filename="${filename}"`,
            );
            res.sendFile(normalizedPath);
        } catch (error) {
            next(error);
        }
    },
);

projectRouter.post(
    '/field/:fieldId/search',
    allowApiKeyAuthentication,
    requireOperationAccess('projectRouter POST /field/:fieldId/search'),
    isAuthenticated,
    async (req, res, next) => {
        try {
            const results = await req.services
                .getProjectService()
                .searchFieldUniqueValues(
                    req.account!,
                    getObjectValue(req.params, 'projectUuid'),
                    req.body.table,
                    getObjectValue(req.params, 'fieldId'),
                    req.body.search,
                    req.body.limit,
                    req.body.filters,
                    req.body.forceRefresh,
                    req.body.parameters,
                );

            res.json({
                status: 'ok',
                results,
            });
        } catch (e) {
            next(e);
        }
    },
);

projectRouter.post(
    '/saved',
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        try {
            const savedChartsService = req.services.getSavedChartService();
            const projectUuid = getObjectValue(req.params, 'projectUuid');

            if (req.query.duplicateFrom) {
                const results = await savedChartsService.duplicate(
                    req.user!,
                    projectUuid,
                    req.query.duplicateFrom.toString(),
                    req.body,
                );

                res.json({
                    status: 'ok',
                    results,
                });
                return;
            }

            const results = await savedChartsService.create(
                req.account!,
                projectUuid,
                req.body,
            );

            res.json({
                status: 'ok',
                results,
            });
        } catch (error) {
            next(error);
        }
    },
);

projectRouter.patch(
    '/saved',
    allowApiKeyAuthentication,
    requireOperationAccess('projectRouter PATCH /saved'),
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        req.services
            .getSavedChartService()
            .updateMultiple(
                req.user!,
                getObjectValue(req.params, 'projectUuid'),
                req.body,
            )
            .then((results) => {
                res.json({
                    status: 'ok',
                    results,
                });
            })
            .catch(next);
    },
);

projectRouter.get(
    '/most-popular-and-recently-updated',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
        req.services
            .getProjectService()
            .getMostPopularAndRecentlyUpdated(
                req.user!,
                getObjectValue(req.params, 'projectUuid'),
            )
            .then((results) => {
                res.json({
                    status: 'ok',
                    results,
                });
            })
            .catch(next);
    },
);

projectRouter.get(
    '/verified-content-homepage',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
        req.services
            .getProjectService()
            .getVerifiedContentForHomepage(
                req.user!,
                getObjectValue(req.params, 'projectUuid'),
            )
            .then((results) => {
                res.json({
                    status: 'ok',
                    results,
                });
            })
            .catch(next);
    },
);

projectRouter.patch(
    '/spaces/:spaceUuid/pinning',
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        req.services
            .getSpaceService()
            .togglePinning(req.user!, getObjectValue(req.params, 'spaceUuid'))
            .then((results) => {
                res.json({
                    status: 'ok',
                    results,
                });
            })
            .catch(next);
    },
);

projectRouter.get(
    '/catalog',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
        try {
            const results: ProjectCatalog = await req.services
                .getProjectService()
                .getCatalog(
                    req.user!,
                    getObjectValue(req.params, 'projectUuid'),
                );
            res.json({
                status: 'ok',
                results,
            });
        } catch (e) {
            next(e);
        }
    },
);

projectRouter.get(
    '/tablesConfiguration',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
        try {
            const results: TablesConfiguration = await req.services
                .getProjectService()
                .getTablesConfiguration(
                    req.account!,
                    getObjectValue(req.params, 'projectUuid'),
                );
            res.json({
                status: 'ok',
                results,
            });
        } catch (e) {
            next(e);
        }
    },
);

projectRouter.patch(
    '/tablesConfiguration',
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        try {
            const results: TablesConfiguration = await req.services
                .getProjectService()
                .updateTablesConfiguration(
                    req.user!,
                    getObjectValue(req.params, 'projectUuid'),
                    req.body,
                );
            res.json({
                status: 'ok',
                results,
            });
        } catch (e) {
            next(e);
        }
    },
);

projectRouter.get(
    '/hasSavedCharts',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
        try {
            const results = await req.services
                .getProjectService()
                .hasSavedCharts(
                    req.user!,
                    getObjectValue(req.params, 'projectUuid'),
                );
            res.json({
                status: 'ok',
                results,
            });
        } catch (e) {
            next(e);
        }
    },
);
