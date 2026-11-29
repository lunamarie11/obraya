'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useRef, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, formatARS } from '@/lib/api';
import { Header } from '@/components/layout/Header';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { clsx } from 'clsx';
import {
  ArrowLeft, CheckCircle, XCircle, Truck, Package,
  Send, MapPin, Phone, Mail, AlertCircle, Camera, KeyRound, Loader2, RotateCcw, X,
} from 'lucide-react';
import { DELIVERY_FAILURE_LABELS, type Order as SharedOrder } from '@obraya/shared';

const STATUS_FLOW: Record<string, { next: string; label: string } | null> = {
  Nuevo:       { next: 'Aceptado',    label: 'Aceptar pedido' },
  Aceptado:    { next: 'Preparacion', label: 'Iniciar preparación' },
  Preparacion: { next: 'Despachado',  label: 'Marcar despachado' },
  Despachado:  { next: 'Entregado',   label: 'Confirmar entrega' },
  Entregado:   null,
  Cancelado:   null,
};

const FLEET_LABELS: Record<string, string> = {
  propia: 'Flota propia',
  tercerizada: 'Repartidor ObraYa (tercerizada)',
  retiro_local: 'Retiro en el local',
};

const STATUS_COLORS: Record<string, string> = {
  Nuevo:       'bg-blue-50 text-blue-600 border-blue-200',
  Aceptado:    'bg-indigo-50 text-indigo-600 border-indigo-200',
  Preparacion: 'bg-yellow-50 text-yellow-700 border-yellow-200',
  Despachado:  'bg-purple-50 text-purple-600 border-purple-200',
  Entregado:   'bg-green-50 text-green-600 border-green-200',
  Cancelado:   'bg-red-50 text-red-600 border-red-200',
};

const QUICK_MESSAGES = [
  'Gracias por tu pedido. Lo estamos procesando.',
  'Tu pedido está en preparación.',
  'Tu pedido está listo para despacho.',
  'Tu pedido fue despachado. Pronto lo recibirás.',
  'Necesitamos confirmar un detalle de tu pedido. Te contactamos a la brevedad.',
];

