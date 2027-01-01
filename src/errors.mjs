export class AppError extends Error {
  constructor(status, message, code = '') {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message, code = 'BAD_REQUEST') => new AppError(400, message, code);
export const unauthorized = (message = '请先登录后再继续操作', code = 'UNAUTHORIZED') =>
  new AppError(401, message, code);
export const forbidden = (message = '当前账号没有执行此操作的权限', code = 'FORBIDDEN') =>
  new AppError(403, message, code);
export const notFound = (message = '请求的资源不存在', code = 'NOT_FOUND') =>
  new AppError(404, message, code);
export const conflict = (message, code = 'CONFLICT') => new AppError(409, message, code);
export const unprocessable = (message, code = 'VALIDATION_ERROR') =>
  new AppError(422, message, code);

export function assert(condition, error) {
  if (!condition) throw error;
}
