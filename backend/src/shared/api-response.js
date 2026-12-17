export function sendApiResponse(res, statusCode, data, message) {
  return res.status(statusCode).json({
    statusCode,
    success: statusCode < 400,
    message,
    data,
  });
}