export default function OrderDetailPage() {
  const params = useParams() as { id: string };
  const { id } = params;
  const qc = useQueryClient();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [cancelModal, setCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [messageText, setMessageText] = useState('');

  const { data: order, isLoading } = useQuery({
    queryKey: ['order', id],
    queryFn: () => api.get(`/orders/${id}`).then((r) => r.data),
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [order?.messages?.length]);

  const updateStatus = useMutation({
    mutationFn: (body: { status: string; rejectionReason?: string }) =>
      api.put(`/orders/${id}/status`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['order', id] });
      qc.invalidateQueries({ queryKey: ['orders'] });
      setCancelModal(false);
      setCancelReason('');
    },
  });

  const sendMessage = useMutation({
    mutationFn: (content: string) =>
      api.post(`/orders/${id}/messages`, { content, isPredefined: false }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['order', id] });
      setMessageText('');
    },
  });

  if (isLoading) {
    return (
      <div>
        <Header title="Detalle de pedido" />
        <div className="p-6 space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="card p-4 h-32 animate-pulse bg-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div>
        <Header title="Detalle de pedido" />
        <div className="p-6">
          <div className="card p-12 text-center text-slate-400">Pedido no encontrado.</div>
        </div>
      </div>
    );
  }

  // ADR-032: si lo lleva un repartidor de ObraYa, solo él cierra la entrega
  // (con el código del comprador o foto).
  const nextStep = order.status === 'Despachado' && order.assignedDeliveryId ? null : STATUS_FLOW[order.status];
  const isFinal = order.status === 'Entregado' || order.status === 'Cancelado';

  return (
    <div>
      <Header title={`Pedido ${order.orderNumber}`} />
      <div className="p-6 space-y-5 max-w-5xl">

        <Link href="/orders" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 transition-colors">
          <ArrowLeft size={15} /> Volver a pedidos
        </Link>

        {/* Header del pedido */}
        <div className="card p-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <span className="font-mono font-bold text-xl text-slate-900">{order.orderNumber}</span>
              <span className={clsx('inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border', STATUS_COLORS[order.status])}>
                {order.status}
              </span>
            </div>
            <p className="text-sm text-slate-500">
              Creado el {format(new Date(order.createdAt), "d 'de' MMMM yyyy 'a las' HH:mm", { locale: es })}
            </p>
            {order.scheduledDeliveryDate && (
              <p className="text-sm text-slate-500 mt-0.5">
                Entrega programada: {format(new Date(order.scheduledDeliveryDate), "d 'de' MMMM yyyy", { locale: es })}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {nextStep && (
              <button
                onClick={() => updateStatus.mutate({ status: nextStep.next })}
                disabled={updateStatus.isPending}
                className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-orange-500 hover:bg-orange-600 transition-colors disabled:opacity-60"
              >
                <CheckCircle size={15} />
                {updateStatus.isPending ? 'Guardando...' : nextStep.label}
              </button>
            )}
            {/* Despachado ya facturó y descontó stock: no se cancela desde acá (ADR-032). */}
            {!isFinal && order.status !== 'Despachado' && (
              <button
                onClick={() => setCancelModal(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-red-500 bg-red-50 border border-red-200 hover:bg-red-100 transition-colors"
              >
                <XCircle size={15} />
                Cancelar
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">

          {/* Columna izquierda: Items + Chat */}
          <div className="md:col-span-2 space-y-5">

            {order.status !== 'Cancelado' && order.assignedDeliveryId && <DeliveryTripPanel order={order} />}

            {/* Items */}
            <div className="card overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 flex items-center gap-2">
                <Package size={15} className="text-slate-500" />
                <h2 className="font-semibold text-slate-700 text-sm">Productos</h2>
              </div>
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-5 py-2.5 font-medium text-slate-500 text-xs uppercase tracking-wide">Producto</th>
                    <th className="text-center px-3 py-2.5 font-medium text-slate-500 text-xs uppercase tracking-wide">Cant.</th>
                    <th className="text-right px-3 py-2.5 font-medium text-slate-500 text-xs uppercase tracking-wide">P. Unit.</th>
                    <th className="text-right px-5 py-2.5 font-medium text-slate-500 text-xs uppercase tracking-wide">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {order.items.map((item: any) => (
                    <tr key={item.id}>
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{item.productName}</p>
                        {item.productSku && <p className="text-xs text-slate-500 font-mono">{item.productSku}</p>}
                        {item.discountPercent > 0 && (
                          <span className="text-xs text-green-600">-{item.discountPercent}% dto</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center text-slate-500">{item.quantity}</td>
                      <td className="px-3 py-3 text-right text-slate-500">{formatARS(item.unitPrice)}</td>
                      <td className="px-5 py-3 text-right font-semibold text-slate-900">{formatARS(item.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-slate-200">
                  <tr>
                    <td colSpan={3} className="px-5 py-3 text-right font-semibold text-slate-500">Total</td>
                    <td className="px-5 py-3 text-right font-bold text-lg text-slate-900">{formatARS(order.totalAmount)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Chat */}
            <div className="card overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200">
                <h2 className="font-semibold text-slate-700 text-sm">Mensajes y actividad</h2>
              </div>

              <div className="px-5 py-4 space-y-3 max-h-80 overflow-y-auto">
                {order.messages.length === 0 && (
                  <p className="text-sm text-slate-500 text-center py-4">Sin actividad aún.</p>
                )}
                {order.messages.map((msg: any) => (
                  <div
                    key={msg.id}
                    className={clsx(
                      'flex gap-2',
                      msg.sender === 'system' ? 'justify-center' : msg.sender === 'company' ? 'justify-end' : 'justify-start',
                    )}
                  >
                    {msg.sender === 'system' ? (
                      <div className="flex items-center gap-2 bg-slate-100 rounded-full px-3 py-1 text-xs text-slate-500">
                        <AlertCircle size={11} />
                        {msg.content}
                        <span className="text-slate-400">· {format(new Date(msg.createdAt), 'HH:mm')}</span>
                      </div>
                    ) : (
                      <div className={clsx(
                        'max-w-xs rounded-2xl px-3.5 py-2.5 text-sm',
                        msg.sender === 'company'
                          ? 'bg-orange-500 text-white rounded-br-sm'
                          : 'bg-slate-100 text-slate-900 rounded-bl-sm',
                      )}>
                        <p>{msg.content}</p>
                        <p className={clsx('text-xs mt-1', msg.sender === 'company' ? 'text-orange-100' : 'text-slate-500')}>
                          {msg.senderName} · {format(new Date(msg.createdAt), 'HH:mm')}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
                <div ref={messagesEndRef} />
              </div>

              {!isFinal && (
                <div className="px-5 pb-3">
                  <p className="text-xs text-slate-500 mb-2">Respuestas rápidas</p>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_MESSAGES.map((qm) => (
                      <button
                        key={qm}
                        onClick={() => sendMessage.mutate(qm)}
                        disabled={sendMessage.isPending}
                        className="text-xs px-2.5 py-1 rounded-full bg-slate-100 hover:bg-orange-50 hover:text-orange-500 text-slate-600 transition-colors border border-slate-200"
                      >
                        {qm.length > 40 ? qm.slice(0, 40) + '…' : qm}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!isFinal && (
                <div className="px-5 pb-4 flex gap-2">
                  <input
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && messageText.trim()) sendMessage.mutate(messageText.trim()); }}
                    placeholder="Escribí un mensaje al comprador..."
                    className="input flex-1 text-sm"
                  />
                  <button
                    onClick={() => { if (messageText.trim()) sendMessage.mutate(messageText.trim()); }}
                    disabled={!messageText.trim() || sendMessage.isPending}
                    className="btn-primary px-3 disabled:opacity-40"
                  >
                    <Send size={15} />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Columna derecha */}
          <div className="space-y-4">

            <div className="card p-4">
              <h3 className="font-semibold text-slate-700 text-sm mb-3">Comprador</h3>
              <div className="space-y-2">
                <p className="font-semibold text-slate-900">{order.buyerName ?? '—'}</p>
                {order.buyerEmail && (
                  <a href={`mailto:${order.buyerEmail}`} className="flex items-center gap-2 text-sm text-slate-500 hover:text-orange-500 transition-colors">
                    <Mail size={13} /> {order.buyerEmail}
                  </a>
                )}
                {order.buyerPhone && (
                  <a href={`tel:${order.buyerPhone}`} className="flex items-center gap-2 text-sm text-slate-500 hover:text-orange-500 transition-colors">
                    <Phone size={13} /> {order.buyerPhone}
                  </a>
                )}
              </div>
            </div>

            {order.deliveryAddress && (
              <div className="card p-4">
                <h3 className="font-semibold text-slate-700 text-sm mb-3 flex items-center gap-2">
                  <MapPin size={14} className="text-slate-500" /> Entrega
                </h3>
                {/* ADR-028: opción elegida, peso y aviso si nadie puede llevarlo */}
                <div className="flex flex-wrap gap-1.5 mb-2">
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
                    {FLEET_LABELS[order.fleetType ?? 'tercerizada']}
                  </span>
                  {order.deliveryGeo?.distanceKm != null && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                      {Number(order.deliveryGeo.distanceKm).toLocaleString('es-AR')} km del local
                    </span>
                  )}
                  {order.deliveryGeo?.areaNames?.[0] && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                      {order.deliveryGeo.areaNames[0]}
                    </span>
                  )}
                  {order.totalWeightKg != null && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                      {order.weightIncomplete ? `${Number(order.totalWeightKg)} kg + productos sin peso` : `${Number(order.totalWeightKg)} kg`}
                    </span>
                  )}
                </div>
                {order.fleetType === 'retiro_local' && (
                  <p className="text-sm text-slate-700 mb-2">
                    Retira en: {order.pickupInfo?.address ?? '—'}{order.pickupInfo?.hours ? ` (${order.pickupInfo.hours})` : ''}
                  </p>
                )}
                {order.deliveryWarning && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-2">{order.deliveryWarning}</p>
                )}
                <div className="text-sm text-slate-500 space-y-0.5">
                  <p className="text-slate-900 font-medium">{order.deliveryAddress.street}</p>
                  <p>{order.deliveryAddress.city}, {order.deliveryAddress.province}</p>
                  {order.deliveryAddress.postalCode && <p>CP {order.deliveryAddress.postalCode}</p>}
                  {order.deliveryAddress.notes && (
                    <p className="text-slate-500 italic mt-1">{order.deliveryAddress.notes}</p>
                  )}
                </div>
              </div>
            )}

            {order.notes && (
              <div className="card p-4">
                <h3 className="font-semibold text-slate-700 text-sm mb-2">Notas del pedido</h3>
                <p className="text-sm text-slate-500 italic">{order.notes}</p>
              </div>
            )}

            {order.rejectionReason && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-4">
                <h3 className="font-semibold text-red-600 text-sm mb-2 flex items-center gap-2">
                  <XCircle size={14} /> Motivo de cancelación
                </h3>
                <p className="text-sm text-red-600">{order.rejectionReason}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal cancelación */}
      {cancelModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="font-bold text-slate-900 mb-2">Cancelar pedido</h3>
            <p className="text-sm text-slate-500 mb-4">Indicá el motivo de cancelación (obligatorio).</p>
            <textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="input w-full text-sm h-24 resize-none mb-4"
              placeholder="Ej: Stock insuficiente, fuera de zona de entrega..."
            />
            <div className="flex gap-2">
              <button
                onClick={() => { setCancelModal(false); setCancelReason(''); }}
                className="flex-1 btn-secondary text-sm py-2"
              >
                Volver
              </button>
              <button
                onClick={() => updateStatus.mutate({ status: 'Cancelado', rejectionReason: cancelReason })}
                disabled={!cancelReason.trim() || updateStatus.isPending}
                className="flex-1 bg-red-500 hover:bg-red-600 text-white text-sm font-semibold py-2 rounded-xl transition-colors disabled:opacity-60"
              >
                {updateStatus.isPending ? '...' : 'Cancelar pedido'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ADR-032: viaje del repartidor de ObraYa, prueba de entrega y entrega
// fallida (devolución y volver a despachar).
function DeliveryTripPanel({ order }: { order: SharedOrder & Record<string, any> }) {
  const qc = useQueryClient();
  const [photo, setPhoto] = useState<{ url: string; label: string } | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const action = useMutation({
    mutationFn: (kind: 'delivery-returned' | 'redispatch') => api.put(`/orders/${order.id}/${kind}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['order', order.id] }),
  });

  const openPhoto = async (kind: 'proof' | 'failure', label: string) => {
    setPhotoError(null);
    try {
      const res = await api.get(`/orders/${order.id}/delivery-photos/${kind}`, { responseType: 'blob' });
      setPhoto({ url: URL.createObjectURL(res.data as Blob), label });
    } catch {
      setPhotoError('No se pudo abrir la foto.');
    }
  };
  const closePhoto = () => {
    if (photo) URL.revokeObjectURL(photo.url);
    setPhoto(null);
  };

  const t = (d?: string | Date | null) => (d ? format(new Date(d), "d MMM HH:mm", { locale: es }) : null);
  const steps: Array<{ label: string; at: string | null }> = [
    { label: 'Lo tomó un repartidor', at: t(order.assignedDeliveryAt) },
    { label: 'Retirado del local', at: t(order.pickedUpAt) },
    { label: 'Llegando', at: t(order.arrivingAt) },
    { label: 'Entregado', at: order.status === 'Entregado' ? t(order.actualDeliveryDate) : null },
  ];
  const failure = order.deliveryFailure;
  const proof = order.deliveryProof;

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Truck size={15} className="text-slate-500" />
          <h2 className="font-semibold text-slate-700 text-sm">Entrega con repartidor de ObraYa</h2>
        </div>
        {order.deliveryCode && order.status === 'Despachado' && (
          <span className="text-xs text-slate-500 flex items-center gap-1" title="Solo por si el comprador te lo pide: el repartidor no lo tiene">
            <KeyRound size={12} /> Código del comprador: <strong className="font-mono">{order.deliveryCode}</strong>
          </span>
        )}
      </div>

      <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {steps.map((st) => (
          <li key={st.label} className={clsx('rounded-xl border px-3 py-2', st.at ? 'border-green-200 bg-green-50' : 'border-slate-200')}>
            <p className={clsx('text-xs font-semibold', st.at ? 'text-green-700' : 'text-slate-400')}>{st.label}</p>
            <p className="text-[11px] text-slate-500">{st.at ?? '—'}</p>
          </li>
        ))}
      </ol>

      {proof && (
        <div className="text-sm text-slate-600 bg-slate-50 rounded-xl px-4 py-3 space-y-1">
          <p>
            <strong>Prueba de entrega:</strong>{' '}
            {proof.method === 'code' ? 'el comprador dio su código.' : `sin código, con foto. "${proof.note}"`}
          </p>
          {proof.distanceMeters != null && (
            <p className={clsx('text-xs', proof.distanceMeters > 300 ? 'text-amber-600' : 'text-slate-500')}>
              El repartidor estaba a {proof.distanceMeters} m de la dirección al confirmar.
            </p>
          )}
          {proof.method === 'photo' && (
            <button onClick={() => openPhoto('proof', 'Foto de la entrega')} className="text-xs font-semibold text-orange-600 flex items-center gap-1">
              <Camera size={12} /> Ver foto
            </button>
          )}
        </div>
      )}

      {failure && (
        <div className="text-sm bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 space-y-2">
          <p className="text-amber-800">
            <strong>No se pudo entregar:</strong> {DELIVERY_FAILURE_LABELS[failure.reason as keyof typeof DELIVERY_FAILURE_LABELS]}
            {failure.note ? ` — "${failure.note}"` : ''} ({t(failure.at)})
          </p>
          {failure.photoKey && (
            <button onClick={() => openPhoto('failure', 'Foto de la entrega fallida')} className="text-xs font-semibold text-orange-600 flex items-center gap-1">
              <Camera size={12} /> Ver foto
            </button>
          )}
          {order.deliveryStage === 'failed' && (
            <>
              <p className="text-xs text-amber-700">El repartidor tiene que devolver la mercadería. Cuando la recibas, confirmalo.</p>
              <button
                onClick={() => action.mutate('delivery-returned')}
                disabled={action.isPending}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-amber-300 text-amber-800 disabled:opacity-60"
              >
                Recibí la devolución
              </button>
            </>
          )}
          {order.deliveryStage === 'returned' && (
            <>
              <p className="text-xs text-amber-700">
                La mercadería volvió al local {failure.returnedAt ? `(${t(failure.returnedAt)})` : ''}. Coordiná con el comprador y volvé
                a despacharlo: lo va a llevar otro repartidor.
              </p>
              <button
                onClick={() => action.mutate('redispatch')}
                disabled={action.isPending}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-orange-500 text-white flex items-center gap-1.5 disabled:opacity-60"
              >
                {action.isPending ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                Volver a despachar
              </button>
            </>
          )}
        </div>
      )}
      {action.isError && (
        <p className="text-xs text-red-600">{(action.error as any)?.response?.data?.message ?? 'No se pudo actualizar.'}</p>
      )}
      {photoError && <p className="text-xs text-red-600">{photoError}</p>}

      {photo && (
        <div className="fixed inset-0 z-50 bg-black/80 flex flex-col" onClick={closePhoto}>
          <div className="flex items-center justify-between px-4 h-12 text-white">
            <p className="text-sm font-semibold">{photo.label}</p>
            <button onClick={closePhoto} aria-label="Cerrar"><X size={18} /></button>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.url} alt={photo.label} className="max-w-full max-h-full object-contain rounded-lg" />
          </div>
        </div>
      )}
    </div>
  );
}
