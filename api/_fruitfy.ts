type JsonRecord = Record<string, unknown>;

export const DEFAULT_FRUITFY_PIX_URL = 'https://api.fruitfy.io/api/pix/charge';
export const DEFAULT_FRUITFY_ORDER_BASE = 'https://api.fruitfy.io/api/order';

type JsonResponse = {
  status: (code: number) => JsonResponse;
  json: (body: unknown) => unknown;
};

export function sendJson(res: JsonResponse, status: number, body: unknown) {
  return res.status(status).json(body);
}

export function normalizeBody(rawBody: unknown): JsonRecord {
  if (!rawBody) return {};
  if (typeof rawBody === 'object' && !Array.isArray(rawBody)) {
    return rawBody as JsonRecord;
  }
  if (typeof rawBody === 'string') {
    try {
      const parsed = JSON.parse(rawBody) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as JsonRecord;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function getEnv() {
  return {
    token: process.env.FRUITFY_API_TOKEN ?? '',
    storeId: process.env.FRUITFY_STORE_ID ?? '',
    productId: process.env.FRUITFY_PRODUCT_ID ?? '',
    pixUrl: process.env.FRUITFY_PIX_URL?.trim() || DEFAULT_FRUITFY_PIX_URL,
    orderBase:
      process.env.FRUITFY_ORDER_API_BASE?.trim() || DEFAULT_FRUITFY_ORDER_BASE,
  };
}

export function readUtm(rawTracking: unknown): Record<string, string> | null {
  if (!rawTracking || typeof rawTracking !== 'object' || Array.isArray(rawTracking)) {
    return null;
  }
  const utm: Record<string, string> = {};
  for (const [k, val] of Object.entries(rawTracking as JsonRecord)) {
    if (typeof val === 'string' && val.trim()) {
      utm[k] = val.trim();
    } else if (val != null && typeof val !== 'object') {
      utm[k] = String(val).trim();
    }
  }
  return Object.keys(utm).length > 0 ? utm : null;
}
