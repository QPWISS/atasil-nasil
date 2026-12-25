type Level = 'debug' | 'info' | 'warn' | 'error';

function emit(level: Level, message: string, error?: unknown, context?: Record<string, unknown>): void {
  if (level === 'debug' && import.meta.env.PROD) return;
  const payload = { message, ...(context ? { context } : {}), ...(error !== undefined ? { error } : {}) };
  // نقطة واحدة لتسجيل الأخطاء: يمكن لاحقاً إرسالها إلى خدمة مراقبة (مثل Sentry) من هنا فقط.
  console[level](payload);
}

export const logger = {
  debug: (message: string, context?: Record<string, unknown>) => emit('debug', message, undefined, context),
  info: (message: string, context?: Record<string, unknown>) => emit('info', message, undefined, context),
  warn: (message: string, context?: Record<string, unknown>) => emit('warn', message, undefined, context),
  error: (message: string, error?: unknown, context?: Record<string, unknown>) => emit('error', message, error, context),
};

export function installGlobalErrorHandlers(): void {
  window.addEventListener('error', (e) => {
    logger.error('Uncaught error', e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    logger.error('Unhandled promise rejection', e.reason);
  });
}
