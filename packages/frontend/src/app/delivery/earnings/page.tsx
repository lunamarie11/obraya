'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Banknote, CheckCircle2, Landmark, Loader2, Package, Wallet } from 'lucide-react';
import type { DeliveryEarningsSummary, DeliveryLedgerEntry, DeliveryLedgerEntryType, DeliveryPayoutInfo } from '@obraya/shared';
import { api, formatARS } from '@/lib/api';
import { useStoredDelivery } from '@/lib/delivery-auth';

// ADR-029: "Mis ganancias" del repartidor independiente. Saldo (lo que
// ObraYa le debe o lo que él debe depositar del efectivo cobrado), totales,
// movimientos y datos para cobrar.

const ENTRY_LABELS: Record<DeliveryLedgerEntryType, string> = {
  earning: 'Envío entregado',
  cash_collected: 'Efectivo cobrado',
  payout: 'Pago de ObraYa',
  cash_deposit: 'Depósito de efectivo',
  adjustment: 'Ajuste',
};

function apiError(err: any, fallback: string): string {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join('. ');
  return typeof msg === 'string' ? msg : fallback;
}

export default function DeliveryEarningsPage() {
  const { delivery, ready } = useStoredDelivery();
  const [page, setPage] = useState(1);

  const summaryQuery = useQuery({
    queryKey: ['delivery-earnings', page],
    queryFn: () =>
      api.get('/delivery-profile/earnings', { params: { page, limit: 30 } }).then((r) => r.data as DeliveryEarningsSummary),
    enabled: !!delivery,
  });

  const profileQuery = useQuery({
    queryKey: ['delivery-profile'],
    queryFn: () => api.get('/delivery-profile').then((r) => r.data as { payoutInfo: DeliveryPayoutInfo }),
    enabled: !!delivery,
  });

  if (!ready) return <Shell>{null}</Shell>;

  if (!delivery) {
    return (
      <Shell>
        <div className="text-center py-20">
          <p className="text-slate-600 mb-6">Ingresá con tu cuenta de delivery para ver tus ganancias.</p>
          <Link href="/delivery/login" className="px-6 py-3 bg-orange-500 text-white rounded-full font-bold">
            Ingresar
          </Link>
        </div>
      </Shell>
    );
  }

  const data = summaryQuery.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <Shell>
      {summaryQuery.isLoading || !data ? (
        <div className="space-y-3">
          <div className="h-36 rounded-2xl bg-slate-100 animate-pulse" />
          <div className="h-20 rounded-2xl bg-slate-100 animate-pulse" />
        </div>
      ) : (
        <>
          <BalanceCard balance={data.balance} />

          <div className="grid grid-cols-3 gap-2 mb-5">
            <Stat label="Esta semana" value={formatARS(data.earnedThisWeek)} />
            <Stat label="Total ganado" value={formatARS(data.earnedTotal)} />
            <Stat label="Entregas" value={String(data.deliveredCount)} />
          </div>
          {data.platformFeePercent > 0 && (
            <p className="text-xs text-slate-500 mb-5 -mt-2">
              Ganás el costo de envío de cada pedido menos el {data.platformFeePercent}% de comisión de ObraYa.
            </p>
          )}
        </>
      )}

      {profileQuery.data && <PayoutInfoCard info={profileQuery.data.payoutInfo} />}

      <h2 className="font-bold text-slate-900 mb-3">Movimientos</h2>
      {data && data.entries.length === 0 ? (
        <div className="bg-white rounded-2xl p-6 text-center text-sm text-slate-500 shadow-sm">
          Todavía no tenés movimientos. Cuando entregues tu primer pedido aparece acá.
        </div>
      ) : (
        <div className="bg-white rounded-2xl shadow-sm divide-y divide-slate-100">
          {data?.entries.map((e) => <EntryRow key={e.id} entry={e} />)}
        </div>
      )}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 text-sm">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="font-semibold text-orange-600 disabled:text-slate-300">
            Anteriores
          </button>
          <span className="text-slate-500">
            {page} de {totalPages}
          </span>
          <button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="font-semibold text-orange-600 disabled:text-slate-300">
            Siguientes
          </button>
        </div>
      )}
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
        <span className="font-extrabold text-slate-900">Mis ganancias</span>
      </header>
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6">{children}</main>
    </div>
  );
}

