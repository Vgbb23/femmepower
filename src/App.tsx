/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  extractOrderStatus,
  extractPixFromFruitfyResponse,
  formatCepDigits,
  formatCpfDigits,
  formatPhoneDigits,
  isValidEmail,
  onlyDigits,
  phoneToApiDigits,
  qrCodeImgSrcFromPayload,
  validateCpfDigits,
} from './checkoutUtils';
import {
  parseLocationSearch,
  serializeQueryParams,
} from './urlTracking';
import { 
  CheckCircle2, 
  ChevronRight, 
  ArrowRight, 
  Star, 
  ShieldCheck, 
  Zap, 
  HelpCircle, 
  Package, 
  Clock, 
  Heart,
  TrendingUp,
  Camera,
  Users,
  ShoppingCart,
  Truck,
  CreditCard,
  User,
  MapPin,
  Copy,
  ChevronLeft,
  Calendar,
  Check,
  Lock,
  X
} from 'lucide-react';

// --- Types ---
type View = 'landing' | 'checkout' | 'success';

type CepLookupStatus = 'idle' | 'loading' | 'found' | 'not_found' | 'error';
type PixPaymentStatus = 'waiting_payment' | 'paid' | 'failed';

interface OrderData {
  name: string;
  email: string;
  cpf: string;
  phone: string;
  cep: string;
  address: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  shippingType: 'free' | 'sedex';
  kitSize: number;
  quantity: number;
  total: number;
}

// --- Components ---

const Button = ({ children, className = "", onClick }: { children: React.ReactNode, className?: string, onClick?: () => void }) => (
  <button 
    onClick={onClick}
    className={`w-full py-4 px-8 rounded-full font-bold text-lg shadow-xl hover:shadow-2xl transition-all active:scale-95 uppercase tracking-wider ${className}`}
  >
    {children}
  </button>
);

const SectionTitle = ({ children, light = false }: { children: React.ReactNode, light?: boolean }) => (
  <h2 className={`text-2xl md:text-3xl font-extrabold text-center mb-12 ${light ? 'text-white' : 'text-slate-900'} leading-tight`}>
    {children}
  </h2>
);

const Badge = ({ children }: { children: React.ReactNode }) => (
  <span className="bg-pink-100 text-pink-600 text-xs font-bold px-3 py-1 rounded-full uppercase tracking-widest mb-4 inline-block">
    {children}
  </span>
);

