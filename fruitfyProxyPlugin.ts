/**
 * Proxy local para Fruitfy (token só no servidor de dev/preview).
 * POST /api/pix/charge — criar cobrança PIX
 * GET  /api/order/:uuid — consultar pedido (documentação: GET /api/order/{order})
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

/** Doc OpenAPI: POST /api/pix/charge */
const DEFAULT_FRUITFY_PIX_URL = 'https://api.fruitfy.io/api/pix/charge';
/** Doc: GET /api/order/{order} — UUID retornado na criação da cobrança (ex.: order_id em data). */
const DEFAULT_FRUITFY_ORDER_BASE = 'https://api.fruitfy.io/api/order';

function parseJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c as Buffer));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (!raw.trim()) return resolve({});
        const j = JSON.parse(raw) as Record<string, unknown>;
        resolve(j && typeof j === 'object' ? j : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

async function pixChargeHandler(
  req: IncomingMessage,
  res: ServerResponse,
  env: Record<string, string>
): Promise<void> {
  const fruitfyUrl =
    env.FRUITFY_PIX_URL?.trim() || DEFAULT_FRUITFY_PIX_URL;
  const token = env.FRUITFY_API_TOKEN ?? '';
  const storeId = env.FRUITFY_STORE_ID ?? '';
  const productId = env.FRUITFY_PRODUCT_ID ?? '';

  if (!token || !storeId || !productId) {
    sendJson(res, 500, {
      success: false,
      message:
        'PIX não configurado: defina FRUITFY_API_TOKEN, FRUITFY_STORE_ID e FRUITFY_PRODUCT_ID no arquivo .env',
    });
    return;
  }

  const client = await parseJsonBody(req);
  const totalReais = Number(client.totalReais);
  if (!Number.isFinite(totalReais) || totalReais <= 0 || totalReais > 500_000) {
    sendJson(res, 422, {
      success: false,
      message: 'Valor do pedido inválido.',
    });
    return;
  }

  const name = String(client.name ?? '').trim();
  const email = String(client.email ?? '').trim();
  let phone = String(client.phone ?? '').replace(/\D/g, '');
  const cpf = String(client.cpf ?? '').replace(/\D/g, '');

  if (!name || !email || phone.length < 10 || cpf.length !== 11) {
    sendJson(res, 422, {
      success: false,
      message: 'Preencha nome, e-mail, celular e CPF válidos.',
    });
    return;
  }

  if (!phone.startsWith('55') || phone.length < 12) {
    phone = phone.length >= 10 ? `55${phone}` : phone;
  }

  const valueCents = Math.round(totalReais * 100);
  const payload: Record<string, unknown> = {
    name,
    email,
    phone,
    cpf,
    items: [{ id: productId, value: valueCents, quantity: 1 }],
  };

  const rawTracking = client.urlParams ?? client.tracking ?? client.query;
  if (
    rawTracking &&
    typeof rawTracking === 'object' &&
    !Array.isArray(rawTracking)
  ) {
    const utm: Record<string, string> = {};
    for (const [k, val] of Object.entries(
      rawTracking as Record<string, unknown>
    )) {
      if (typeof val === 'string' && val.trim()) {
        utm[k] = val.trim();
      } else if (val != null && typeof val !== 'object') {
        utm[k] = String(val).trim();
      }
    }
    if (Object.keys(utm).length > 0) {
      payload.utm = utm;
    }
  }

  try {
    const r = await fetch(fruitfyUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Store-Id': storeId,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Accept-Language': 'pt_BR',
      },
      body: JSON.stringify(payload),
    });

    const text = await r.text();
    res.statusCode = r.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(text);
  } catch (e) {
    sendJson(res, 502, {
      success: false,
      message:
        e instanceof Error ? e.message : 'Falha ao contatar a Fruitfy.',
    });
  }
}

async function orderGetHandler(
  res: ServerResponse,
  env: Record<string, string>,
  orderUuid: string
): Promise<void> {
  const token = env.FRUITFY_API_TOKEN ?? '';
  const storeId = env.FRUITFY_STORE_ID ?? '';
  if (!token || !storeId) {
    sendJson(res, 500, {
      success: false,
      message:
        'API não configurada: defina FRUITFY_API_TOKEN e FRUITFY_STORE_ID no .env',
    });
    return;
  }

  const base =
    env.FRUITFY_ORDER_API_BASE?.trim() || DEFAULT_FRUITFY_ORDER_BASE;
  const url = `${base.replace(/\/$/, '')}/${encodeURIComponent(orderUuid)}`;

  try {
    const r = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Store-Id': storeId,
        Accept: 'application/json',
        'Accept-Language': 'pt_BR',
      },
    });

    const text = await r.text();
    res.statusCode = r.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(text);
  } catch (e) {
    sendJson(res, 502, {
      success: false,
      message:
        e instanceof Error ? e.message : 'Falha ao consultar pedido na Fruitfy.',
    });
  }
}

function fruitfyMiddleware(
  env: Record<string, string>
): (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void> {
  return async (req, res, next) => {
    const rawPath = req.url?.split('?')[0] ?? '';
    const method = req.method ?? 'GET';

    if (method === 'POST' && rawPath === '/api/pix/charge') {
      await pixChargeHandler(req, res, env);
      return;
    }

    if (method === 'GET' && rawPath.startsWith('/api/order/')) {
      const rest = decodeURIComponent(rawPath.slice('/api/order/'.length));
      const uuid = rest.split('/')[0]?.trim() ?? '';
      if (
        !uuid ||
        uuid.includes('..') ||
        uuid.includes('/') ||
        uuid.includes('\\')
      ) {
        sendJson(res, 400, {
          success: false,
          message: 'UUID do pedido inválido.',
        });
        return;
      }
      await orderGetHandler(res, env, uuid);
      return;
    }

    next();
  };
}

export function fruitfyProxyPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'fruitfy-pix-proxy',
    configureServer(server) {
      server.middlewares.use(fruitfyMiddleware(env));
    },
    configurePreviewServer(server) {
      server.middlewares.use(fruitfyMiddleware(env));
    },
  };
}
