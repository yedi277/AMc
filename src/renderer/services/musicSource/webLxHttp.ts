/**
 * Web 端 LX 音源沙箱 HTTP 实现（无 Electron IPC 时的兜底）
 *
 * 契约与 src/main/modules/lxMusicHttp.ts 保持一致：
 *   lxHttpRequest({ url, options, requestId }) -> Promise<{ statusCode, headers, body }>
 *   lxHttpCancel(requestId) -> Promise<void>
 */

type LxHttpRequestOptions = {
  method?: string;
  headers?: Record<string, string>;
  params?: Record<string, unknown>;
  body?: string;
  data?: unknown;
  form?: Record<string, unknown>;
  formData?: Record<string, unknown>;
  timeout?: number;
};

type LxHttpResponse = {
  statusCode: number;
  headers: Record<string, string | string[]>;
  body: unknown;
};

const abortControllers = new Map<string, AbortController>();

const appendQueryParams = (url: string, params?: Record<string, unknown>): string => {
  if (!params || Object.keys(params).length === 0) return url;
  try {
    const parsed = new URL(url);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        parsed.searchParams.append(key, String(value));
      }
    }
    return parsed.toString();
  } catch {
    return url;
  }
};

export const webLxHttpRequest = async (
  request: { url: string; options: LxHttpRequestOptions; requestId: string }
): Promise<LxHttpResponse> => {
  const { options = {}, requestId } = request;
  const url = appendQueryParams(request.url, options.params);
  const controller = new AbortController();
  abortControllers.set(requestId, controller);

  const method = String(options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    ...(options.headers || {})
  };

  const fetchOptions: RequestInit = { method, headers, signal: controller.signal };

  if (options.body !== undefined) {
    fetchOptions.body = options.body;
  } else if (options.data !== undefined && method !== 'GET' && method !== 'HEAD') {
    if (typeof options.data === 'string') {
      fetchOptions.body = options.data;
    } else {
      fetchOptions.body = JSON.stringify(options.data);
      headers['Content-Type'] = 'application/json';
    }
  } else if (options.form) {
    fetchOptions.body = new URLSearchParams(
      Object.entries(options.form).map(([k, v]) => [k, String(v)])
    ).toString();
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  } else if (options.formData) {
    const formData = new FormData();
    for (const [key, value] of Object.entries(options.formData)) {
      formData.append(key, value as string);
    }
    fetchOptions.body = formData;
  }

  const timeout = options.timeout || 30000;
  const timeoutId = window.setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, fetchOptions);
    const rawBody = await response.text();

    let parsedBody: unknown = rawBody;
    const contentType = response.headers.get('content-type') || '';
    if (
      contentType.includes('application/json') ||
      rawBody.startsWith('{') ||
      rawBody.startsWith('[')
    ) {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        // 解析失败则使用原始字符串
      }
    }

    const responseHeaders: Record<string, string | string[]> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });

    return {
      statusCode: response.status,
      headers: responseHeaders,
      body: parsedBody
    };
  } finally {
    window.clearTimeout(timeoutId);
    abortControllers.delete(requestId);
  }
};

export const webLxHttpCancel = (requestId: string): void => {
  const controller = abortControllers.get(requestId);
  if (controller) {
    controller.abort();
    abortControllers.delete(requestId);
  }
};
