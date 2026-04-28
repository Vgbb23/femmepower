import { getEnv, sendJson } from '../_fruitfy.js';

type Req = { method?: string; query?: Record<string, string | string[] | undefined> };
type Res = {
  status: (code: number) => Res;
  json: (body: unknown) => unknown;
};

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { success: false, message: 'Method Not Allowed' });
  }

  const env = getEnv();
  if (!env.token || !env.storeId) {
    return sendJson(res, 500, {
      success: false,
      message:
        'API nao configurada: defina FRUITFY_API_TOKEN e FRUITFY_STORE_ID nas variaveis da Vercel.',
    });
  }

  const rawOrder = req.query?.order;
  const orderId = Array.isArray(rawOrder) ? rawOrder[0] : rawOrder;
  const uuid = String(orderId ?? '').trim();
  if (!uuid || uuid.includes('..') || uuid.includes('/') || uuid.includes('\\')) {
    return sendJson(res, 400, {
      success: false,
      message: 'UUID do pedido invalido.',
    });
  }

  const url = `${env.orderBase.replace(/\/$/, '')}/${encodeURIComponent(uuid)}`;
  try {
    const r = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${env.token}`,
        'Store-Id': env.storeId,
        Accept: 'application/json',
        'Accept-Language': 'pt_BR',
      },
    });
    const text = await r.text();
    let json: unknown = {};
    try {
      json = text ? (JSON.parse(text) as unknown) : {};
    } catch {
      json = { success: false, message: text || 'Resposta invalida da Fruitfy.' };
    }
    return sendJson(res, r.status, json);
  } catch (error) {
    return sendJson(res, 502, {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : 'Falha ao consultar pedido na Fruitfy.',
    });
  }
}
