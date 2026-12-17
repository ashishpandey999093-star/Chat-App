import { MulterError } from 'multer';
import { sendApiResponse } from './api-response.js';
import { AppError } from './errors.js';

function describeError(error) {
  if (error.code === 'LIMIT_FILE_SIZE') {
    return { statusCode: 413, message: 'Images can be up to 5 MB.' };
  }
  if (error instanceof MulterError) {
    return { statusCode: 400, message: 'Attach one valid image.' };
  }
  if (error instanceof AppError) {
    return { statusCode: error.status, message: error.message };
  }
  if (error.type === 'entity.too.large') {
    return { statusCode: 413, message: 'The request is too large.' };
  }
  if (error.type === 'entity.parse.failed') {
    return { statusCode: 400, message: 'The request body must be valid JSON.' };
  }
  return { statusCode: 500, message: 'Something went wrong. Please try again.' };
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  const { statusCode, message } = describeError(error);
  if (statusCode >= 500) {
    console.error('Request failed:', {
      requestId: req.requestId,
      error: error.name,
      code: error.code,
    });
  }
  return sendApiResponse(res, statusCode, null, message);
}