export default function App() {
  const [view, setView] = useState<View>('landing');
  const [timeLeft, setTimeLeft] = useState(600); // 10 minutes
  const [showAllReviews, setShowAllReviews] = useState(false);
  
  const PIX_CHARGE_URL = '/api/pix/charge';

  const [pixSession, setPixSession] = useState<{
    copyPaste: string;
    qrSrc: string;
    /** UUID do pedido Fruitfy (`order_id` na resposta da cobrança) para GET /api/order/{order}. */
    orderId?: string;
  } | null>(null);
  const [pixSubmitting, setPixSubmitting] = useState(false);
  const [checkoutAttempted, setCheckoutAttempted] = useState(false);
  const [pixPaymentSeconds, setPixPaymentSeconds] = useState(30 * 60);
  const [copyPixToastVisible, setCopyPixToastVisible] = useState(false);
  const [pixStatus, setPixStatus] = useState<PixPaymentStatus>('waiting_payment');

  const [queryParams, setQueryParams] = useState<Record<string, string>>(() =>
    typeof window !== 'undefined'
      ? parseLocationSearch(window.location.search)
      : {}
  );

  /** Mantém ?utm=... e demais query params visíveis ao trocar landing / checkout / PIX. */
  useEffect(() => {
    const search = serializeQueryParams(queryParams);
    const path = window.location.pathname || '/';
    const nextUrl = search ? `${path}?${search}` : path;
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== nextUrl) {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [view, queryParams]);

  useEffect(() => {
    const onPopState = () => {
      setQueryParams(parseLocationSearch(window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [order, setOrder] = useState<OrderData>({
    name: '',
    email: '',
    cpf: '',
    phone: '',
    cep: '',
    address: '',
    number: '',
    complement: '',
    neighborhood: '',
    city: '',
    state: '',
    shippingType: 'free',
    kitSize: 1,
    quantity: 1,
    total: 29.90
  });

  const [cepLookupStatus, setCepLookupStatus] = useState<CepLookupStatus>('idle');

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  useEffect(() => {
    if (order.cep.length !== 8) {
      setCepLookupStatus('idle');
      return;
    }
    let cancelled = false;
    setCepLookupStatus('loading');
    (async () => {
      try {
        const response = await fetch(`https://viacep.com.br/ws/${order.cep}/json/`);
        const data = await response.json();
        if (cancelled) return;
        if (data.erro) {
          setCepLookupStatus('not_found');
          setOrder((prev) => ({
            ...prev,
            address: '',
            neighborhood: '',
            city: '',
            state: '',
          }));
        } else {
          setCepLookupStatus('found');
          setOrder((prev) => ({
            ...prev,
            address: data.logradouro ?? '',
            neighborhood: data.bairro ?? '',
            city: data.localidade ?? '',
            state: data.uf ?? '',
          }));
        }
      } catch (error) {
        console.error('Erro ao buscar CEP:', error);
        if (!cancelled) {
          setCepLookupStatus('error');
          setOrder((prev) => ({
            ...prev,
            address: '',
            neighborhood: '',
            city: '',
            state: '',
          }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [order.cep]);

  const getKitPrice = (size: number) => {
    if (size === 3) return 67.90;
    if (size === 5) return 99.90;
    return 29.90;
  };

  const getKitImage = (size: number) => {
    if (size === 3) return "https://i.ibb.co/Y4v20N3k/image.png";
    if (size === 5) return "https://i.ibb.co/yB7fqFFT/image.png";
    return "https://i.ibb.co/MxbyrgLm/image.png";
  };

  const updateQuantity = (q: number) => {
    const kitPrice = getKitPrice(order.kitSize);
    const baseTotal = q * kitPrice;
    const shippingCost = order.shippingType === 'sedex' ? 19.85 : 0;
    setOrder(prev => ({ ...prev, quantity: q, total: parseFloat((baseTotal + shippingCost).toFixed(2)) }));
  };

  const handleShippingChange = (type: 'free' | 'sedex') => {
    const q = order.quantity;
    const kitPrice = getKitPrice(order.kitSize);
    const baseTotal = q * kitPrice;
    const shippingCost = type === 'sedex' ? 19.85 : 0;
    setOrder(prev => ({ ...prev, shippingType: type, total: parseFloat((baseTotal + shippingCost).toFixed(2)) }));
  };

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const [currImage, setCurrImage] = useState(0);
  const transformationImages = [
    "https://i.ibb.co/YFgJtMxq/image.png",
    "https://i.ibb.co/gFRQhLLq/image.png",
    "https://i.ibb.co/8DN9rztV/image.png"
  ];

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrImage((prev) => (prev + 1) % transformationImages.length);
    }, 4000);
    return () => clearInterval(interval);
  }, []);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const scrollToPricing = () => {
    document.getElementById('oferta')?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (view !== 'success') return;
    setPixPaymentSeconds(30 * 60);
    setPixStatus('waiting_payment');
    const t = setInterval(() => {
      setPixPaymentSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [view]);

  /** Doc Fruitfy: GET /api/order/{uuid} — acompanha o campo `status` para atualizar a UI. */
  useEffect(() => {
    if (view !== 'success' || !pixSession?.orderId) return;

    let stopped = false;
    const orderId = pixSession.orderId;

    const poll = async () => {
      if (stopped) return;
      try {
        const res = await fetch(
          `/api/order/${encodeURIComponent(orderId)}`,
          { headers: { Accept: 'application/json' } }
        );
        const json: unknown = await res.json();
        const status = extractOrderStatus(json);
        if (status === 'paid') {
          setPixStatus('paid');
          stopped = true;
          return;
        }
        if (
          status &&
          ['canceled', 'cancelled', 'refused', 'failed'].includes(status)
        ) {
          setPixStatus('failed');
          stopped = true;
        }
      } catch {
        /* mantém polling */
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 200);

    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [view, pixSession?.orderId]);

  useEffect(() => {
    if (!copyPixToastVisible) return;
    const timer = window.setTimeout(() => {
      setCopyPixToastVisible(false);
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [copyPixToastVisible]);

  const finalizeCheckout = async () => {
    setCheckoutAttempted(true);

    const cpfDigits = onlyDigits(order.cpf);
    const phoneDigits = onlyDigits(order.phone);
    const emailOk = isValidEmail(order.email);
    const cpfOk = cpfDigits.length === 11 && validateCpfDigits(order.cpf);
    const phoneOk = phoneDigits.length >= 10 && phoneDigits.length <= 11;

    if (!order.name.trim() || !order.address.trim() || !order.number.trim()) {
      alert('Por favor preencha nome completo e endereço com número.');
      return;
    }
    if (!emailOk || !cpfOk || !phoneOk) {
      return;
    }

    setPixSubmitting(true);
    try {
      const res = await fetch(PIX_CHARGE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: order.name.trim(),
          email: order.email.trim(),
          phone: phoneToApiDigits(order.phone),
          cpf: cpfDigits,
          totalReais: order.total,
          urlParams: queryParams,
        }),
      });
      let json: Record<string, unknown> = {};
      try {
        json = (await res.json()) as Record<string, unknown>;
      } catch {
        json = {};
      }
      if (!res.ok) {
        const msg =
          typeof json.message === 'string'
            ? json.message
            : `Não foi possível gerar o PIX (${res.status}).`;
        alert(msg);
        return;
      }
      if (json.success === false || json.success === 'false') {
        const msg =
          typeof json.message === 'string'
            ? json.message
            : 'Não foi possível gerar o PIX.';
        alert(msg);
        return;
      }
      const extracted = extractPixFromFruitfyResponse(json);
      if (!extracted?.copyPaste) {
        alert(
          'A API não retornou o código PIX (copia e cola). Confira o painel Fruitfy ou os campos da resposta.'
        );
        return;
      }
      const qrSrc =
        extracted.qrBase64 ?? qrCodeImgSrcFromPayload(extracted.copyPaste);
      flushSync(() => {
        setPixSession({
          copyPaste: extracted.copyPaste,
          qrSrc,
          orderId: extracted.orderUuid,
        });
        setView('success');
      });
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Erro de rede ao gerar o PIX.');
    } finally {
      setPixSubmitting(false);
    }
  };

  const emailShowError = checkoutAttempted
    ? !isValidEmail(order.email)
    : order.email.trim().length > 0 && !isValidEmail(order.email);

  const cpfDigitsOnly = onlyDigits(order.cpf);
  const cpfShowError =
    checkoutAttempted
      ? cpfDigitsOnly.length !== 11 || !validateCpfDigits(order.cpf)
      : cpfDigitsOnly.length === 11 && !validateCpfDigits(order.cpf);

  if (view === 'checkout') {
    return (
      <div className="min-h-screen bg-slate-50 font-sans text-slate-800">
        {/* Trust Banner - Moved Above Main Banner */}
        <div className="bg-[#0f172a] py-3 px-2">
          <div className="max-w-4xl mx-auto flex items-center justify-center gap-3 sm:gap-8 md:gap-12 text-white text-[8px] sm:text-[10px] md:text-xs font-black uppercase tracking-tight sm:tracking-[0.2em] overflow-x-hidden">
            <div className="flex items-center gap-1 sm:gap-2 shrink-0"><ShieldCheck size={12} className="text-green-400 sm:size-3.5" /> <span className="whitespace-nowrap">Compra 100% Segura</span></div>
            <div className="flex items-center gap-1 sm:gap-2 shrink-0"><Truck size={12} className="text-green-400 sm:size-3.5" /> <span className="whitespace-nowrap">Envio Imediato</span></div>
            <div className="flex items-center gap-1 sm:gap-2 shrink-0"><CheckCircle2 size={12} className="text-green-400 sm:size-3.5" /> <span className="whitespace-nowrap">Garantia de 30 Dias</span></div>
          </div>
        </div>

        {/* Banner Checkout Image - Full Width */}
        <div className="w-full">
          <img 
            src="https://i.ibb.co/ZzCJvm91/Chat-GPT-Image-27-de-abr-de-2026-14-25-31.png" 
            alt="Promotion Banner" 
            className="w-full h-auto block"
            referrerPolicy="no-referrer"
          />
        </div>

        {/* Product Section exactly like image */}
        <div className="bg-white py-4 md:py-6 border-b border-slate-100 px-4 md:px-0">
          <div className="max-w-2xl mx-auto flex items-center gap-4 md:gap-8">
            <div className="w-20 h-20 md:w-32 md:h-32 bg-slate-50 rounded-3xl p-2 flex items-center justify-center border border-slate-100 shadow-inner shrink-0">
              <img 
                src={getKitImage(order.kitSize)} 
                alt="Produto" 
                className="w-full h-full object-contain drop-shadow-lg"
              />
            </div>
            <div className="flex-grow space-y-1 md:space-y-3">
              <div>
                <h3 className="text-base md:text-xl font-black text-[#0f172a] mb-0.5 leading-none uppercase tracking-tight">KIT {order.kitSize} {order.kitSize === 1 ? 'UNIDADE' : 'UNIDADES'} FEMME POWER</h3>
                <p className="text-[10px] md:text-xs text-slate-400 font-bold uppercase tracking-tight">Controle Metabólico Ativo</p>
              </div>
              
              <div className="flex items-center gap-3 md:gap-5 pt-1">
                <div className="flex items-center gap-3 md:gap-5">
                  <button 
                    onClick={() => order.quantity > 1 && updateQuantity(order.quantity - 1)}
                    className="w-8 h-8 md:w-10 md:h-10 rounded-xl bg-[#f1f5f9] flex items-center justify-center hover:bg-slate-200 transition-colors text-lg md:text-xl font-light text-slate-600"
                  >-</button>
                  <span className="font-black text-base md:text-xl text-slate-900 w-5 text-center">{order.quantity}</span>
                  <button 
                    onClick={() => updateQuantity(order.quantity + 1)}
                    className="w-8 h-8 md:w-10 md:h-10 rounded-xl bg-[#f1f5f9] flex items-center justify-center hover:bg-slate-200 transition-colors text-lg md:text-xl font-light text-slate-600"
                  >+</button>
                </div>
                
                <div className="ml-auto text-right">
                  <p className="text-[10px] md:text-xs text-slate-400 font-bold uppercase mb-0.5">{order.quantity > 1 ? 'Subtotal' : 'Preço'}</p>
                  <p className="font-black text-lg md:text-2xl text-pink-600 italic leading-none tracking-tighter">
                    R$ {(order.total - (order.shippingType === 'sedex' ? 19.85 : 0)).toFixed(2)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <main className="max-w-4xl mx-auto p-4 md:p-8 grid lg:grid-cols-2 gap-8">
          
          {/* LADO ESQUERDO: FORMULÁRIOS */}
          <div className="space-y-6">
            
            {/* 1. DADOS PESSOAIS */}
            <div className="bg-white p-5 md:p-8 rounded-3xl shadow-sm border border-slate-100">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-10 h-10 bg-pink-100 rounded-xl flex items-center justify-center text-pink-600 flex-shrink-0">
                  <User size={20} />
                </div>
                <h2 className="text-base md:text-lg font-black text-slate-900 uppercase">Dados Pessoais</h2>
              </div>
              <div className="space-y-4">
                <input 
                  type="text" placeholder="Nome Completo" 
                  value={order.name} onChange={(e) => setOrder({...order, name: e.target.value})}
                  className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-pink-500 focus:bg-white transition-all text-sm md:text-base"
                />
                <div>
                  <input 
                    type="email" placeholder="E-mail" 
                    autoComplete="email"
                    value={order.email} onChange={(e) => setOrder({...order, email: e.target.value})}
                    className={`w-full p-4 bg-slate-50 border rounded-2xl focus:outline-none focus:ring-2 transition-all text-sm md:text-base ${
                      emailShowError
                        ? 'border-red-400 ring-2 ring-red-100 focus:ring-red-400 focus:bg-white bg-red-50/40'
                        : 'border-slate-200 focus:ring-pink-500 focus:bg-white'
                    }`}
                  />
                  {emailShowError && (
                    <p className="mt-1.5 text-xs font-bold text-red-600">
                      {!order.email.trim()
                        ? 'Informe seu e-mail.'
                        : 'Digite um e-mail válido (ex.: nome@provedor.com.br).'}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <input 
                      type="text" placeholder="CPF" 
                      inputMode="numeric"
                      autoComplete="off"
                      value={formatCpfDigits(order.cpf)}
                      onChange={(e) =>
                        setOrder({
                          ...order,
                          cpf: onlyDigits(e.target.value).slice(0, 11),
                        })}
                      className={`w-full p-4 bg-slate-50 border rounded-2xl focus:outline-none focus:ring-2 transition-all text-sm md:text-base tracking-wide ${
                        cpfShowError
                          ? 'border-red-400 ring-2 ring-red-100 focus:ring-red-400 focus:bg-white bg-red-50/40'
                          : 'border-slate-200 focus:ring-pink-500 focus:bg-white'
                      }`}
                    />
                    {cpfShowError && (
                      <p className="mt-1.5 text-xs font-bold text-red-600">
                        CPF inválido. Confira os 11 dígitos.
                      </p>
                    )}
                  </div>
                  <div>
                    <input 
                      type="text" placeholder="Celular (DDD + número)" 
                      inputMode="tel"
                      autoComplete="tel"
                      value={formatPhoneDigits(order.phone)}
                      onChange={(e) =>
                        setOrder({
                          ...order,
                          phone: onlyDigits(e.target.value).slice(0, 11),
                        })}
                      className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-pink-500 focus:bg-white transition-all text-sm md:text-base tracking-wide tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </div>


            {/* 2. DADOS DE ENTREGA */}
            <div className="bg-white p-5 md:p-8 rounded-3xl shadow-sm border border-slate-100">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-10 h-10 bg-purple-100 rounded-xl flex items-center justify-center text-purple-600 flex-shrink-0">
                  <MapPin size={20} />
                </div>
                <h2 className="text-base md:text-lg font-black text-slate-900 uppercase">Endereço de Entrega</h2>
              </div>
              <div className="space-y-4">
                <div className="relative">
                  <input 
                    type="text" placeholder="CEP"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={9}
                    value={formatCepDigits(order.cep)}
                    onChange={(e) =>
                      setOrder({
                        ...order,
                        cep: onlyDigits(e.target.value).slice(0, 8),
                      })}
                    className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-pink-500 focus:bg-white transition-all text-sm md:text-base tracking-wide tabular-nums"
                  />
                  {order.cep.length === 8 && cepLookupStatus === 'loading' && (
                    <div className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] text-slate-500 font-bold uppercase">Buscando…</div>
                  )}
                  {order.cep.length === 8 && cepLookupStatus === 'found' && (
                    <div className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] text-green-600 font-bold uppercase">CEP localizado</div>
                  )}
                  {order.cep.length === 8 && cepLookupStatus === 'not_found' && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 max-w-[min(200px,55%)] text-right text-[10px] text-amber-700 font-bold leading-tight">
                      CEP não encontrado — preencha o endereço abaixo
                    </div>
                  )}
                  {order.cep.length === 8 && cepLookupStatus === 'error' && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 max-w-[min(200px,55%)] text-right text-[10px] text-red-600 font-bold leading-tight">
                      Não foi possível buscar o CEP — tente de novo ou preencha manualmente
                    </div>
                  )}
                </div>
                <input 
                  type="text" placeholder="Endereço (Rua, Av, etc)" 
                  value={order.address} onChange={(e) => setOrder({...order, address: e.target.value})}
                  className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-pink-500 focus:bg-white transition-all text-sm md:text-base"
                />
                <div className="grid grid-cols-3 gap-3 md:gap-4">
                  <input 
                    type="text" placeholder="Número" 
                    value={order.number} onChange={(e) => setOrder({...order, number: e.target.value})}
                    className="col-span-1 p-4 bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-pink-500 focus:bg-white transition-all text-sm md:text-base" 
                  />
                  <input 
                    type="text" placeholder="Bairro" 
                    value={order.neighborhood} onChange={(e) => setOrder({...order, neighborhood: e.target.value})}
                    className="col-span-2 p-4 bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-pink-500 focus:bg-white transition-all text-sm md:text-base" 
                  />
                </div>
                <input 
                  type="text" placeholder="Complemento (Opcional)" 
                  value={order.complement} onChange={(e) => setOrder({...order, complement: e.target.value})}
                  className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-pink-500 focus:bg-white transition-all text-sm md:text-base" 
                />
              </div>
            </div>

            {/* 3. OPÇÕES DE FRETE - ONLY SHOWS IF CEP HAS 8 DIGITS */}
            {order.cep.length === 8 && (
              <div className="bg-white p-5 md:p-8 rounded-3xl shadow-sm border border-slate-100 animate-in fade-in slide-in-from-top-4 duration-500">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-10 h-10 bg-green-100 rounded-xl flex items-center justify-center text-green-600 flex-shrink-0">
                    <Truck size={20} />
                  </div>
                  <h2 className="text-base md:text-lg font-black text-slate-900 uppercase">Opções de Envio</h2>
                </div>
                <div className="space-y-4">
                  <label className={`flex items-center justify-between p-4 md:p-5 border-2 rounded-2xl cursor-pointer transition-all ${order.shippingType === 'free' ? 'border-pink-500 bg-pink-50/30' : 'border-slate-100 hover:border-slate-200'}`}>
                    <div className="flex items-center gap-3 md:gap-4">
                      <input type="radio" checked={order.shippingType === 'free'} onChange={() => handleShippingChange('free')} className="text-pink-600 w-5 h-5 flex-shrink-0" />
                      <div>
                        <p className="font-bold text-slate-900 text-sm md:text-base">Frete Grátis</p>
                        <p className="text-[10px] md:text-xs text-slate-500">Prazo: 7 a 10 dias úteis</p>
                      </div>
                    </div>
                    <span className="font-black text-green-600 text-xs md:text-sm">GRÁTIS</span>
                  </label>
                  <label className={`flex items-center justify-between p-4 md:p-5 border-2 rounded-2xl cursor-pointer transition-all ${order.shippingType === 'sedex' ? 'border-pink-500 bg-pink-50/30' : 'border-slate-100 hover:border-slate-200'}`}>
                    <div className="flex items-center gap-3 md:gap-4">
                      <input type="radio" checked={order.shippingType === 'sedex'} onChange={() => handleShippingChange('sedex')} className="text-pink-600 w-5 h-5 flex-shrink-0" />
                      <div>
                        <p className="font-bold text-slate-900 text-sm md:text-base">SEDEX Prioritário</p>
                        <p className="text-[10px] md:text-xs text-slate-500">Prazo: 2 a 3 dias úteis</p>
                      </div>
                    </div>
                    <span className="font-black text-slate-900 text-xs md:text-sm whitespace-nowrap">R$ 19,85</span>
                  </label>
                </div>
              </div>
            )}

            {/* 4. PAGAMENTO */}
            <div className="bg-white p-6 md:p-8 rounded-3xl shadow-sm border border-slate-100">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center text-blue-600">
                  <CreditCard size={20} />
                </div>
                <h2 className="text-lg font-black text-slate-900 uppercase">Forma de Pagamento</h2>
              </div>
              <div className="p-5 border-2 border-pink-500 bg-pink-50/30 rounded-2xl flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-white rounded-lg flex items-center justify-center border border-pink-100 shadow-sm overflow-hidden p-1">
                    <img 
                      src="https://i.ibb.co/6RPMNKvz/image.png" 
                      alt="PIX" 
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div>
                    <p className="font-bold text-slate-900">Pagamento via PIX</p>
                    <p className="text-[10px] text-pink-600 font-bold uppercase">
                      + Liberação instantânea do pedido
                    </p>
                  </div>
                </div>
                <div className="w-6 h-6 bg-pink-500 rounded-full flex items-center justify-center text-white">
                  <Check size={14} strokeWidth={4} />
                </div>
              </div>
            </div>
          </div>

          {/* LADO DIREITO: RESUMO DO PEDIDO */}
          <div className="space-y-6">
            <div className="bg-white p-6 md:p-8 rounded-3xl shadow-xl border border-slate-100 sticky top-24">
              <h2 className="text-xl font-black text-slate-900 mb-8 border-b border-slate-100 pb-4">Resumo do Pedido</h2>
              
              {/* Product Info */}
              <div className="flex items-center gap-6 mb-8 group">
                <div className="w-24 h-24 bg-slate-50 rounded-2xl p-2 flex items-center justify-center border border-slate-100">
                  <img 
                    src={getKitImage(order.kitSize)} 
                    alt="Produto" 
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="flex-grow">
                  <h3 className="font-black text-slate-900 mb-1 leading-none uppercase text-sm">KIT {order.kitSize} {order.kitSize === 1 ? 'UNIDADE' : 'UNIDADES'}</h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase mb-3 tracking-tighter">FEMME POWER Nutra</p>
                  
                  {/* Qty Selector */}
                  <div className="flex items-center gap-3">
                    <button 
                      onClick={() => order.quantity > 1 && updateQuantity(order.quantity - 1)}
                      className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center hover:bg-slate-200 transition-colors"
                    >-</button>
                    <span className="font-black text-slate-900">{order.quantity}</span>
                    <button 
                      onClick={() => updateQuantity(order.quantity + 1)}
                      className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center hover:bg-slate-200 transition-colors"
                    >+</button>
                  </div>
                </div>
              </div>

              {/* Totals */}
              <div className="space-y-4 mb-8">
                <div className="flex justify-between text-slate-500 font-medium">
                  <span>Subtotal</span>
                  <span>R$ {(order.total - (order.shippingType === 'sedex' ? 19.85 : 0)).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-500 font-medium">
                  <span>Frete</span>
                  <span className={order.shippingType === 'free' ? 'text-green-600' : ''}>
                    {order.shippingType === 'free' ? 'Gratuito' : 'R$ 19,85'}
                  </span>
                </div>
                <div className="flex justify-between items-center bg-slate-50 p-6 rounded-2xl mt-6">
                  <span className="text-slate-900 font-black text-lg">TOTAL</span>
                  <span className="text-pink-600 font-black text-3xl">R$ {order.total.toFixed(2)}</span>
                </div>
              </div>

              <button 
                type="button"
                disabled={pixSubmitting}
                onClick={() => void finalizeCheckout()}
                className="w-full py-4 md:py-5 bg-gradient-to-r from-pink-600 via-purple-600 to-indigo-600 text-white font-black rounded-2xl hover:brightness-110 transition-all shadow-lg shadow-pink-200 uppercase tracking-widest text-xs md:text-sm active:scale-95 flex items-center justify-center gap-3 group px-4 disabled:opacity-60 disabled:pointer-events-none"
              >
                <span className="whitespace-nowrap">
                  {pixSubmitting ? 'Gerando PIX…' : 'Finalizar Pedido Agora'}
                </span>
                {!pixSubmitting && (
                  <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform shrink-0" />
                )}
              </button>
            </div>
          </div>
        </main>

        {/* FEEDBACKS AND TRUST SECTION - AT THE BOTTOM */}
        <div className="max-w-4xl mx-auto px-4 pb-12 space-y-12">
          {/* Security badges */}
          <div className="flex flex-wrap justify-center gap-8 md:gap-16 opacity-30 grayscale saturate-0 pointer-events-none border-t border-slate-200 pt-8 mt-8">
            <div className="flex items-center gap-2 font-black text-[10px] tracking-widest whitespace-nowrap"><ShieldCheck size={20} /> COMPRA SEGURA</div>
            <div className="flex items-center gap-2 font-black text-[10px] tracking-widest whitespace-nowrap"><Truck size={20} /> ENVIO IMEDIATO</div>
            <div className="flex items-center gap-2 font-black text-[10px] tracking-widest whitespace-nowrap"><CheckCircle2 size={20} /> SATISFAÇÃO 100%</div>
          </div>

          <div className="grid md:grid-cols-2 gap-8 items-start">
            <div className="space-y-6">
              <h3 className="text-slate-900 font-black text-xl italic uppercase tracking-tighter">O que dizem nossas clientes:</h3>
              <div className="grid gap-4">
                {[
                  { name: "Adriana", text: "Entrega super rápida! Produto chegou lacrado e já senti diferença na energia.", stars: 5 },
                  { name: "Renata", text: "O suporte tirou todas as minhas dúvidas de frete pelo WhatsApp. Podem confiar.", stars: 5 },
                  { name: "Monica", text: "Já é minha terceira compra aqui no site. O Femme Power é um caminho sem volta pra mim.", stars: 5 }
                ].map((f, i) => (
                  <div key={i} className="p-5 bg-white rounded-2xl border border-slate-100 flex flex-col gap-2 shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800 text-sm flex items-center gap-2">
                        <div className="w-6 h-6 bg-slate-100 rounded-full flex items-center justify-center text-[10px]">👤</div>
                        {f.name}
                      </span>
                      <div className="flex gap-0.5 text-yellow-500">
                        {Array(f.stars).fill(0).map((_, j) => <Star key={j} size={10} fill="currentColor" />)}
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500 italic leading-relaxed">"{f.text}"</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-slate-900 p-6 md:p-8 rounded-[2rem] text-white space-y-4 shadow-2xl shadow-slate-200 relative overflow-hidden group">
                <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 rounded-full -mr-16 -mt-16 blur-2xl group-hover:bg-white/10 transition-colors" />
                <div className="flex items-center gap-4 relative z-10">
                    <div className="w-14 h-14 bg-gradient-to-br from-pink-500 to-purple-600 rounded-2xl flex items-center justify-center shadow-lg transform -rotate-3 group-hover:rotate-0 transition-transform">
                        <span className="font-black italic text-xl">30d</span>
                    </div>
                    <div>
                        <h3 className="font-black text-lg uppercase italic tracking-tighter leading-none mb-1">Satisfação Garantida</h3>
                        <div className="flex gap-0.5 text-yellow-400">
                           <Star size={10} fill="currentColor" />
                           <Star size={10} fill="currentColor" />
                           <Star size={10} fill="currentColor" />
                           <Star size={10} fill="currentColor" />
                           <Star size={10} fill="currentColor" />
                        </div>
                    </div>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed font-bold italic border-l-2 border-pink-500 pl-4 py-1">
                    Teste o produto por 30 dias. Se não amar os resultados, devolvemos seu dinheiro. Sem perguntas, sem burocracia.
                </p>
                <div className="flex items-center gap-2 pt-2 border-t border-white/10 opacity-50">
                   <ShieldCheck size={14} />
                   <span className="text-[9px] font-black uppercase tracking-widest">Selo de Autencidade Digital</span>
                </div>
            </div>
          </div>
        </div>

        <footer className="py-12 px-6 text-center text-slate-400 text-[10px] uppercase font-bold tracking-widest max-w-4xl mx-auto space-y-4">
          <p>© 2026 Femme Power – Todos os direitos reservados. Terra Vida Natural LTDA.</p>
          <div className="flex justify-center gap-4 opacity-30">
            <ShieldCheck size={24} />
            <Package size={24} />
            <Truck size={24} />
          </div>
        </footer>
      </div>
    );
  }

  if (view === 'success') {
    if (!pixSession) {
      return (
        <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-4 p-8">
          <div className="w-12 h-12 border-4 border-pink-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-slate-600 font-bold text-sm">Preparando seu PIX…</p>
        </div>
      );
    }

    const { copyPaste } = pixSession;
    const copyPastePreview =
      copyPaste.length > 220 ? `${copyPaste.slice(0, 220)}...` : copyPaste;

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-start py-6 md:py-16 px-4 selection:bg-pink-100">
        <div className="max-w-2xl w-full bg-white rounded-[2.5rem] shadow-[0_20px_50px_rgba(0,0,0,0.05)] overflow-hidden animate-in fade-in zoom-in duration-700">
          
          {/* Professional Header - Success State */}
          <header className="bg-[#0f172a] p-10 text-center relative overflow-hidden">
            <div className="absolute inset-0 opacity-10 pointer-events-none">
              <div className="absolute top-0 left-0 w-full h-full bg-[radial-gradient(circle_at_30%_20%,_var(--tw-gradient-stops))] from-pink-500 to-transparent blur-3xl" />
            </div>
            
            <div className="relative z-10 space-y-4">
              <div className="w-16 h-16 md:w-20 md:h-20 bg-green-500 rounded-full flex items-center justify-center mx-auto shadow-[0_0_30px_rgba(34,197,94,0.4)] border-4 border-white/10">
                <CheckCircle2 size={40} className="text-white" />
              </div>
              <div className="space-y-1">
                <h1 className="text-2xl md:text-4xl font-black text-white uppercase italic tracking-tighter">Pedido Quase Concluído!</h1>
                <p className="text-slate-400 font-bold text-xs md:text-sm uppercase tracking-[0.2em]">Pagamento via PIX · Liberação instantânea do pedido</p>
                {pixSession.orderId && (
                  <p className="text-green-400/90 font-bold text-[10px] md:text-xs uppercase tracking-widest pt-2">
                    Confirmando pagamento… você será redirecionada assim que o PIX for identificado.
                  </p>
                )}
              </div>
            </div>
          </header>

          <main className="p-8 md:p-12 space-y-10">
            
            {/* Delivery Destination Info */}
            <section className="bg-slate-50 border border-slate-100 rounded-3xl p-6 md:p-8 flex items-start gap-4 md:gap-6">
              <div className="w-10 h-10 md:w-12 md:h-12 bg-white rounded-2xl flex items-center justify-center text-slate-400 border border-slate-100 shrink-0 shadow-sm">
                <MapPin size={24} />
              </div>
              <div className="space-y-2">
                <h3 className="text-slate-400 font-black text-[10px] uppercase tracking-widest leading-none">Endereço de Entrega</h3>
                <div className="space-y-0.5">
                  <p className="font-black text-[#0f172a] text-sm md:text-lg italic leading-tight">
                    {order.address}, {order.number} — {order.neighborhood}
                  </p>
                  <p className="text-slate-500 text-xs md:text-sm font-bold uppercase tracking-tight">
                    {order.city} - {order.state} | CEP {order.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2")}
                  </p>
                </div>
              </div>
            </section>

            {/* Payment Interactive Area */}
            <div className="grid md:grid-cols-2 gap-10 items-start">
              <div className="space-y-4">
                <div className="p-6 bg-slate-50 border border-slate-100 rounded-3xl">
                  <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest">Status do Pagamento</p>
                  {pixStatus === 'paid' ? (
                    <p className="mt-2 inline-flex items-center gap-2 px-3 py-1.5 bg-green-50 text-green-700 rounded-full border border-green-100 text-[10px] font-black uppercase tracking-widest">
                      <span className="w-2 h-2 bg-green-500 rounded-full" />
                      Pago
                    </p>
                  ) : (
                    <p className="mt-2 inline-flex items-center gap-2 px-3 py-1.5 bg-pink-50 text-pink-600 rounded-full border border-pink-100 text-[10px] font-black uppercase tracking-widest">
                      <span className="w-2 h-2 bg-pink-500 rounded-full animate-pulse" />
                      Aguardando pagamento
                    </p>
                  )}
                  {pixStatus === 'paid' && (
                    <p className="mt-3 text-[11px] font-bold text-green-700 uppercase tracking-wide">
                      Entrega prevista daqui 5 dias
                    </p>
                  )}
                  <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest mt-6">Total a Pagar</p>
                  <div className="text-4xl md:text-5xl font-black text-pink-600 italic tracking-tighter leading-none mt-1">R$ {order.total.toFixed(2)}</div>
                  <div className="flex items-center gap-2 mt-4 px-4 py-2 bg-red-50 text-red-500 rounded-full border border-red-100 shadow-sm w-fit">
                    <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                    <span className="text-[10px] font-black uppercase tracking-widest tabular-nums">
                      Expira em {formatTime(pixPaymentSeconds)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-4 border border-slate-100 rounded-2xl bg-slate-50/50">
                  <ShieldCheck size={20} className="text-green-500" />
                  <p className="text-[10px] md:text-xs text-slate-500 font-bold uppercase">Ambiente 100% Criptografado</p>
                </div>
              </div>

              {/* Copia e Cola Column */}
              <div className="space-y-6">
                <div className="space-y-3">
                  <h3 className="text-slate-900 font-black text-sm uppercase tracking-tight">Copia e Cola</h3>
                  <div className="group relative">
                    <div className="w-full min-h-32 max-h-40 p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl font-mono text-[10px] leading-relaxed break-all text-slate-600 overflow-y-auto transition-all group-hover:border-slate-200">
                      {copyPastePreview}
                    </div>
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-50/80 to-transparent pointer-events-none rounded-2xl" />
                  </div>
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                    Preview do codigo PIX (a copia usa o codigo completo)
                  </p>
                </div>

                <button 
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(copyPaste);
                      setCopyPixToastVisible(true);
                    } catch {
                      alert('Não foi possível copiar automaticamente. Copie o código manualmente.');
                    }
                  }}
                  className={`w-full py-5 text-white font-black rounded-2xl flex items-center justify-center gap-4 transition-all active:scale-[0.98] uppercase tracking-widest text-sm shadow-2xl shadow-slate-200 group ${
                    copyPixToastVisible
                      ? 'bg-green-600 hover:bg-green-600'
                      : 'bg-[#0f172a] hover:bg-slate-800'
                  }`}
                >
                  <Copy size={20} className="group-hover:scale-110 transition-transform" />
                  {copyPixToastVisible ? 'Copiado' : 'Copiar Codigo PIX'}
                </button>
              </div>

            </div>

            {/* Step by Step Instructions */}
            <div className="pt-10 border-t border-slate-100">
              <h3 className="text-center text-slate-400 font-black text-[10px] uppercase tracking-[0.3em] mb-8">Passo a Passo para Pagar</h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
                <div className="space-y-4 text-center group">
                  <div className="w-12 h-12 bg-slate-900 text-white rounded-2xl flex items-center justify-center mx-auto font-black text-xl italic group-hover:scale-110 transition-transform">1</div>
                  <p className="text-slate-600 text-[11px] md:text-xs font-bold leading-relaxed px-4">
                    Abra o aplicativo do seu <span className="text-slate-900">Banco</span> e escolha a opção <span className="text-pink-600">PIX</span>.
                  </p>
                </div>
                <div className="space-y-4 text-center group">
                  <div className="w-12 h-12 bg-slate-900 text-white rounded-2xl flex items-center justify-center mx-auto font-black text-xl italic group-hover:scale-110 transition-transform">2</div>
                  <p className="text-slate-600 text-[11px] md:text-xs font-bold leading-relaxed px-4">
                    Toque em <span className="text-pink-600 font-black italic">Pix Copia e Cola</span> no app do seu banco.
                  </p>
                </div>
                <div className="space-y-4 text-center group">
                  <div className="w-12 h-12 bg-slate-900 text-white rounded-2xl flex items-center justify-center mx-auto font-black text-xl italic group-hover:scale-110 transition-transform">3</div>
                  <p className="text-slate-600 text-[11px] md:text-xs font-bold leading-relaxed px-4">
                    Volte aqui, clique em <span className="text-pink-600 font-black italic">Copiar Código PIX</span> e cole no campo do banco.
                  </p>
                </div>
                <div className="space-y-4 text-center group">
                  <div className="w-12 h-12 bg-slate-900 text-white rounded-2xl flex items-center justify-center mx-auto font-black text-xl italic group-hover:scale-110 transition-transform">4</div>
                  <p className="text-slate-600 text-[11px] md:text-xs font-bold leading-relaxed px-4">
                    Confirme os dados e finalize o pagamento. A <span className="text-green-600 font-black uppercase">liberação do pedido é instantânea</span>.
                  </p>
                </div>
              </div>
            </div>

          </main>

          <AnimatePresence>
            {copyPixToastVisible && (
              <motion.div
                initial={{ opacity: 0, y: 20, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 16, scale: 0.98 }}
                transition={{ duration: 0.2 }}
                className="fixed bottom-6 right-6 z-[100] max-w-xs bg-[#0f172a] text-white px-4 py-3 rounded-2xl shadow-2xl border border-slate-700"
              >
                <p className="text-xs font-bold uppercase tracking-wide">Codigo PIX copiado com sucesso!</p>
              </motion.div>
            )}
          </AnimatePresence>

          <footer className="p-8 bg-slate-50 border-t border-slate-100 flex flex-col items-center gap-8">
            <button 
              type="button"
              onClick={() => {
                setPixSession(null);
                setCheckoutAttempted(false);
                setView('landing');
              }}
              className="text-slate-400 hover:text-slate-600 font-black text-xs uppercase tracking-widest border-b border-transparent hover:border-slate-400 transition-all"
            >
              Voltar ao Início
            </button>
            <div className="flex items-center gap-10 opacity-30 grayscale saturate-0">
               <div className="flex items-center gap-2">
                 <ShieldCheck size={24} />
                 <span className="font-black text-[9px] uppercase tracking-widest">Seguro</span>
               </div>
               <div className="flex items-center gap-2">
                 <Lock size={24} />
                 <span className="font-black text-[9px] uppercase tracking-widest">SSL 256B</span>
               </div>
               <div className="flex items-center gap-2">
                 <Truck size={24} />
                 <span className="font-black text-[9px] uppercase tracking-widest">Expresso</span>
               </div>
            </div>
          </footer>
        </div>
      </div>
    );
  }


  return (
    <div className="min-h-screen bg-neutral-50 font-sans text-slate-800 selection:bg-pink-200">
      
      {/* Sticky Top Banner */}
      <div className="bg-purple-950 text-white text-center py-2 px-4 text-sm font-medium sticky top-0 z-50">
        <p className="flex items-center justify-center gap-2">
          <Clock size={16} className="text-pink-400" />
          ESTE DESCONTO EXPIRA EM: <span className="font-bold text-pink-400 w-12">{formatTime(timeLeft)}</span>
        </p>
      </div>

      {/* 1. HERO SECTION */}
      <header className="relative pt-12 pb-24 px-6 overflow-hidden bg-pink-100">
        <div className="absolute top-0 right-0 -mr-20 -mt-20 w-96 h-96 bg-pink-200 rounded-full blur-3xl opacity-50 -z-10" />
        <div className="absolute bottom-0 left-0 -ml-20 -mb-20 w-80 h-80 bg-purple-200 rounded-full blur-3xl opacity-50 -z-10" />

        <div className="max-w-4xl mx-auto text-center space-y-6">
          <Badge>A REVOLUÇÃO DO CORPO FEMININO</Badge>
          
          <h1 className="text-3xl md:text-5xl font-black text-slate-900 leading-[1.1] tracking-tight">
            Descubra o Segredo das Mulheres que <span className="text-transparent bg-clip-text bg-gradient-to-r from-pink-500 to-purple-600">Modelam o Corpo</span> Sem Horas Tortuosas de Academia
          </h1>

          {/* Centered Product Image - Main Hero */}
          <div className="mt-4 mb-4 relative max-w-2xl mx-auto">
            <div className="bg-transparent flex items-center justify-center overflow-hidden">
              <img 
                src="https://i.ibb.co/1GmrvTXH/Chat-GPT-Image-27-de-abr-de-2026-14-29-25.png"
                alt="Femme Power Nutra"
                className="w-full h-auto object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            <motion.div 
              animate={{ y: [0, -10, 0] }}
              transition={{ duration: 4, repeat: Infinity }}
              className="absolute right-4 bottom-12 bg-white p-4 rounded-xl shadow-lg border border-pink-100 hidden md:block"
            >
              <div className="flex gap-2 items-center text-pink-500 font-bold">
                <Zap size={20} /> +87% Mais Energia
              </div>
            </motion.div>
          </div>

          <p className="text-lg md:text-xl text-slate-600 max-w-2xl mx-auto leading-relaxed">
            Finalmente chegou ao Brasil a fórmula avançada que ajuda a conquistar glúteos mais firmes, pernas definidas e a autoestima que você sempre desejou.
          </p>

          <div className="pt-6">
            <Button 
              onClick={scrollToPricing}
              className="bg-gradient-to-r from-pink-600 to-purple-600 text-white hover:scale-105"
            >
              Quero Transformar Meu Corpo Agora
            </Button>
            <div className="mt-4 flex items-center justify-center gap-2 text-sm font-semibold text-slate-500 uppercase tracking-widest">
              <ShieldCheck size={18} className="text-green-500" /> Site Seguro • Entrega Rápida
            </div>
          </div>
        </div>
      </header>

      {/* 4. IDENTIFICAÇÃO (DOR) */}
      <section className="py-20 px-6 bg-slate-900 text-white">
        <div className="max-w-4xl mx-auto">
          <SectionTitle light>Você Se Identifica Com Alguma Dessas Situações?</SectionTitle>
          
          <div className="grid md:grid-cols-2 gap-8">
            {[
              "Sente que seu corpo está 'mole' mesmo tentando se exercitar?",
              "Vê seus glúteos e pernas 'murchos' ao se olhar no espelho?",
              "Evita usar biquíni ou roupas curtas por vergonha das celulites?",
              "Já tentou de tudo, mas parece que os resultados nunca chegam?",
              "Se sente invisível e sem confiança perto de outras mulheres?",
              "Sua energia acaba antes mesmo do dia começar?"
            ].map((text, i) => (
              <motion.div 
                key={i}
                initial={{ opacity: 0, x: -20 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="flex items-start gap-4 p-6 rounded-2xl bg-slate-800/50 border border-slate-700 hover:border-pink-500/50 transition-colors"
              >
                <div className="bg-pink-500/20 p-2 rounded-lg">
                  <HelpCircle size={24} className="text-pink-400" />
                </div>
                <p className="text-lg font-medium text-slate-100">{text}</p>
              </motion.div>
            ))}
          </div>

          <div className="mt-16 text-center">
            <p className="text-xl italic text-slate-400 font-light max-w-2xl mx-auto">
              "Se você respondeu <span className="text-pink-400 font-bold underline">SIM</span> para qualquer uma dessas perguntas, saiba que a culpa não é sua. O seu corpo só precisa do estímulo certo para destravar o potencial que já existe em você."
            </p>
          </div>
        </div>
      </section>

      {/* 5. DESEJO / TRANSFORMAÇÃO */}
      <section className="py-24 px-6 bg-pink-100 overflow-hidden relative">
        <div className="absolute top-1/2 left-0 -translate-y-1/2 w-96 h-96 bg-pink-200/50 rounded-full blur-3xl -z-10" />
        
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16 max-w-4xl mx-auto">
            <p className="text-3xl md:text-5xl leading-tight text-slate-900 font-black">
              Imagine acordar, olhar-se no espelho e <span className="text-pink-600 italic">sentir orgulho</span> do que você vê. 
            </p>
          </div>
          
          <div className="grid lg:grid-cols-2 gap-16 items-center">
            <div className="space-y-8">
              <div className="space-y-6">
                <p className="text-xl md:text-2xl leading-relaxed text-slate-700 italic font-medium">
                  Aquelas curvas que você achava perdidas voltando a aparecer. Glúteos redondos, pernas firmes e aquela sensação indescritível de que cada roupa que você escolhe cai <span className="font-bold text-slate-900 underline decoration-pink-500 underline-offset-8">perfeitamente</span> bem.
                </p>
              </div>

              <div className="space-y-4">
                {[
                  { text: "Confiança total para usar qualquer biquíni", color: "bg-pink-600" },
                  { text: "Elogios que você não recebia há muito tempo", color: "bg-purple-600" },
                  { text: "Mais saúde, energia e vitalidade real", color: "bg-indigo-600" }
                ].map((item, idx) => (
                  <div key={idx} className="flex items-center gap-4 bg-white p-6 rounded-2xl shadow-md border border-white/50">
                    <div className={`${item.color} p-2 rounded-full text-white shadow-lg`}><CheckCircle2 size={24} /></div>
                    <span className="font-black text-slate-800 text-xl leading-tight">{item.text}</span>
                  </div>
                ))}
              </div>
            </div>
            
            <div className="relative">
              {/* Image Carousel */}
              <div className="relative z-10 aspect-[4/5] bg-white rounded-3xl overflow-hidden shadow-2xl">
                <AnimatePresence mode="wait">
                  <motion.img
                    key={currImage}
                    src={transformationImages[currImage]}
                    initial={{ opacity: 0, scale: 1.1 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.8 }}
                    className="absolute inset-0 w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </AnimatePresence>
                
                {/* Dots Indicator */}
                <div className="absolute bottom-6 left-0 right-0 flex justify-center gap-2 z-20">
                  {transformationImages.map((_, idx) => (
                    <div 
                      key={idx}
                      className={`h-2 w-2 rounded-full transition-all duration-300 ${idx === currImage ? 'bg-pink-500 w-6' : 'bg-white/50'}`}
                    />
                  ))}
                </div>
              </div>
              <p className="mt-8 text-center text-pink-600 font-black italic text-xl uppercase tracking-widest">
                Veja alguns resultados reais
              </p>
              {/* Floating Decorative Elements */}
              <div className="absolute -top-6 -left-6 w-24 h-24 bg-pink-400/20 rounded-full blur-2xl" />
              <div className="absolute -bottom-6 -right-6 w-32 h-32 bg-purple-400/20 rounded-full blur-2xl" />
            </div>
          </div>
        </div>
      </section>

      {/* 6. MECANISMO */}
      <section className="py-24 px-6 bg-pink-50 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-pink-200/30 rounded-full blur-3xl -z-10" />
        
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16 max-w-4xl mx-auto space-y-6">
            <Badge>A CIÊNCIA POR TRÁS DO RESULTADO</Badge>
            <h2 className="text-2xl md:text-3xl font-black text-slate-900 leading-tight">
              O "Clique Metabólico" que <span className="text-pink-600 italic">Destrava</span> sua Queima
            </h2>
            <p className="text-xl text-slate-600 leading-relaxed font-medium">
              Diferente de tudo o que você já provou, o Femme Power utiliza uma combinação precisa de <span className="text-slate-900 font-bold">bioativos premium</span> que enviam um sinal direto para as células de gordura mais resistentes.
            </p>
          </div>

          <div className="grid lg:grid-cols-2 gap-16 items-center">
            <div className="relative">
              <div className="bg-white p-4 md:p-8 rounded-[2rem] shadow-2xl border border-pink-100">
                <img 
                  src="https://i.ibb.co/xtsbVXV8/image.png" 
                  alt="Tabela Nutricional Femme Power" 
                  className="w-full h-auto rounded-xl"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div className="absolute -bottom-6 -right-6 bg-pink-600 text-white p-4 rounded-2xl shadow-xl font-black italic rotate-3">
                100% NATURAL
              </div>
            </div>

            <div className="space-y-8">
              <div className="bg-white/50 backdrop-blur-sm p-8 rounded-3xl border border-white space-y-4">
                <p className="text-slate-800 font-bold text-lg">
                  Nossa fórmula é transparente e focada em resultados reais. Cada miligrama foi pensado para otimizar o seu metabolismo feminino de forma segura e eficaz.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. BENEFÍCIOS BULLETS */}
      <section className="py-24 px-6 bg-slate-50">
        <div className="max-w-5xl mx-auto">
          <SectionTitle>O Que Acontece No Seu Corpo Nas Primeiras Semanas?</SectionTitle>
          
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {[
              { title: "Definição Acelerada", desc: "Auxilia na aparência de músculos mais tonificados e aparentes.", icon: <TrendingUp /> },
              { title: "Mais Fogo e Energia", desc: "Sinta um desejo natural de se movimentar e vencer o dia.", icon: <Zap /> },
              { title: "Foco na Autoestima", desc: "Sua relação com o espelho muda completamente logo cedo.", icon: <Heart /> },
              { title: "Suporte aos Glúteos", desc: "Nutrientes focados em ajudar na firmeza dessa região crítica.", icon: <Star /> },
              { title: "Recuperação Rápida", desc: "Menos dores após os treinos (ou caminhadas).", icon: <Package /> },
              { title: "Curvas em Evidência", desc: "Ajuda a reduzir a retenção de líquidos que esconde suas curvas.", icon: <Users /> },
            ].map((item, i) => (
              <div key={i} className="p-8 bg-white rounded-3xl shadow-sm border border-slate-100 hover:shadow-md transition-shadow">
                <div className="w-14 h-14 bg-pink-50 rounded-2xl flex items-center justify-center text-pink-600 mb-6 font-bold">
                  {item.icon}
                </div>
                <h3 className="text-xl font-black mb-3 text-slate-900">{item.title}</h3>
                <p className="text-slate-600 leading-relaxed font-medium">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. PROVA SOCIAL */}
      <section id="reviews" className="py-24 px-6 bg-white overflow-hidden">
        <div className="max-w-6xl mx-auto">
          <SectionTitle>Mulheres Reais, Resultados Reais</SectionTitle>
          
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8 mb-12">
            {[
              { name: "Mariana L.", age: "24", text: "Gente, eu não acreditava. Em 25 dias minhas pernas mudaram de textura! Eu sentia elas moles, e agora tá tudo durinho. Amei!", stars: 5, img: "https://http2.mlstatic.com/D_NQ_NP_2X_675058-MLA72781447082_112023-F.webp" },
              { name: "Carla S.", age: "38", text: "Depois de dois filhos, meu corpo parou. O Femme Power me deu o gás que faltava. Perdi medidas e o bumbum levantou de verdade.", stars: 5, img: "https://http2.mlstatic.com/D_NQ_NP_2X_875495-MLA109230331510_042026-F.webp" },
              { name: "Beatriz M.", age: "31", text: "Melhor investimento da vida. Sinto que as roupas estão servindo melhor e agora todo mundo pergunta o que eu tô fazendo de diferente kkk", stars: 4, img: "https://http2.mlstatic.com/D_NQ_NP_2X_786721-MLA94037205289_102025-F.webp" },
              { name: "Fernanda O.", age: "42", text: "Confesso que comprei com medo, mas agora não fico sem. A energia que sinto é maravilhosa e o espelho não mente. Recomendo dms!", stars: 5, img: "https://http2.mlstatic.com/D_NQ_NP_2X_950217-MLA110328011229_042026-F.webp" },
              { name: "Juliana K.", age: "29", text: "Minha autoestima era no chão. Agora posto foto de biquíni sem filtro. Femme Power me salvou!", stars: 5, img: "https://http2.mlstatic.com/D_NQ_NP_2X_850290-MLA109133300234_042026-F.webp" },
              { name: "Sandra P.", age: "35", text: "Resultado de academia em casa? Quase isso! O suporte que ele dá pra definição é fora do comum. Vale cada centavo.", stars: 5, img: "https://http2.mlstatic.com/D_NQ_NP_2X_832712-MLA109947952404_042026-F.webp" }
            ].map((t, i) => (
              <div key={i} className="p-8 bg-white rounded-3xl border border-slate-100 shadow-sm flex flex-col h-full hover:shadow-md transition-shadow group">
                <div className="mb-4">
                  <h4 className="font-black text-slate-900 text-lg leading-tight">{t.name}</h4>
                  <div className="flex gap-1 mt-1 text-yellow-500">
                    {Array(t.stars).fill(0).map((_, j) => <Star key={j} size={14} fill="currentColor" />)}
                  </div>
                </div>
                
                <p className="text-slate-700 italic mb-6 flex-grow font-medium leading-relaxed">"{t.text}"</p>
                
                {/* Foto de prova social real anexada */}
                <div className="mb-6">
                  <div className="w-20 h-24 rounded-xl overflow-hidden border-4 border-white shadow-lg -rotate-2 group-hover:rotate-0 transition-transform">
                    <img 
                      src={t.img} 
                      alt="Foto do resultado" 
                      className="w-full h-full object-cover" 
                      referrerPolicy="no-referrer" 
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3 pt-4 border-t border-slate-50">
                  <div className="w-8 h-8 bg-pink-100 rounded-full flex items-center justify-center font-black text-pink-600 text-xs">
                     <CheckCircle2 size={12} />
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-400 uppercase font-black tracking-widest">{t.age} anos • Compra Verificada</p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="text-center">
            <button 
              onClick={() => setShowAllReviews(true)}
              className="px-10 py-5 bg-white border-2 border-pink-200 text-pink-600 font-black rounded-3xl hover:bg-pink-50 transition-all hover:scale-105 shadow-sm active:scale-95 flex items-center gap-3 mx-auto uppercase tracking-widest text-sm"
            >
              Ver Mais Avaliações
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </section>

      {/* MODAL DE MAIS AVALIAÇÕES */}
      <AnimatePresence>
        {showAllReviews && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowAllReviews(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 50 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 50 }}
              className="relative bg-white w-full max-w-2xl h-[80vh] md:h-[85vh] rounded-t-[2.5rem] md:rounded-[3rem] shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-white sticky top-0 z-10">
                <p className="text-slate-900 font-black text-sm uppercase tracking-widest">+1.400 Avaliações Verificadas</p>
                <button 
                  onClick={() => setShowAllReviews(false)}
                  className="p-2 bg-slate-100 hover:bg-slate-200 rounded-full text-slate-600 transition-colors active:scale-90"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="flex-grow overflow-y-auto p-4 md:p-6 space-y-4 bg-slate-50/30">
                {Array.from({ length: 44 }).map((_, idx) => {
                  const names = ["Amanda", "Juliana", "Patricia", "Luciana", "Renata", "Fernanda", "Cristiane", "Tatiane", "Roberta", "Sabrina", "Thais", "Vanessa", "Leticia", "Gisele"];
                  const age = Math.floor(Math.random() * 25) + 22;
                  const name = names[idx % names.length] + " " + String.fromCharCode(65 + (idx % 26)) + ".";
                  const stars = Math.random() > 0.1 ? 5 : 4;
                  const texts = [
                    "Amei o produto, realmente entrega o que promete! Minha pele tá mil vezes melhor.",
                    "Minha energia mudou totalmente depois que comecei a usar. Não sinto mais aquele cansaço.",
                    "Já perdi 3kg em duas semanas e sinto meu corpo muito mais firme, principalmente pernas.",
                    "O melhor de tudo é que é natural, não sinto nenhum efeito colateral como outros que tomei.",
                    "Sempre tive dificuldade em definir as pernas, agora estou vendo resultado real kkk.",
                    "O suporte da equipe é maravilhoso e a entrega foi super rápida, chegou em 3 dias.",
                    "Vale cada centavo investido. Minha autoestima é outra, agora uso short curto sem vergonha.",
                    "Toda mulher deveria experimentar o Femme Power pelo menos uma vez. Muda o jogo.",
                    "Estou na segunda embalagem e não pretendo parar tão cedo. Super indico!",
                    "Finalmente algo que realmente funciona para o metabolismo feminino lento."
                  ];
                  const text = texts[idx % texts.length];

                  return (
                    <div key={idx} className="p-5 bg-white rounded-2xl border border-slate-100 shadow-sm flex flex-col gap-3">
                      <div className="flex-grow space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 bg-purple-100 rounded-full flex items-center justify-center font-black text-purple-600 text-[8px]">
                              {name.charAt(0)}
                            </div>
                            <h4 className="font-bold text-slate-900 text-sm">{name}</h4>
                          </div>
                          <span className="text-[8px] bg-green-50 text-green-600 font-black px-2 py-0.5 rounded-full uppercase tracking-widest border border-green-100">Verificado</span>
                        </div>
                        <div className="flex gap-0.5 text-yellow-500">
                          {Array(stars).fill(0).map((_, j) => <Star key={j} size={12} fill="currentColor" />)}
                        </div>
                        <p className="text-slate-600 text-sm italic leading-relaxed">"{text}"</p>
                        <div className="pt-1 flex items-center gap-3">
                           <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wider">{age} anos</p>
                           <span className="w-0.5 h-0.5 bg-slate-200 rounded-full" />
                           <p className="text-[9px] text-slate-400">Há poucos dias</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="p-6 border-t border-slate-100 bg-white sticky bottom-0">
                <button 
                  onClick={() => {
                    setShowAllReviews(false);
                    document.getElementById('oferta')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="w-full py-4 bg-gradient-to-r from-pink-600 to-purple-600 text-white font-black rounded-xl hover:brightness-110 transition-all shadow-lg uppercase tracking-widest text-sm active:scale-95"
                >
                  Garantir Meu Femme Power Agora
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 9. QUEBRA DE OBJEÇÕES */}
      <section className="py-24 px-6 bg-slate-900 text-white">
        <div className="max-w-3xl mx-auto">
          <SectionTitle light>Ainda Com Dúvida?</SectionTitle>
          <div className="space-y-6">
            <details className="group border border-slate-700 rounded-2xl overflow-hidden cursor-pointer bg-slate-800/30 transition-all hover:bg-slate-800/60">
              <summary className="p-6 font-bold text-lg flex items-center justify-between list-none">
                Funciona mesmo se eu não fizer academia todo dia?
                <ChevronRight className="group-open:rotate-90 transition-transform" />
              </summary>
              <div className="px-6 pb-6 text-slate-400 leading-relaxed font-light">
                Com certeza. O Femme Power ajuda otimizando o que você já faz. Seja subir escadas, cuidar da casa ou caminhadas leves. Ele age no metabolismo celular para suporte aos tecidos.
              </div>
            </details>
            <details className="group border border-slate-700 rounded-2xl overflow-hidden cursor-pointer bg-slate-800/30 transition-all hover:bg-slate-800/60">
              <summary className="p-6 font-bold text-lg flex items-center justify-between list-none">
                O Femme Power é seguro?
                <ChevronRight className="group-open:rotate-90 transition-transform" />
              </summary>
              <div className="px-6 pb-6 text-slate-400 leading-relaxed font-light">
                Sim! Por ser uma fórmula 100% natural e testada, o Femme Power não apresenta efeitos colaterais negativos. Ele foi desenhado para agir em harmonia com o metabolismo feminino, garantindo segurança total no seu processo de transformação.
              </div>
            </details>
            <details className="group border border-slate-700 rounded-2xl overflow-hidden cursor-pointer bg-slate-800/30 transition-all hover:bg-slate-800/60">
              <summary className="p-6 font-bold text-lg flex items-center justify-between list-none">
                Em quanto tempo vejo resultados?
                <ChevronRight className="group-open:rotate-90 transition-transform" />
              </summary>
              <div className="px-6 pb-6 text-slate-400 leading-relaxed font-light">
                Isso varia de corpo para corpo, mas a maioria das nossas clientes relata melhora na disposição na primeira semana e resultados visíveis de definição a partir do primeiro mês de uso contínuo.
              </div>
            </details>
          </div>
        </div>
      </section>

      {/* 10. OFERTA IRRESISTÍVEL */}
      <section id="oferta" className="py-24 px-6 bg-gradient-to-b from-pink-50/50 to-purple-50/50">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16">
            <Badge>OFERTA EXCLUSIVA DE HOJE</Badge>
            <SectionTitle>Escolha o Kit Ideal Para Sua Transformação</SectionTitle>
            <p className="text-slate-600 font-medium italic text-sm md:text-base">Escolha o plano ideal para a sua jornada e garanta sua transformação com <span className="text-pink-600 font-black underline">Preço Especial de Lançamento</span>.</p>
          </div>

          <div className="grid md:grid-cols-3 gap-8 items-stretch">
            
            {/* Kit 1 */}
            <div className="bg-white rounded-[40px] p-8 md:p-10 border border-slate-200 shadow-xl opacity-90 hover:opacity-100 transition-all flex flex-col items-center text-center group translate-y-4">
              <h3 className="text-2xl font-black mb-6 uppercase tracking-tight text-slate-900 leading-none">1 UNIDADE</h3>
              
              <div className="mb-6 p-4 bg-slate-50 rounded-3xl group-hover:scale-105 transition-transform">
                <img 
                  src="https://i.ibb.co/MxbyrgLm/image.png"
                  alt="1 Unidade Femme Power"
                  className="w-44 md:w-52 h-auto object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>

              <div className="space-y-2 mb-6">
                <p className="text-slate-400 line-through text-sm">De R$ 59,80</p>
                <div className="flex flex-col items-center">
                  <span className="text-slate-900 font-black text-4xl">R$ 29,90</span>
                  <p className="text-[10px] text-slate-400 font-bold uppercase mt-1">Tratamento para 15 dias</p>
                </div>
              </div>

              <div className="w-full space-y-3 mb-8 text-left border-t border-slate-100 pt-6">
                <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600">
                  <Check size={14} className="text-green-500" /> + Energia e Disposição
                </div>
                <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600">
                  <Check size={14} className="text-green-500" /> Redução de Inchaço
                </div>
              </div>
              
              <Button 
                onClick={() => {
                  setOrder(prev => ({ ...prev, kitSize: 1, quantity: 1, total: 29.90 }));
                  setView('checkout');
                }}
                className="bg-slate-900 text-white mt-auto py-4 px-2 text-sm whitespace-nowrap"
              >
                Comprar Agora
              </Button>
            </div>

            {/* Kit 3 - BEST SELLER */}
            <div className="bg-white rounded-[40px] p-8 md:p-10 border-4 border-pink-500 shadow-2xl relative z-10 flex flex-col items-center text-center overflow-hidden">
              <div className="absolute top-0 left-0 w-full bg-pink-600 text-white font-black py-2.5 uppercase tracking-widest text-[10px] shadow-sm">
                O MAIS VENDIDO
              </div>
              <div className="absolute top-10 right-4 bg-green-500 text-white font-black text-[9px] px-3 py-1 rounded-full uppercase shadow-lg">
                50% OFF
              </div>
              
              <h3 className="text-3xl font-black mb-6 mt-6 uppercase tracking-tight text-slate-900 leading-none">3 UNIDADES</h3>
              
              <div className="mb-6 p-4">
                <img 
                  src="https://i.ibb.co/Y4v20N3k/image.png"
                  alt="3 Unidades Femme Power"
                  className="w-44 md:w-48 h-auto object-contain hover:scale-110 transition-transform cursor-pointer"
                  referrerPolicy="no-referrer"
                />
              </div>

              <div className="space-y-1 mb-6">
                <p className="text-slate-400 line-through text-sm">De R$ 135,80</p>
                <div className="flex flex-col items-center">
                  <span className="text-slate-900 font-black text-5xl italic tracking-tighter">R$ 67,90</span>
                  <p className="text-[10px] text-pink-600 font-black uppercase mt-1">Tratamento para 45 dias</p>
                </div>
              </div>

              <div className="w-full bg-pink-50 rounded-2xl p-4 mb-6 text-left border border-pink-100">
                <p className="text-[10px] font-black text-pink-600 uppercase mb-2">Benefícios do Kit:</p>
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-[11px] font-bold text-slate-700">
                    <CheckCircle2 size={14} className="text-pink-500" /> Definição de Pernas e Glúteos
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-bold text-slate-700">
                    <CheckCircle2 size={14} className="text-pink-500" /> Controle de Celulite
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-bold text-slate-700">
                    <CheckCircle2 size={14} className="text-pink-500" /> <span className="text-pink-600">Frete Grátis Liberado</span>
                  </div>
                </div>
              </div>
              
              <Button 
                onClick={() => {
                  setOrder(prev => ({ ...prev, kitSize: 3, quantity: 1, total: 67.90 }));
                  setView('checkout');
                }}
                className="bg-gradient-to-r from-pink-600 to-purple-600 text-white animate-pulse mt-auto py-5 px-4 text-base md:text-lg whitespace-nowrap shadow-[0_10px_30px_rgba(219,39,119,0.3)]"
              >
                 Comprar Agora
              </Button>
            </div>

            {/* Kit 5 */}
            <div className="bg-white rounded-[40px] p-8 md:p-10 border border-slate-200 shadow-xl flex flex-col items-center text-center opacity-95 hover:opacity-100 transition-all group translate-y-4">
              <div className="absolute top-6 left-6 flex flex-col gap-1">
                <div className="bg-red-500 text-white font-black text-[8px] px-2 py-1 rounded shadow-sm uppercase animate-pulse">Estoque Baixo</div>
              </div>
              
              <h3 className="text-2xl font-black mb-6 uppercase tracking-tight text-slate-900 leading-none">5 UNIDADES</h3>
              
              <div className="mb-6 p-4 group-hover:scale-105 transition-transform">
                <img 
                  src="https://i.ibb.co/yB7fqFFT/image.png"
                  alt="5 Unidades Femme Power"
                  className="w-48 md:w-56 h-auto object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>

              <div className="space-y-1 mb-6">
                <p className="text-slate-400 line-through text-sm">De R$ 199,80</p>
                <div className="flex flex-col items-center">
                  <span className="text-slate-900 font-black text-4xl">R$ 99,90</span>
                  <p className="text-[10px] text-purple-600 font-black uppercase mt-1 italic">Tratamento para 75 dias</p>
                </div>
              </div>

              <div className="w-full space-y-3 mb-8 text-left border-t border-slate-100 pt-6">
                <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600">
                  <Check size={14} className="text-purple-500" /> Máxima Modelagem Corporal
                </div>
                <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600">
                  <Check size={14} className="text-purple-500" /> Melhora 100% da Autoestima
                </div>
                <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600 italic">
                  <Zap size={14} className="text-yellow-500 fill-yellow-500" /> Maior Economia
                </div>
              </div>
              
              <Button 
                onClick={() => {
                  setOrder(prev => ({ ...prev, kitSize: 5, quantity: 1, total: 99.90 }));
                  setView('checkout');
                }}
                className="bg-purple-600 text-white mt-auto py-4 px-2 text-sm whitespace-nowrap shadow-lg shadow-purple-100"
              >
                Comprar Agora
              </Button>
            </div>

          </div>
        </div>
      </section>

      {/* 11. BÔNUS */}
      <section className="py-24 px-6 bg-slate-900 text-white">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-2xl md:text-4xl font-black mb-4">Comprando Hoje, <span className="text-pink-500">Você Ganha Mais:</span></h2>
            <p className="text-slate-400">Ao adquirir qualquer kit com 3 ou 5 unidades, você recebe acesso imediato a:</p>
          </div>
          
          <div className="grid md:grid-cols-2 gap-8">
            <div className="bg-slate-800 p-8 rounded-3xl border-l-8 border-pink-500">
               <div className="text-pink-500 font-black text-4xl mb-4">#1</div>
               <h3 className="text-xl font-bold mb-2">Guia do Glúteo de Aço</h3>
               <p className="text-slate-400 text-sm leading-relaxed">Exercícios estratégicos de 10 minutos para fazer em casa e potencializar o efeito do Femme Power.</p>
               <p className="mt-4 text-pink-500 font-bold text-xs uppercase">VALOR: R$ 97,00 (HOJE GRÁTIS)</p>
            </div>
            <div className="bg-slate-800 p-8 rounded-3xl border-l-8 border-purple-500">
               <div className="text-purple-500 font-black text-4xl mb-4">#2</div>
               <h3 className="text-xl font-bold mb-2">Detox 7 Dias (E-book)</h3>
               <p className="text-slate-400 text-sm leading-relaxed">Limpeza completa do organismo para que os ativos do Femme Power entrem na sua corrente sanguínea como uma bala.</p>
               <p className="mt-4 text-purple-500 font-bold text-xs uppercase">VALOR: R$ 67,00 (HOJE GRÁTIS)</p>
            </div>
          </div>
        </div>
      </section>

      {/* 12. GARANTIA */}
      <section className="py-24 px-6 bg-white">
        <div className="max-w-4xl mx-auto border-2 border-dashed border-slate-200 rounded-[50px] p-12 text-center bg-slate-50/50">
          <div className="flex justify-center mb-8">
            <ShieldCheck size={100} className="text-indigo-600" />
          </div>
          <h2 className="text-3xl font-black text-slate-900 mb-6">RISCO ZERO: Garantia de Blindada de 30 Dias</h2>
          <p className="text-lg text-slate-600 leading-relaxed mb-8">
            Nós acreditamos tanto no **Femme Power** que damos uma promessa: Use o produto por 30 dias. Se você não sentir melhora na energia, não ver resultados no espelho ou simplesmente não gostar da cor do frasco, basta nos enviar um e-mail. <span className="font-bold text-slate-900">Nós devolvemos 100% do seu dinheiro.</span> Sem perguntas, sem burocracia e sem enrolação.
          </p>
          <div className="inline-block px-6 py-2 bg-indigo-100 text-indigo-700 font-bold rounded-full text-sm">
            VOCÊ ESTÁ PROTEGIDA OU SEU DINHEIRO DE VOLTA
          </div>
        </div>
      </section>

      {/* 13. CTA FINAL AGRESSIVO */}
      <section className="py-24 px-6 bg-gradient-to-r from-pink-600 to-purple-700 text-white text-center">
        <div className="max-w-3xl mx-auto space-y-8">
          <h2 className="text-3xl md:text-5xl font-black leading-tight">O SEU NOVO CORPO ESTÁ A UM CLIQUE DE DISTÂNCIA</h2>
          <p className="text-xl opacity-90 font-medium">
            Não deixe para amanhã a confiança que você pode sentir hoje. O estoque é limitado e o desconto de lançamento pode acabar a qualquer momento.
          </p>
          <Button 
            onClick={scrollToPricing}
            className="bg-white text-pink-600 hover:bg-neutral-100 text-2xl py-6"
          >
            EU QUERO MEU FEMME POWER AGORA!
          </Button>
          <div className="flex flex-wrap justify-center gap-6 opacity-70 text-sm font-bold uppercase tracking-widest">
            <span className="flex items-center gap-1"><CheckCircle2 size={16} /> ÚLTIMAS UNIDADES</span>
            <span className="flex items-center gap-1"><CheckCircle2 size={16} /> ENVIO IMEDIATO</span>
            <span className="flex items-center gap-1"><CheckCircle2 size={16} /> COMPRA 100% SEGURA</span>
          </div>
        </div>
      </section>

      {/* FOOTER & FAQ LIGHT */}
      <footer className="py-20 px-6 bg-slate-950 text-slate-400">
        <div className="max-w-6xl mx-auto">
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-12 mb-16">
            <div className="col-span-full lg:col-span-1">
               <h3 className="text-white font-black text-2xl mb-4 italic">FEMME POWER</h3>
               <p className="text-sm">Terra Vida Natural LTDA.<br/>Transformando vidas através da natureza e ciência.</p>
            </div>
            <div>
              <h4 className="text-white font-bold mb-4 uppercase text-xs tracking-widest">Políticas</h4>
              <ul className="space-y-2 text-sm">
                <li className="hover:text-pink-400 transition-colors pointer-event-none">Privacidade</li>
                <li className="hover:text-pink-400 transition-colors pointer-event-none">Termos de Uso</li>
                <li className="hover:text-pink-400 transition-colors pointer-event-none">Envio e Entrega</li>
              </ul>
            </div>
            <div>
              <h4 className="text-white font-bold mb-4 uppercase text-xs tracking-widest">Atendimento</h4>
              <ul className="space-y-2 text-sm">
                <li>sac@terravidanatural.com.br</li>
                <li>WhatsApp: (11) 99999-9999</li>
                <li>Seg-Sex: 09h às 18h</li>
              </ul>
            </div>
            <div>
              <h4 className="text-white font-bold mb-4 uppercase text-xs tracking-widest">Pagamento Seguro</h4>
              <div className="flex gap-2 flex-wrap opacity-50 grayscale hover:grayscale-0 transition-all">
                <div className="w-10 h-6 bg-white rounded flex items-center justify-center font-bold text-[8px] text-slate-900">VISA</div>
                <div className="w-10 h-6 bg-white rounded flex items-center justify-center font-bold text-[8px] text-slate-900">MC</div>
                <div className="w-10 h-6 bg-white rounded flex items-center justify-center font-bold text-[8px] text-slate-900">PIX</div>
                <div className="w-10 h-6 bg-white rounded flex items-center justify-center font-bold text-[8px] text-slate-900">BOLETO</div>
              </div>
            </div>
          </div>
          
          <div className="border-t border-slate-900 pt-12 text-center text-xs space-y-4 max-w-4xl mx-auto">
            <p>AVISO LEGAL: Os resultados podem variar de pessoa para pessoa. Este produto não substitui o aconselhamento médico de um profissional. Sempre consulte seu nutricionista ou médico antes de iniciar qualquer dieta ou suplementação.</p>
            <p>© 2026 Femme Power – Terra Vida Natural. Todos os direitos reservados.</p>
          </div>
        </div>
      </footer>

    </div>
  );
}
