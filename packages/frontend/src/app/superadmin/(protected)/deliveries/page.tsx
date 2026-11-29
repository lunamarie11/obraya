'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Copy, ExternalLink, Loader2, X } from 'lucide-react';
import type {
  DeliveryBalanceRow,
  DeliveryEarningsSummary,
  DeliveryLedgerEntryType,
  DeliveryVerificationAdminView,
  DeliveryVerificationStatus,
} from '@obraya/shared';
import { api, formatARS } from '@/lib/api';

// ADR-029: liquidación de repartidores independientes. ObraYa les paga por
// transferencia manual y registra acá el pago (o el depósito del efectivo
// que cobraron) con su número de operación.

type Kind = 'payout' | 'cash_deposit' | 'adjustment';

const KIND_LABELS: Record<Kind, string> = {
  payout: 'Pago al repartidor',
  cash_deposit: 'Depósito de efectivo',
  adjustment: 'Ajuste manual',
};

const ENTRY_LABELS: Record<DeliveryLedgerEntryType, string> = {
  earning: 'Envío entregado',
  cash_collected: 'Efectivo cobrado',
  payout: 'Pago de ObraYa',
  cash_deposit: 'Depósito de efectivo',
  adjustment: 'Ajuste',
};

// ADR-030
const VERIFICATION_LABELS: Record<DeliveryVerificationStatus, { label: string; cls: string }> = {
  pending: { label: 'Sin documentación', cls: 'bg-slate-700/50 text-slate-400 border-slate-600' },
  in_review: { label: 'Para revisar', cls: 'bg-blue-500/10 text-blue-400 border-blue-500/20' },
  approved: { label: 'Verificado', cls: 'bg-green-500/10 text-green-400 border-green-500/20' },
  rejected: { label: 'Rechazado', cls: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
};

function VerificationChip({ status }: { status: DeliveryVerificationStatus }) {
  const v = VERIFICATION_LABELS[status] ?? VERIFICATION_LABELS.pending;
  return <span className={clsx('inline-flex px-2 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap', v.cls)}>{v.label}</span>;
}

function apiError(err: any): string {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join('. ');
  return typeof msg === 'string' ? msg : 'No se pudo registrar.';
}

export default function DeliveriesPayoutsPage() {
  const [selected, setSelected] = useState<DeliveryBalanceRow | null>(null);
  const [onlyReview, setOnlyReview] = useState(false);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ['admin-delivery-balances'],
    queryFn: () => api.get('/admin/deliveries/balances').then((r) => r.data as DeliveryBalanceRow[]),
  });

  const toReview = rows.filter((r) => r.verificationStatus === 'in_review').length;
  const visible = onlyReview ? rows.filter((r) => r.verificationStatus === 'in_review') : rows;
  const toPay = rows.filter((r) => r.balance > 0).reduce((s, r) => s + r.balance, 0);
  const toCollect = rows.filter((r) => r.balance < 0).reduce((s, r) => s - r.balance, 0);

  return (
    <div>
      <header className="h-14 bg-slate-900 border-b border-slate-800 flex items-center px-6 sticky top-0 z-10">
        <h1 className="text-base font-semibold text-white">Repartidores</h1>
        <span className="ml-3 text-xs text-slate-500">{rows.length} en total</span>
      </header>

      <div className="p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <p className="text-xs text-slate-400">ObraYa tiene que pagar</p>
            <p className="text-xl font-bold text-emerald-400 mt-1">{formatARS(toPay)}</p>
          </div>
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <p className="text-xs text-slate-400">Efectivo a depositar por repartidores</p>
            <p className="text-xl font-bold text-amber-400 mt-1">{formatARS(toCollect)}</p>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setOnlyReview(false)}
            className={clsx('text-xs font-semibold rounded-lg px-3 py-1.5', !onlyReview ? 'bg-orange-500 text-white' : 'bg-slate-800 text-slate-300')}
          >
            Todos
          </button>
          <button
            onClick={() => setOnlyReview(true)}
            className={clsx('text-xs font-semibold rounded-lg px-3 py-1.5', onlyReview ? 'bg-orange-500 text-white' : 'bg-slate-800 text-slate-300')}
          >
            Para verificar ({toReview})
          </button>
        </div>

        <div className="bg-slate-800 border border-slate-700 rounded-xl overflow-x-auto">
          {isLoading ? (
            <div className="p-8 text-center text-slate-500 text-sm">Cargando repartidores...</div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-sm">Todavía no hay repartidores registrados.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-slate-700">
                <tr>
                  {['Repartidor', 'Verificación', 'Cuenta para pagar', 'Ganado', 'Saldo', 'Último pago', ''].map((h) => (
                    <th key={h} className="text-left px-4 py-3 text-xs font-medium text-slate-400 whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700">
                {visible.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-700/30 transition-colors">
                    <td className="px-4 py-3">
                      <p className="text-white font-medium whitespace-nowrap">{r.firstName} {r.lastName}</p>
                      <p className="text-xs text-slate-500">{r.email} · {r.vehicleType}</p>
                    </td>
                    <td className="px-4 py-3">
                      <VerificationChip status={r.verificationStatus} />
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {r.payoutAlias || r.payoutCbu ? (
                        <div className="text-slate-300">
                          <p>{r.payoutHolderName} · CUIL {r.cuil}</p>
                          <CopyText value={r.payoutAlias || r.payoutCbu || ''} label={r.payoutAlias ? 'Alias' : 'CBU'} />
                        </div>
                      ) : (
                        <span className="text-amber-400">Sin cuenta cargada</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{formatARS(r.earnedTotal)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={clsx('font-semibold', r.balance > 0 ? 'text-emerald-400' : r.balance < 0 ? 'text-amber-400' : 'text-slate-500')}>
                        {formatARS(Math.abs(r.balance))}
                      </span>
                      <p className="text-[11px] text-slate-500">
                        {r.balance > 0 ? 'a pagarle' : r.balance < 0 ? 'debe depositar' : 'al día'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {r.lastPayoutAt ? format(new Date(r.lastPayoutAt), 'd MMM yyyy', { locale: es }) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => setSelected(r)}
                        className="text-xs font-semibold text-orange-400 hover:text-orange-300 whitespace-nowrap"
                      >
                        Ver y registrar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {selected && <DeliveryPanel row={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function CopyText({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="inline-flex items-center gap-1 text-slate-400 hover:text-white mt-0.5"
      title="Copiar"
    >
      {label} {value} <Copy size={11} /> {copied && <span className="text-emerald-400">copiado</span>}
    </button>
  );
}

function DeliveryPanel({ row, onClose }: { row: DeliveryBalanceRow; onClose: () => void }) {
  const qc = useQueryClient();
  const defaultKind: Kind = row.balance < 0 ? 'cash_deposit' : 'payout';
  const [kind, setKind] = useState<Kind>(defaultKind);
  const [amount, setAmount] = useState(row.balance !== 0 ? String(Math.abs(row.balance) / 100) : '');
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');

  const ledger = useQuery({
    queryKey: ['admin-delivery-ledger', row.id],
    queryFn: () => api.get(`/admin/deliveries/${row.id}/ledger`).then((r) => r.data as DeliveryEarningsSummary),
  });

  const cents = Math.round((parseFloat(amount.replace(',', '.')) || 0) * 100);

  const settle = useMutation({
    mutationFn: () =>
      api.post(`/admin/deliveries/${row.id}/settlements`, {
        kind,
        amount: cents,
        reference: reference.trim() || undefined,
        description: description.trim() || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-delivery-balances'] });
      qc.invalidateQueries({ queryKey: ['admin-delivery-ledger', row.id] });
      setReference('');
      setDescription('');
      setAmount('');
    },
  });

  const balance = ledger.data?.balance ?? row.balance;

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-black/50" onClick={onClose}>
      <aside
        className="w-full max-w-md h-full bg-slate-900 border-l border-slate-700 overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 h-14 border-b border-slate-800">
          <p className="text-white font-semibold">{row.firstName} {row.lastName}</p>
          <button onClick={onClose} aria-label="Cerrar" className="text-slate-400 hover:text-white">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div>
            <p className="text-xs text-slate-400">Saldo</p>
            <p className={clsx('text-2xl font-bold', balance > 0 ? 'text-emerald-400' : balance < 0 ? 'text-amber-400' : 'text-slate-300')}>
              {formatARS(Math.abs(balance))}
            </p>
            <p className="text-xs text-slate-500">
              {balance > 0 ? 'ObraYa le debe' : balance < 0 ? 'Tiene que depositar a ObraYa' : 'Al día'}
            </p>
          </div>

          <VerificationSection deliveryId={row.id} />

          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4 space-y-3">
            <p className="text-sm font-semibold text-white">Registrar</p>
            <div className="grid grid-cols-3 gap-1">
              {(Object.keys(KIND_LABELS) as Kind[]).map((k) => (
                <button
                  key={k}
                  onClick={() => setKind(k)}
                  className={clsx(
                    'text-[11px] font-semibold rounded-lg px-2 py-1.5',
                    kind === k ? 'bg-orange-500 text-white' : 'bg-slate-700 text-slate-300',
                  )}
                >
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
            <Field
              label={kind === 'adjustment' ? 'Monto en $ (negativo si descuenta)' : 'Monto en $'}
              value={amount}
              onChange={setAmount}
              inputMode="decimal"
            />
            {kind !== 'adjustment' && (
              <Field label="Nº de operación" value={reference} onChange={setReference} placeholder="Ej: 123456789" />
            )}
            <Field
              label={kind === 'adjustment' ? 'Motivo (obligatorio)' : 'Nota (opcional)'}
              value={description}
              onChange={setDescription}
            />
            {kind === 'payout' && !row.payoutAlias && !row.payoutCbu && (
              <p className="text-xs text-amber-400">El repartidor todavía no cargó su cuenta.</p>
            )}
            {settle.isError && <p className="text-xs text-red-400">{apiError(settle.error)}</p>}
            {settle.isSuccess && <p className="text-xs text-emerald-400">Registrado.</p>}
            <button
              onClick={() => settle.mutate()}
              disabled={settle.isPending || cents === 0 || (kind === 'adjustment' && !description.trim())}
              className="w-full py-2 rounded-lg bg-orange-500 text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {settle.isPending && <Loader2 size={14} className="animate-spin" />}
              Registrar {formatARS(Math.abs(cents))}
            </button>
          </div>

          <div>
            <p className="text-sm font-semibold text-white mb-2">Movimientos</p>
            {ledger.isLoading ? (
              <p className="text-xs text-slate-500">Cargando...</p>
            ) : !ledger.data?.entries.length ? (
              <p className="text-xs text-slate-500">Sin movimientos.</p>
            ) : (
              <ul className="divide-y divide-slate-800">
                {ledger.data.entries.map((e) => (
                  <li key={e.id} className="py-2 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-200">{ENTRY_LABELS[e.type]}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {e.description}
                        {e.reference ? ` · ${e.reference}` : ''}
                        {e.createdBy ? ` · ${e.createdBy}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={clsx('text-sm font-semibold', e.amount > 0 ? 'text-emerald-400' : 'text-slate-300')}>
                        {e.amount > 0 ? '+' : '−'}
                        {formatARS(Math.abs(e.amount))}
                      </p>
                      <p className="text-[11px] text-slate-500">{format(new Date(e.createdAt), 'd MMM HH:mm', { locale: es })}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

function Field({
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
  inputMode?: 'decimal' | 'text';
}) {
  return (
    <label className="block">
      <span className="block text-xs text-slate-400 mb-1">{label}</span>
      <input
        className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-orange-500"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
      />
    </label>
  );
}

// ADR-030: datos y documentos del repartidor; aprobar o rechazar con motivo.
function VerificationSection({ deliveryId }: { deliveryId: string }) {
  const qc = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [opening, setOpening] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; contentType: string; label: string } | null>(null);

  const query = useQuery({
    queryKey: ['admin-delivery-verification', deliveryId],
    queryFn: () => api.get(`/admin/deliveries/${deliveryId}/verification`).then((r) => r.data as DeliveryVerificationAdminView),
  });

  const review = useMutation({
    mutationFn: (body: { decision: 'approve' | 'reject'; reason?: string }) =>
      api.post(`/admin/deliveries/${deliveryId}/verification/review`, body),
    onSuccess: (res) => {
      qc.setQueryData(['admin-delivery-verification', deliveryId], res.data);
      qc.invalidateQueries({ queryKey: ['admin-delivery-balances'] });
      setRejecting(false);
      setReason('');
    },
  });

  // Los documentos no tienen URL pública: se piden con la sesión de admin y
  // se muestran en un visor dentro del panel (sin pop-ups, que el navegador
  // suele bloquear).
  const openDocument = async (docId: string, label: string) => {
    setOpening(docId);
    setFileError(null);
    try {
      const res = await api.get(`/admin/deliveries/${deliveryId}/documents/${docId}/file`, { responseType: 'blob' });
      const blob = res.data as Blob;
      if (preview) URL.revokeObjectURL(preview.url);
      setPreview({ url: URL.createObjectURL(blob), contentType: blob.type, label });
    } catch {
      setFileError('No se pudo abrir el documento.');
    } finally {
      setOpening(null);
    }
  };

  const closePreview = () => {
    if (preview) URL.revokeObjectURL(preview.url);
    setPreview(null);
  };

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        URL.revokeObjectURL(preview.url);
        setPreview(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview]);

  const v = query.data;
  if (query.isLoading || !v) return <p className="text-xs text-slate-500">Cargando verificación...</p>;

  return (
    <div className="bg-slate-800 border border-slate-700 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-white">Verificación</p>
        <VerificationChip status={v.status} />
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <dt className="text-slate-500">Nacimiento</dt>
        <dd className="text-slate-200">{v.birthDate ? v.birthDate.split('-').reverse().join('/') : '—'}</dd>
        <dt className="text-slate-500">CUIL</dt>
        <dd className="text-slate-200">{v.cuil ?? '—'}</dd>
        <dt className="text-slate-500">Vehículo</dt>
        <dd className="text-slate-200">{v.vehicleType}{v.delivery.licensePlate ? ` · ${v.delivery.licensePlate}` : ''}</dd>
        <dt className="text-slate-500">Teléfono</dt>
        <dd className="text-slate-200">{v.delivery.phone ?? '—'}</dd>
      </dl>

      <ul className="divide-y divide-slate-700">
        {v.requirements.map((r) => (
          <li key={r.type} className="py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm text-slate-200">{r.label}</p>
              <p className={clsx('text-[11px]', r.document?.expired ? 'text-amber-400' : 'text-slate-500')}>
                {!r.document
                  ? 'No cargado'
                  : r.document.expiresAt
                    ? `${r.document.expired ? 'Vencido' : 'Vence'} el ${r.document.expiresAt.split('-').reverse().join('/')}`
                    : `Cargado el ${format(new Date(r.document.uploadedAt), 'd MMM', { locale: es })}`}
              </p>
            </div>
            {r.document && (
              <button
                onClick={() => openDocument(r.document!.id, r.label)}
                disabled={opening === r.document.id}
                className="text-xs font-semibold text-orange-400 hover:text-orange-300 inline-flex items-center gap-1"
              >
                {opening === r.document.id ? <Loader2 size={12} className="animate-spin" /> : <ExternalLink size={12} />}
                Ver
              </button>
            )}
          </li>
        ))}
      </ul>
      {fileError && <p className="text-xs text-red-400">{fileError}</p>}

      {preview && (
        <div className="fixed inset-0 z-40 bg-black/80 flex flex-col" onClick={closePreview}>
          <div className="flex items-center justify-between px-4 h-12 text-white" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-semibold">{preview.label}</p>
            <div className="flex items-center gap-4">
              <a href={preview.url} target="_blank" rel="noreferrer" className="text-xs text-orange-300 hover:text-orange-200">
                Abrir en otra pestaña
              </a>
              <button onClick={closePreview} aria-label="Cerrar" className="text-slate-300 hover:text-white">
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center p-4" onClick={(e) => e.stopPropagation()}>
            {preview.contentType === 'application/pdf' ? (
              <iframe src={preview.url} title={preview.label} className="w-full h-full max-w-4xl bg-white rounded-lg" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview.url} alt={preview.label} className="max-w-full max-h-full object-contain rounded-lg" />
            )}
          </div>
        </div>
      )}

      {v.status === 'rejected' && v.rejectionReason && (
        <p className="text-xs text-amber-400">Motivo del rechazo: {v.rejectionReason}</p>
      )}
      {v.verifiedBy && (
        <p className="text-[11px] text-slate-500">
          {v.status === 'approved' ? 'Aprobado' : 'Revisado'} por {v.verifiedBy}
          {v.verifiedAt ? ` el ${format(new Date(v.verifiedAt), 'd MMM yyyy', { locale: es })}` : ''}
        </p>
      )}

      {review.isError && <p className="text-xs text-red-400">{apiError(review.error)}</p>}

      {(v.status === 'in_review' || v.status === 'approved') && !rejecting && (
        <div className="flex gap-2">
          {v.status === 'in_review' && (
            <button
              onClick={() => review.mutate({ decision: 'approve' })}
              disabled={review.isPending || v.missing.length > 0}
              className="flex-1 py-2 rounded-lg bg-green-600 text-white text-sm font-semibold disabled:opacity-50"
            >
              Aprobar
            </button>
          )}
          <button
            onClick={() => setRejecting(true)}
            className="flex-1 py-2 rounded-lg bg-slate-700 text-amber-300 text-sm font-semibold"
          >
            {v.status === 'approved' ? 'Suspender' : 'Rechazar'}
          </button>
        </div>
      )}
      {rejecting && (
        <div className="space-y-2">
          <textarea
            className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-orange-500"
            rows={3}
            placeholder="Motivo (lo ve el repartidor). Ej: la selfie está borrosa, volvé a sacarla con buena luz."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex gap-2">
            <button onClick={() => setRejecting(false)} className="flex-1 py-2 rounded-lg bg-slate-700 text-slate-300 text-sm">
              Cancelar
            </button>
            <button
              onClick={() => review.mutate({ decision: 'reject', reason })}
              disabled={review.isPending || !reason.trim()}
              className="flex-1 py-2 rounded-lg bg-amber-600 text-white text-sm font-semibold disabled:opacity-50"
            >
              Confirmar
            </button>
          </div>
        </div>
      )}
      {v.status === 'in_review' && v.missing.length > 0 && (
        <p className="text-[11px] text-amber-400">No se puede aprobar: falta {v.missing.join(', ')}.</p>
      )}
    </div>
  );
}
