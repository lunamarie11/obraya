'use client';

import React, { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, Loader2, MapPinned, Navigation, Phone, RotateCcw, Truck, X, XCircle } from 'lucide-react';
import { DELIVERY_FAILURE_LABELS, type DeliveryFailureReason, type Order } from '@obraya/shared';
import { api } from '@/lib/api';

// ADR-032: etapas del viaje del repartidor independiente y cierre de la
// entrega con el código del comprador (o foto + quién lo recibió).

function apiError(err: any, fallback: string): string {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join('. ');
  return typeof msg === 'string' ? msg : fallback;
}

// Ubicación al entregar: dato para reclamos, no bloquea si no hay GPS.
function currentPosition(): Promise<{ lat?: number; lng?: number }> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve({});
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve({}),
      { enableHighAccuracy: true, timeout: 3000, maximumAge: 60_000 },
    );
  });
}

export const STAGE_LABELS: Record<string, string> = {
  assigned: 'Para retirar',
  picked_up: 'En camino',
  arriving: 'Llegando',
  failed: 'No entregado',
  returned: 'Devuelto al local',
};

export function TripActions({ order }: { order: Order }) {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<'deliver' | 'fail' | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['delivery-orders-mine'] });
    qc.invalidateQueries({ queryKey: ['delivery-orders-available'] });
  };

  const step = useMutation({
    mutationFn: (action: 'picked-up' | 'arriving' | 'returned' | 'unassign') =>
      api.put(`/delivery-orders/${order.id}/${action}`),
    onSuccess: refresh,
  });

  if (order.status === 'Entregado') {
    return (
      <p className="text-xs text-emerald-700 flex items-center gap-1.5">
        <CheckCircle2 size={14} />
        Entregado {order.deliveryProof?.method === 'photo' ? 'con foto' : 'con código'}
      </p>
    );
  }

  const stage = order.deliveryStage ?? 'assigned';
  const busy = step.isPending;
  const phone = order.buyerPhone;

  return (
    <div className="space-y-2">
      {step.isError && <p className="text-xs text-red-600">{apiError(step.error, 'No se pudo actualizar el pedido.')}</p>}

      {stage === 'assigned' && (
        <>
          <PrimaryButton onClick={() => step.mutate('picked-up')} busy={busy} icon={<Truck size={16} />}>
            Retiré el pedido
          </PrimaryButton>
          <button
            onClick={() => step.mutate('unassign')}
            disabled={busy}
            className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-slate-600"
          >
            Soltar pedido (no lo voy a llevar)
          </button>
        </>
      )}

      {(stage === 'picked_up' || stage === 'arriving') && (
        <>
          {phone && (
            <a
              href={`tel:${phone}`}
              className="w-full py-2 rounded-xl text-sm font-semibold bg-slate-100 text-slate-700 flex items-center justify-center gap-2"
            >
              <Phone size={15} /> Llamar a {order.buyerName?.split(' ')[0] ?? 'el comprador'}
            </a>
          )}
          {stage === 'picked_up' && (
            <button
              onClick={() => step.mutate('arriving')}
              disabled={busy}
              className="w-full py-2.5 rounded-xl text-sm font-bold bg-orange-50 text-orange-700 border border-orange-200 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Navigation size={15} /> Estoy llegando (avisar al comprador)
            </button>
          )}
          <PrimaryButton onClick={() => setDialog('deliver')} busy={false} icon={<CheckCircle2 size={16} />} tone="green">
            Entregar
          </PrimaryButton>
          <button
            onClick={() => setDialog('fail')}
            className="w-full py-2 text-xs font-semibold text-red-500 hover:text-red-700"
          >
            No pude entregarlo
          </button>
        </>
      )}

      {stage === 'failed' && (
        <>
          <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">
            No entregado: {order.deliveryFailure ? DELIVERY_FAILURE_LABELS[order.deliveryFailure.reason] : ''}. Devolvé la
            mercadería al local.
          </p>
          <PrimaryButton onClick={() => step.mutate('returned')} busy={busy} icon={<RotateCcw size={16} />}>
            Lo devolví al local
          </PrimaryButton>
        </>
      )}

      {stage === 'returned' && (
        <p className="text-xs text-slate-500 flex items-center gap-1.5">
          <MapPinned size={14} /> Devuelto al local. No tenés que hacer nada más con este pedido.
        </p>
      )}

      {dialog === 'deliver' && <DeliverDialog order={order} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'fail' && <FailDialog order={order} onClose={() => setDialog(null)} onDone={refresh} />}
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
  busy,
  icon,
  tone = 'orange',
}: {
  children: React.ReactNode;
  onClick: () => void;
  busy: boolean;
  icon: React.ReactNode;
  tone?: 'orange' | 'green';
}) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className={`w-full py-2.5 rounded-xl font-bold text-sm text-white flex items-center justify-center gap-2 disabled:opacity-60 transition-colors ${
        tone === 'green' ? 'bg-emerald-500 hover:bg-emerald-600' : 'bg-orange-500 hover:bg-orange-600'
      }`}
    >
      {busy ? <Loader2 size={16} className="animate-spin" /> : icon}
      {children}
    </button>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 bg-black/40 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label={title}
        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <p className="font-bold text-slate-900">{title}</p>
          <button onClick={onClose} aria-label="Cerrar" className="text-slate-400 hover:text-slate-700">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function DeliverDialog({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<'code' | 'photo'>((order.deliveryCodeAttemptsLeft ?? 5) > 0 ? 'code' : 'photo');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const deliver = useMutation({
    mutationFn: async () => {
      const pos = await currentPosition();
      if (mode === 'code') return api.put(`/delivery-orders/${order.id}/delivered`, { code, ...pos });
      const form = new FormData();
      form.append('photo', photo as File);
      form.append('note', note);
      if (pos.lat != null) form.append('lat', String(pos.lat));
      if (pos.lng != null) form.append('lng', String(pos.lng));
      return api.post(`/delivery-orders/${order.id}/delivered-with-photo`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    },
    onSuccess: () => {
      onDone();
      onClose();
    },
    onError: (err: any) => {
      // Se agotaron los intentos: pasar directo a la foto.
      if (/foto/i.test(apiError(err, ''))) setMode('photo');
      onDone();
    },
  });

  return (
    <Sheet title={`Entregar pedido #${order.orderNumber}`} onClose={onClose}>
      {mode === 'code' ? (
        <>
          <p className="text-sm text-slate-600">
            Pedile al comprador su <strong>código de entrega</strong> de 4 números. Lo tiene en ObraYa y en el mail del pedido.
          </p>
          <input
            autoFocus
            inputMode="numeric"
            maxLength={4}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="0000"
            aria-label="Código de entrega"
            className="w-full text-center text-3xl font-extrabold tracking-[0.5em] rounded-2xl border-2 border-slate-200 focus:border-emerald-500 focus:outline-none py-3"
          />
          {deliver.isError && <p className="text-sm text-red-600">{apiError(deliver.error, 'No se pudo confirmar la entrega.')}</p>}
          <PrimaryButton onClick={() => deliver.mutate()} busy={deliver.isPending} icon={<CheckCircle2 size={16} />} tone="green">
            Confirmar entrega
          </PrimaryButton>
          <button onClick={() => setMode('photo')} className="w-full text-xs font-semibold text-slate-500 hover:text-slate-700">
            El comprador no tiene el código o lo recibió otra persona
          </button>
        </>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            Sacale una foto a la mercadería entregada y contá quién la recibió. El comercio y ObraYa la van a poder revisar.
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            className="hidden"
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="w-full py-3 rounded-xl border-2 border-dashed border-slate-300 text-sm font-semibold text-slate-600 flex items-center justify-center gap-2"
          >
            <Camera size={16} /> {photo ? `Foto: ${photo.name}` : 'Sacar foto'}
          </button>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder='Quién lo recibió. Ej: "Lo recibió Juan, el encargado de la obra"'
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          {deliver.isError && <p className="text-sm text-red-600">{apiError(deliver.error, 'No se pudo confirmar la entrega.')}</p>}
          <PrimaryButton
            onClick={() => deliver.mutate()}
            busy={deliver.isPending}
            icon={<CheckCircle2 size={16} />}
            tone="green"
          >
            Confirmar entrega con foto
          </PrimaryButton>
          {(order.deliveryCodeAttemptsLeft ?? 5) > 0 && (
            <button onClick={() => setMode('code')} className="w-full text-xs font-semibold text-slate-500 hover:text-slate-700">
              Volver al código
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}

function FailDialog({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState<DeliveryFailureReason | null>(null);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const fail = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('reason', reason as string);
      if (note.trim()) form.append('note', note.trim());
      if (photo) form.append('photo', photo);
      return api.post(`/delivery-orders/${order.id}/failed`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
    },
    onSuccess: () => {
      onDone();
      onClose();
    },
  });

  return (
    <Sheet title="¿Qué pasó?" onClose={onClose}>
      <div className="space-y-2">
        {(Object.keys(DELIVERY_FAILURE_LABELS) as DeliveryFailureReason[]).map((r) => (
          <label
            key={r}
            className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm cursor-pointer ${
              reason === r ? 'border-red-400 bg-red-50' : 'border-slate-200'
            }`}
          >
            <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} />
            {DELIVERY_FAILURE_LABELS[r]}
          </label>
        ))}
      </div>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        placeholder={reason === 'other' ? 'Contá qué pasó (obligatorio)' : 'Detalle (opcional). Ej: toqué timbre 3 veces'}
        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="hidden"
        onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
      />
      <button
        onClick={() => fileRef.current?.click()}
        className="w-full py-2.5 rounded-xl border-2 border-dashed border-slate-300 text-sm font-semibold text-slate-600 flex items-center justify-center gap-2"
      >
        <Camera size={15} /> {photo ? `Foto: ${photo.name}` : 'Agregar foto (opcional)'}
      </button>
      {fail.isError && <p className="text-sm text-red-600">{apiError(fail.error, 'No se pudo registrar.')}</p>}
      <button
        onClick={() => fail.mutate()}
        disabled={!reason || fail.isPending || (reason === 'other' && note.trim().length < 5)}
        className="w-full py-2.5 rounded-xl font-bold text-sm text-white bg-red-500 hover:bg-red-600 disabled:opacity-50 flex items-center justify-center gap-2"
      >
        {fail.isPending ? <Loader2 size={16} className="animate-spin" /> : <XCircle size={16} />}
        Registrar que no se pudo entregar
      </button>
      <p className="text-[11px] text-slate-400">No se cobra el pedido. Después devolvé la mercadería al local.</p>
    </Sheet>
  );
}
