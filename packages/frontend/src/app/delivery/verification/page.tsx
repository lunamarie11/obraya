'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock, FileCheck2, Loader2, Package, ShieldCheck, Upload, XCircle } from 'lucide-react';
import type { DeliveryVerificationRequirement, DeliveryVerificationState } from '@obraya/shared';
import { api } from '@/lib/api';
import { useStoredDelivery } from '@/lib/delivery-auth';

// ADR-030: el repartidor carga sus datos y documentos y los manda a revisión.
// Hasta que ObraYa lo aprueba no puede tomar pedidos.

const HINTS: Record<string, string> = {
  dni_front: 'Foto nítida del frente, que se lean todos los datos.',
  dni_back: 'Foto del dorso del mismo DNI.',
  selfie: 'Una foto tuya sosteniendo el DNI al lado de la cara.',
  driver_license: 'Frente de la licencia vigente para tu vehículo.',
  vehicle_insurance: 'Póliza o certificado de cobertura vigente.',
};

function apiError(err: any, fallback: string): string {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join('. ');
  return typeof msg === 'string' ? msg : fallback;
}

const formatDate = (iso: string) => iso.split('-').reverse().join('/');

export default function DeliveryVerificationPage() {
  const { delivery, ready } = useStoredDelivery();
  const query = useQuery({
    queryKey: ['delivery-verification'],
    queryFn: () => api.get('/delivery-profile/verification').then((r) => r.data as DeliveryVerificationState),
    enabled: !!delivery,
  });

  if (!ready) return <Shell>{null}</Shell>;
  if (!delivery) {
    return (
      <Shell>
        <div className="text-center py-20">
          <p className="text-slate-600 mb-6">Ingresá con tu cuenta de delivery para verificar tu identidad.</p>
          <Link href="/delivery/login" className="px-6 py-3 bg-orange-500 text-white rounded-full font-bold">
            Ingresar
          </Link>
        </div>
      </Shell>
    );
  }

  const data = query.data;
  if (!data) {
    return (
      <Shell>
        <div className="space-y-3">
          <div className="h-24 rounded-2xl bg-slate-100 animate-pulse" />
          <div className="h-40 rounded-2xl bg-slate-100 animate-pulse" />
        </div>
      </Shell>
    );
  }

  const locked = data.status === 'in_review';

  return (
    <Shell>
      <StatusBanner state={data} />
      <DetailsCard state={data} locked={locked} />
      <h2 className="font-bold text-slate-900 mb-3">Documentos</h2>
      <div className="space-y-3 mb-6">
        {data.requirements.map((r) => (
          <DocumentRow key={r.type} requirement={r} locked={locked} />
        ))}
      </div>
      <SubmitBar state={data} />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-100 px-4 sm:px-6 py-4 flex items-center gap-3">
        <Link href="/delivery/orders" aria-label="Volver a pedidos" className="p-1 -ml-1 text-slate-500 hover:text-slate-800">
          <ArrowLeft size={20} />
        </Link>
        <div className="w-8 h-8 rounded-xl bg-orange-500 flex items-center justify-center">
          <Package size={16} className="text-white" />
        </div>
        <span className="font-extrabold text-slate-900">Verificar identidad</span>
      </header>
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6">{children}</main>
    </div>
  );
}

function StatusBanner({ state }: { state: DeliveryVerificationState }) {
  const map = {
    pending: {
      icon: ShieldCheck,
      cls: 'bg-white',
      title: 'Verificá tu identidad para empezar a repartir',
      text: 'Cargá tus datos y documentos. Cuando esté todo, mandalo a revisión: ObraYa lo revisa y te avisa por mail.',
    },
    in_review: {
      icon: Clock,
      cls: 'bg-blue-50 border border-blue-200',
      title: 'Tu documentación está en revisión',
      text: 'Te avisamos por mail cuando esté aprobada. Mientras tanto no se puede modificar.',
    },
    approved: {
      icon: CheckCircle2,
      cls: 'bg-emerald-50 border border-emerald-200',
      title: 'Cuenta verificada',
      text: 'Ya podés tomar pedidos. Si cambiás algún documento, vuelve a revisión.',
    },
    rejected: {
      icon: XCircle,
      cls: 'bg-amber-50 border border-amber-200',
      title: 'Hay que corregir algo',
      text: 'Revisá el motivo, corregí lo que haga falta y volvé a mandarla.',
    },
  }[state.status];
  const Icon = map.icon;
  return (
    <div className={`rounded-2xl p-4 mb-5 shadow-sm flex gap-3 ${map.cls}`}>
      <Icon size={22} className="text-orange-500 shrink-0 mt-0.5" />
      <div>
        <p className="font-bold text-slate-900">{map.title}</p>
        <p className="text-sm text-slate-600 mt-0.5">{map.text}</p>
        {state.status === 'rejected' && state.rejectionReason && (
          <p className="text-sm text-amber-800 bg-white/70 rounded-lg px-3 py-2 mt-2">
            <strong>Motivo:</strong> {state.rejectionReason}
          </p>
        )}
      </div>
    </div>
  );
}

