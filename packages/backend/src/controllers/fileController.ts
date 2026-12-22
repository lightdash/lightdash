import { ApiErrorPayload, NotFoundError } from '@lightdash/common';
import {
    Get,
    Middlewares,
    OperationId,
    Path,
    Query,
    Request,
    Response,
    Route,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import path from 'path';
import { pipeline } from 'stream/promises';
import { requireOperationAccess } from '../auth/operationAccess/guardedOperations';
import { destroyS3Body } from '../clients/Aws/s3Streams';
import { getSafeContentDispositionHeader } from '../utils/FileDownloadUtils/FileDownloadUtils';
import { getRequestClientAddress } from '../utils/requestClientAddress';
import { allowApiKeyAuthentication } from './authentication';
import { BaseController } from './baseController';

const NANOID_REGEX = /^[\w-]{21}$/;

const optionallyAuthenticateDownload: express.RequestHandler = (
    req,
    res,
    next,
) => {
    if (!req.headers.authorization) {
        next();
        return;
    }
    allowApiKeyAuthentication(req, res, next);
};

// Maps the stored `file_type` (values originate from DownloadFileType, but
// callers also pass raw strings like 'pdf', 'zip', 'gsheets') to a response
// Content-Type. Unknown types fall back to application/octet-stream.
const FILE_TYPE_TO_MIME: Record<string, string> = {
    csv: 'text/csv; charset=utf-8',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    jsonl: 'application/jsonl',
    s3_jsonl: 'application/jsonl',
    image: 'image/png',
    pdf: 'application/pdf',
    zip: 'application/zip',
};

@Route('/api/v1/file')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Files')
export class FileController extends BaseController {
    /**
     * Download a file from its link, such as the `url` of a finished export.
     *
     * If the link has a `downloadToken`, anyone with the link can open it until
     * it expires. Otherwise, send the same credentials you used to create the
     * export.
     *
     * Returns 404 if the file is missing or expired, or if your credentials
     * can't open it.
     * @summary Get file
     * @param fileId the persistent file nanoid
     */
    @Middlewares([
        optionallyAuthenticateDownload,
        requireOperationAccess('FileController.getFile'),
    ])
    @Get('{fileId}')
    @OperationId('getFile')
    async getFile(
        @Path() fileId: string,
        @Request() req: express.Request,
        @Query() downloadToken?: string,
    ): Promise<void> {
        if (!NANOID_REGEX.test(fileId)) {
            throw new NotFoundError('Cannot find file');
        }

        const { stream, fileType, s3Key, contentDisposition } =
            await this.services
                .getPersistentDownloadFileService()
                .getFileStream(fileId, {
                    account: req.account,
                    downloadToken,
                    ip: getRequestClientAddress(req),
                    userAgent: req.headers['user-agent'],
                });

        const res = req.res!;
        const contentType =
            FILE_TYPE_TO_MIME[fileType] ?? 'application/octet-stream';

        res.setHeader('Content-Type', contentType);
        res.setHeader(
            'Content-Disposition',
            getSafeContentDispositionHeader(
                contentDisposition,
                path.basename(s3Key),
            ),
        );
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        // The file is released only after the access check above. A cache
        // that kept a copy would serve it to a request that never reaches
        // that check, including after the download token expires.
        res.setHeader('Cache-Control', 'private, no-store');

        try {
            await pipeline(stream, res);
        } catch (error) {
            destroyS3Body(stream);
            // If we've already started writing the response body there's
            // nothing useful we can send back to the client — just make sure
            // the socket is torn down. Otherwise let TSOA turn the error into
            // a JSON error response.
            if (res.headersSent) {
                res.destroy(error as Error);
                return;
            }
            throw error;
        }
    }
}
