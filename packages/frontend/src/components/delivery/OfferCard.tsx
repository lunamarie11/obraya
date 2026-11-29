'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Loader2, MapPin, Store, Wallet, Weight } from 'lucide-react';
import type { Order } from '@obraya/shared';
import { api, formatARS } from '@/lib/api';
import { playNewOrderSound } from '@/lib/delivery-push';

// ADR-033: oferta exclusiva de un pedido con cuenta regresiva. Mientras está
// conectado, la app consulta cada 5 segundos si hay una oferta para él.

interface ActiveOffer {
  id: string;
  expiresAt: string;
  secondsLeft: number;
  distanceMeters: number | null;
  order: Order;
}

const LOCATION_EVERY_MS = 30_000;

// Mientras está conectado y con la app abierta, informa su ubicación (para
// ofrecerle los pedidos más cercanos al local). Sin GPS no pasa nada.
export function useLocationReporter(enabled: boolean) {
  const lastSent = useRef(0);
  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        if (now - lastSent.current < LOCATION_EVERY_MS) return;
        lastSent.current = now;
        api
          .put('/delivery-orders/location', {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            recordedAt: new Date(pos.timestamp).toISOString(),
          })
          .catch(() => undefined);
      },
      () => undefined,
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [enabled]);
}

export function OfferCard({ enabled }: { enabled: boolean }) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['delivery-offer'],
    queryFn: () =>
      api.get('/delivery-orders/offers/active').then((r) => (r.data?.id ? (r.data as ActiveOffer) : null)),
    enabled,
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
  });
  const offer = query.data ?? null;

  // Sonido una vez por oferta nueva; el tiempo total es el que quedaba al recibirla.
  const announced = useRef<string | null>(null);
  const totalSeconds = useRef(60);
  useEffect(() => {
    if (offer && announced.current !== offer.id) {
      announced.current = offer.id;
      totalSeconds.current = Math.max(1, offer.secondsLeft);
      playNewOrderSound();
    }
  }, [offer]);

  const [secondsLeft, setSecondsLeft] = useState(0);
  useEffect(() => {
    if (!offer) return;
    const tick = () => setSecondsLeft(Math.max(0, Math.round((new Date(offer.expiresAt).getTime() - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, [offer]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['delivery-offer'] });
    qc.invalidateQueries({ queryKey: ['delivery-orders-available'] });
    qc.invalidateQueries({ queryKey: ['delivery-orders-mine'] });
  };
  const respond = useMutation({
    mutationFn: (action: 'accept' | 'reject') => api.post(`/delivery-orders/offers/${offer!.id}/${action}`),
    onSuccess: refresh,
    onError: refresh,
  });

  if (!offer || secondsLeft <= 0) return null;
  const o = offer.order;
  const pct = Math.min(100, Math.max(0, (secondsLeft / totalSeconds.current) * 100));

  return (
    <div role="alertdialog" aria-label="Oferta de pedido" className="rounded-3xl bg-white shadow-lg ring-2 ring-orange-400 p-5 mb-5 space-y-4">
      <div className="flex items-center justify-between">
        <p className="font-extrabold text-slate-900">Te ofrecemos un pedido</p>
        <span className="text-sm font-bold text-orange-600 tabular-nums">{secondsLeft} s</span>
      </div>
      <div className="h-1.5 rounded-full bg-orange-100 overflow-hidden">
        <div className="h-full bg-orange-500 transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>

      <div className="flex flex-wrap gap-2">
        {o.deliveryPay && (
          <span className="inline-flex items-center gap-1.5 text-base font-extrabold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl">
            <Wallet size={16} /> Ganás {formatARS(o.deliveryPay.earning)}
          </span>
        )}
        {o.deliveryPay && o.deliveryPay.cashToCollect > 0 && (
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-700 bg-amber-50 px-3 py-1.5 rounded-xl">
            <Banknote size={15} /> Cobrás {formatARS(o.deliveryPay.cashToCollect)} en efectivo
          </span>
        )}
      </div>

      <div className="space-y-1.5 text-sm text-slate-600">
        {offer.distanceMeters != null && (
          <p className="flex items-center gap-2">
            <Store size={15} className="text-slate-400" /> El local está a{' '}
            {offer.distanceMeters < 1000 ? `${offer.distanceMeters} m` : `${(offer.distanceMeters / 1000).toFixed(1)} km`}
          </p>
        )}
        {o.deliveryAddress && (
          <p className="flex items-center gap-2">
            <MapPin size={15} className="text-slate-400" /> Entrega en {o.deliveryAddress.street}, {o.deliveryAddress.city}
          </p>
        )}
        <p className="flex items-center gap-2">
          <Weight size={15} className="text-slate-400" />
          {(o as any).weightIncomplete ? 'Pedido grande' : `${Number((o as any).totalWeightKg ?? 0)} kg`} ·{' '}
          {o.items?.reduce((s, it) => s + it.quantity, 0) ?? 0} ítems
        </p>
      </div>

      {respond.isError && (
        <p className="text-xs text-red-600">{(respond.error as any)?.response?.data?.message ?? 'La oferta ya no está disponible.'}</p>
      )}
      <div className="flex gap-2">
        <button
          onClick={() => respond.mutate('reject')}
          disabled={respond.isPending}
          className="flex-1 py-3 rounded-2xl font-bold text-sm bg-slate-100 text-slate-600 disabled:opacity-60"
        >
          Rechazar
        </button>
        <button
          onClick={() => respond.mutate('accept')}
          disabled={respond.isPending}
          className="flex-[2] py-3 rounded-2xl font-bold text-sm bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {respond.isPending && <Loader2 size={15} className="animate-spin" />}
          Aceptar pedido
        </button>
      </div>
    </div>
  );
}
