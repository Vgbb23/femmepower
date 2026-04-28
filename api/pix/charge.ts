import { getEnv, normalizeBody, readUtm, sendJson } from '../_fruitfy.js';

type Req = { method?: string; body?: unknown };
type Res = {
  status: (code: number) => Res;
  json: (body: unknown) => unknown;
};

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { success: false, message: 'Method Not Allowed' });
  }

  const env = getEnv();
  if (!env.token || !env.storeId || !env.productId) {
    return sendJson(res, 500, {
      success: false,
      message:
        'PIX nao configurado: defina FRUITFY_API_TOKEN, FRUITFY_STORE_ID e FRUITFY_PRODUCT_ID nas variaveis da Vercel.',
    });
  }

  const client = normalizeBody(req.body);
  const totalReais = Number(client.totalReais);
  if (!Number.isFinite(totalReais) || totalReais <= 0 || totalReais > 500_000) {
    return sendJson(res, 422, {
      success: false,
      message: 'Valor do pedido invalido.',
    });
  }

  const name = String(client.name ?? '').trim();
  const email = String(client.email ?? '').trim();
  let phone = String(client.phone ?? '').replace(/\D/g, '');
  const cpf = String(client.cpf ?? '').replace(/\D/g, '');

  if (!name || !email || phone.length < 10 || cpf.length !== 11) {
    return sendJson(res, 422, {
      success: false,
      message: 'Preencha nome, email, celular e CPF validos.',
    });
  }

  if (!phone.startsWith('55') || phone.length < 12) {
    phone = phone.length >= 10 ? `55${phone}` : phone;
  }

  const payload: Record<string, unknown> = {
    name,
    email,
    phone,
    cpf,
    items: [{ id: env.productId, value: Math.round(totalReais * 100), quantity: 1 }],
  };

  const utm = readUtm(client.urlParams ?? client.tracking ?? client.query);
  if (utm) payload.utm = utm;

  try {
    const r = await fetch(env.pixUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.token}`,
        'Store-Id': env.storeId,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Accept-Language': 'pt_BR',
      },
      body: JSON.stringify(payload),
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
        error instanceof Error ? error.message : 'Falha ao contatar a Fruitfy.',
    });
  }
}
