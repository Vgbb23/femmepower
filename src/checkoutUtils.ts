/**
 * Formatação e validação para checkout (CPF, e-mail, telefone, CEP).
 */

export function onlyDigits(s: string): string {
  return s.replace(/\D/g, '');
}

export function formatCpfDigits(digits: string): string {
  const d = digits.slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export function formatCepDigits(digits: string): string {
  const d = digits.slice(0, 8);
  if (d.length <= 5) return d;
  return `${d.slice(0, 5)}-${d.slice(5)}`;
}

/** Telefone BR: armazena só dígitos (10 ou 11), exibe (DD) N... */
export function formatPhoneDigits(digits: string): string {
  const d = digits.slice(0, 11);
  if (d.length === 0) return '';
  const dd = d.slice(0, 2);
  const rest = d.slice(2);
  if (d.length <= 2) return `(${dd}`;
  if (rest.length <= 4) return `(${dd}) ${rest}`;
  if (d.length <= 10) {
    return `(${dd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
  }
  return `(${dd}) ${rest.slice(0, 5)}-${rest.slice(5)}`;
}

export function isValidEmail(email: string): boolean {
  const t = email.trim();
  if (!t) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(t);
}

export function validateCpfDigits(cpf: string): boolean {
  const d = onlyDigits(cpf);
  if (d.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(d)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(d[i], 10) * (10 - i);
  let rest = (sum * 10) % 11;
  if (rest === 10) rest = 0;
  if (rest !== parseInt(d[9], 10)) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(d[i], 10) * (11 - i);
  rest = (sum * 10) % 11;
  if (rest === 10) rest = 0;
  return rest === parseInt(d[10], 10);
}

/** 55 + DDD + número (só dígitos) para a API */
export function phoneToApiDigits(phoneDigits: string): string {
  const d = onlyDigits(phoneDigits);
  if (d.startsWith('55') && d.length >= 12) return d;
  if (d.length >= 10) return `55${d}`;
  return d;
}

function normalizeQrDataUri(raw: string): string {
  const v = raw.trim();
  if (v.startsWith('data:')) return v;
  return `data:image/png;base64,${v}`;
}

/** Lê payload PIX no formato Fruitfy: data.pix.code + data.pix.qr_code_base64 (prioridade máxima). */
function extractFromPixObject(
  p: Record<string, unknown>,
  orderUuid: string | undefined,
  fallbackQr?: string
): { copyPaste: string; qrBase64?: string; orderUuid?: string } | null {
  const qrFromPix =
    typeof p.qr_code_base64 === 'string' && p.qr_code_base64.length > 20
      ? p.qr_code_base64.startsWith('data:')
        ? p.qr_code_base64
        : normalizeQrDataUri(p.qr_code_base64)
      : fallbackQr;

  const codeKeys = ['code', 'copy_and_paste', 'copy_paste', 'qrcode_text', 'emv', 'payload'];
  for (const k of codeKeys) {
    const raw = p[k];
    const v =
      typeof raw === 'string'
        ? raw.trim()
        : raw != null && typeof raw !== 'object'
          ? String(raw).trim()
          : '';
    if (v.length >= 15) {
      return { copyPaste: v, qrBase64: qrFromPix, orderUuid };
    }
  }
  return null;
}

export function extractPixFromFruitfyResponse(json: unknown): {
  copyPaste: string;
  qrBase64?: string;
  orderUuid?: string;
} | null {
  if (!json || typeof json !== 'object') return null;
  const root = json as Record<string, unknown>;
  const data =
    root.data && typeof root.data === 'object'
      ? (root.data as Record<string, unknown>)
      : root;

  const orderUuid =
    typeof data.order_id === 'string'
      ? data.order_id
      : typeof data.uuid === 'string'
        ? data.uuid
        : typeof data.order_uuid === 'string'
          ? data.order_uuid
          : typeof data.id === 'string'
            ? data.id
            : undefined;

  const qrKeys = [
    'qrcode_base64',
    'qr_code_base64',
    'pix_qrcode_base64',
    'qr_code_image',
    'pix_qr_code_base64',
  ];
  let qrFlat: string | undefined;
  for (const k of qrKeys) {
    const v = data[k];
    if (typeof v === 'string' && v.length > 20) {
      qrFlat = v.startsWith('data:') ? v : normalizeQrDataUri(v);
      break;
    }
  }

  // 1) Fruitfy: objeto data.pix (sempre antes de chaves “planas” no mesmo nível)
  const rawPix = data.pix ?? root.pix;
  if (rawPix != null) {
    if (typeof rawPix === 'object') {
      const got = extractFromPixObject(rawPix as Record<string, unknown>, orderUuid, qrFlat);
      if (got) return got;
    }
    if (typeof rawPix === 'string') {
      try {
        const parsed = JSON.parse(rawPix) as Record<string, unknown>;
        const got = extractFromPixObject(parsed, orderUuid, qrFlat);
        if (got) return got;
      } catch {
        /* ignore */
      }
    }
  }

  const copyKeys = [
    'pix_copy_and_paste',
    'pix_copy_paste',
    'copy_and_paste',
    'copy_paste',
    'emv',
    'qrcode_text',
    'qr_code_text',
    'br_code',
    'brcode',
    'pix_payload',
  ];
  for (const k of copyKeys) {
    const v = data[k];
    if (typeof v === 'string' && v.trim().length >= 15) {
      return { copyPaste: v.trim(), qrBase64: qrFlat, orderUuid };
    }
  }

  if (data.payment && typeof data.payment === 'object') {
    const p = data.payment as Record<string, unknown>;
    for (const k of ['pix_copy_and_paste', 'copy_and_paste', 'qrcode']) {
      const v = p[k];
      if (typeof v === 'string' && v.trim().length >= 15) {
        return { copyPaste: v.trim(), qrBase64: qrFlat, orderUuid };
      }
    }
  }

  return null;
}

export function qrCodeImgSrcFromPayload(copyPaste: string): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=10&data=${encodeURIComponent(copyPaste)}`;
}

/** Resposta GET /api/order/{uuid} Fruitfy: `data.status` (ex.: waiting_payment, paid). */
export function extractOrderStatus(json: unknown): string | undefined {
  if (!json || typeof json !== 'object') return undefined;
  const root = json as Record<string, unknown>;
  const data =
    root.data && typeof root.data === 'object'
      ? (root.data as Record<string, unknown>)
      : root;
  const s = data.status;
  return typeof s === 'string' ? s.trim().toLowerCase() : undefined;
}