function BalanceCard({ balance }: { balance: number }) {
  const owes = balance < 0;
  return (
    <div className={`rounded-2xl p-5 mb-4 shadow-sm ${owes ? 'bg-amber-50 border border-amber-200' : 'bg-white'}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
        {owes ? 'Efectivo a depositar a ObraYa' : 'Saldo a cobrar'}
      </p>
      <p className={`text-3xl font-extrabold ${owes ? 'text-amber-700' : 'text-slate-900'}`}>{formatARS(Math.abs(balance))}</p>
      <p className="text-xs text-slate-500 mt-2">
        {owes
          ? 'Cobraste en efectivo más de lo que ganaste. Depositá la diferencia a ObraYa; te lo descontamos de tus próximas ganancias.'
          : balance > 0
            ? 'ObraYa te transfiere tus ganancias a la cuenta que cargaste abajo.'
            : 'Estás al día.'}
      </p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white rounded-2xl p-3 shadow-sm">
      <p className="text-[11px] text-slate-500 font-semibold">{label}</p>
      <p className="text-sm font-extrabold text-slate-900 mt-0.5">{value}</p>
    </div>
  );
}

function EntryRow({ entry }: { entry: DeliveryLedgerEntry }) {
  const positive = entry.amount > 0;
  const Icon = entry.type === 'earning' ? Wallet : entry.type === 'payout' ? Landmark : entry.type === 'adjustment' ? CheckCircle2 : Banknote;
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="w-9 h-9 rounded-xl bg-slate-50 flex items-center justify-center shrink-0">
        <Icon size={16} className="text-slate-500" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-slate-800">{ENTRY_LABELS[entry.type]}</p>
        <p className="text-xs text-slate-500 truncate">
          {entry.description}
          {entry.reference ? ` · ${entry.reference}` : ''}
        </p>
      </div>
      <div className="text-right shrink-0">
        <p className={`text-sm font-bold ${positive ? 'text-emerald-600' : 'text-slate-700'}`}>
          {positive ? '+' : '−'}
          {formatARS(Math.abs(entry.amount))}
        </p>
        <p className="text-[11px] text-slate-400">
          {new Date(entry.createdAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}
        </p>
      </div>
    </div>
  );
}

function PayoutInfoCard({ info }: { info: DeliveryPayoutInfo }) {
  const qc = useQueryClient();
  const complete = !!info.cuil && !!info.holderName && (!!info.cbu || !!info.alias);
  const [editing, setEditing] = useState(!complete);
  const [form, setForm] = useState({
    cuil: info.cuil ?? '',
    holderName: info.holderName ?? '',
    cbu: info.cbu ?? '',
    alias: info.alias ?? '',
  });

  const save = useMutation({
    mutationFn: () =>
      api.put('/delivery-profile/payout-info', {
        cuil: form.cuil.replace(/\D/g, ''),
        holderName: form.holderName,
        cbu: form.cbu.replace(/\D/g, '') || undefined,
        alias: form.alias.trim() || undefined,
      }),
    onSuccess: () => {
      setEditing(false);
      qc.invalidateQueries({ queryKey: ['delivery-profile'] });
    },
  });

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm mb-6">
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
          <Landmark size={15} className="text-orange-500" /> Dónde cobrás
        </p>
        {!editing && (
          <button onClick={() => setEditing(true)} className="text-xs font-semibold text-orange-600">
            Editar
          </button>
        )}
      </div>

      {!editing ? (
        <p className="text-sm text-slate-700">
          {info.holderName} · CUIL {info.cuil}
          <br />
          {info.alias ? `Alias ${info.alias}` : `CBU/CVU ${info.cbu}`}
        </p>
      ) : (
        <div className="space-y-3">
          {!complete && (
            <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">
              Cargá tu cuenta para que ObraYa te pueda transferir lo que ganás.
            </p>
          )}
          <Input label="CUIL" value={form.cuil} onChange={(v) => setForm({ ...form, cuil: v })} placeholder="20123456789" inputMode="numeric" />
          <Input label="Titular de la cuenta" value={form.holderName} onChange={(v) => setForm({ ...form, holderName: v })} placeholder="Nombre y apellido" />
          <Input label="Alias" value={form.alias} onChange={(v) => setForm({ ...form, alias: v })} placeholder="mi.alias.mp" />
          <Input label="o CBU/CVU" value={form.cbu} onChange={(v) => setForm({ ...form, cbu: v })} placeholder="22 números" inputMode="numeric" />
          {save.isError && <p className="text-xs text-red-600">{apiError(save.error, 'No se pudo guardar. Revisá los datos.')}</p>}
          <div className="flex gap-2">
            {complete && (
              <button onClick={() => setEditing(false)} className="flex-1 py-2 rounded-xl text-sm font-bold bg-slate-100 text-slate-600">
                Cancelar
              </button>
            )}
            <button
              onClick={() => save.mutate()}
              disabled={save.isPending || !form.cuil || !form.holderName || (!form.cbu && !form.alias)}
              className="flex-1 py-2 rounded-xl text-sm font-bold bg-orange-500 text-white disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {save.isPending && <Loader2 size={14} className="animate-spin" />}
              Guardar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Input({
  label,
  value,
  onChange,
  placeholder,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  inputMode?: 'numeric' | 'text';
}) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-500 mb-1">{label}</span>
      <input
        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
      />
    </label>
  );
}