function DetailsCard({ state, locked }: { state: DeliveryVerificationState; locked: boolean }) {
  const qc = useQueryClient();
  const [birthDate, setBirthDate] = useState(state.birthDate ?? '');
  const [cuil, setCuil] = useState(state.cuil ?? '');
  const save = useMutation({
    mutationFn: () => api.put('/delivery-profile/verification/details', { birthDate, cuil }),
    onSuccess: (res) => qc.setQueryData(['delivery-verification'], res.data),
  });
  const dirty = birthDate !== (state.birthDate ?? '') || cuil.replace(/\D/g, '') !== (state.cuil ?? '');

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm mb-6 space-y-3">
      <p className="text-sm font-bold text-slate-900">Tus datos</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-xs font-semibold text-slate-500 mb-1">Fecha de nacimiento</span>
          <input
            type="date"
            disabled={locked}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-slate-500 mb-1">CUIL</span>
          <input
            inputMode="numeric"
            disabled={locked}
            placeholder="20-12345678-6"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
            value={cuil}
            onChange={(e) => setCuil(e.target.value)}
          />
        </label>
      </div>
      {save.isError && <p className="text-xs text-red-600">{apiError(save.error, 'No se pudo guardar.')}</p>}
      {!locked && dirty && (
        <button
          onClick={() => save.mutate()}
          disabled={save.isPending || !birthDate || !cuil}
          className="w-full py-2 rounded-xl text-sm font-bold bg-orange-500 text-white disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {save.isPending && <Loader2 size={14} className="animate-spin" />}
          Guardar datos
        </button>
      )}
    </div>
  );
}

function DocumentRow({ requirement: r, locked }: { requirement: DeliveryVerificationRequirement; locked: boolean }) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [expiresAt, setExpiresAt] = useState(r.document?.expiresAt ?? '');
  const [replacing, setReplacing] = useState(false);

  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      if (r.needsExpiry) form.append('expiresAt', expiresAt);
      return api.post(`/delivery-profile/verification/documents/${r.type}`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    },
    onSuccess: (res) => {
      setReplacing(false);
      qc.setQueryData(['delivery-verification'], res.data);
    },
  });

  const doc = r.document;
  const showUpload = !locked && (!doc || doc.expired || replacing);

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-900">{r.label}</p>
          <p className="text-xs text-slate-500 mt-0.5">{HINTS[r.type]}</p>
        </div>
        {doc ? (
          doc.expired ? (
            <span className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded-lg">
              <AlertTriangle size={12} /> Vencido
            </span>
          ) : (
            <span className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-lg">
              <FileCheck2 size={12} /> Cargado
            </span>
          )
        ) : (
          <span className="shrink-0 text-xs font-bold text-slate-400 bg-slate-50 px-2 py-1 rounded-lg">Falta</span>
        )}
      </div>

      {doc && !showUpload && (
        <div className="flex items-center justify-between mt-3 text-xs text-slate-500">
          <span>{doc.expiresAt ? `Vence el ${formatDate(doc.expiresAt)}` : 'Cargado'}</span>
          {!locked && (
            <button onClick={() => setReplacing(true)} className="font-semibold text-orange-600">
              Reemplazar
            </button>
          )}
        </div>
      )}

      {showUpload && (
        <div className="mt-3 space-y-2">
          {r.needsExpiry && (
            <label className="block">
              <span className="block text-xs font-semibold text-slate-500 mb-1">Fecha de vencimiento</span>
              <input
                type="date"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </label>
          )}
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload.mutate(file);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => inputRef.current?.click()}
            disabled={upload.isPending || (r.needsExpiry && !expiresAt)}
            className="w-full py-2.5 rounded-xl text-sm font-bold border-2 border-dashed border-orange-300 text-orange-600 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {upload.isPending ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
            {upload.isPending ? 'Subiendo...' : 'Sacar foto o elegir archivo'}
          </button>
          {r.needsExpiry && !expiresAt && <p className="text-[11px] text-slate-400">Primero indicá la fecha de vencimiento.</p>}
          {upload.isError && <p className="text-xs text-red-600">{apiError(upload.error, 'No se pudo subir el archivo.')}</p>}
          {replacing && (
            <button onClick={() => setReplacing(false)} className="text-xs font-semibold text-slate-500">
              Cancelar
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function SubmitBar({ state }: { state: DeliveryVerificationState }) {
  const qc = useQueryClient();
  const submit = useMutation({
    mutationFn: () => api.post('/delivery-profile/verification/submit'),
    onSuccess: (res) => {
      qc.setQueryData(['delivery-verification'], res.data);
      qc.invalidateQueries({ queryKey: ['delivery-profile'] });
    },
  });

  if (state.status === 'in_review' || state.status === 'approved') return null;

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm">
      {state.missing.length > 0 && (
        <p className="text-xs text-slate-500 mb-3">
          <strong>Falta:</strong> {state.missing.join(', ')}.
        </p>
      )}
      {submit.isError && <p className="text-xs text-red-600 mb-2">{apiError(submit.error, 'No se pudo mandar.')}</p>}
      <button
        onClick={() => submit.mutate()}
        disabled={!state.canSubmit || submit.isPending}
        className="w-full py-3 rounded-xl font-bold bg-orange-500 text-white disabled:opacity-50 flex items-center justify-center gap-2"
      >
        {submit.isPending && <Loader2 size={15} className="animate-spin" />}
        {state.status === 'rejected' ? 'Volver a mandar a revisión' : 'Mandar a revisión'}
      </button>
    </div>
  );
}
