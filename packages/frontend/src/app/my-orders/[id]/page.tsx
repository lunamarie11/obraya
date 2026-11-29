'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, MapPin, Package, RotateCcw, ShoppingBag, Star, Truck } from 'lucide-react';
import { clsx } from 'clsx';
import { api, formatARS } from '@/lib/api';
import { addToCart } from '@/lib/cart';
import { getMyReviews, createReview } from '@/lib/marketplace';
import { MarketplaceHeader } from '@/components/marketplace/MarketplaceHeader';
import { BottomTabBar } from '@/components/nav/BottomTabBar';
import { OrderStatusStepper } from '@/components/order/OrderStatusStepper';
import { DELIVERY_FAILURE_LABELS, type Order } from '@obraya/shared';

async function fetchOrder(orderId: string): Promise<Order> {
  return api.get(`/buyer-orders/${orderId}`).then((r) => r.data);
}

export default function OrderDetailPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const { id } = params;

  const { data: order, isLoading, error } = useQuery({
    queryKey: ['order', id],
    queryFn: () => fetchOrder(id),
    // ADR-032: mientras viaja, se actualiza sola (retiro, llegando, entregado).
    refetchInterval: (q) => (q.state.data?.status === 'Despachado' ? 20_000 : false),
  });

  function handleReorder() {
    if (!order) return;
    order.items.forEach((item) => {
      addToCart({
        productId: item.productId,
        variantId: item.variantId ?? null,
        companyId: order.companyId,
        name: item.productName ?? 'Producto',
        price: item.unitPrice,
        quantity: item.quantity,
      });
    });
    router.push('/cart');
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 pb-tabbar">
        <MarketplaceHeader showSearch={false} showBack backHref="/my-orders" title="Pedido" />
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 space-y-4">
          <div className="card-ios h-32 animate-pulse bg-slate-100" />
          <div className="card-ios h-48 animate-pulse bg-slate-100" />
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-slate-50 pb-tabbar">
        <MarketplaceHeader showSearch={false} showBack backHref="/my-orders" title="Pedido" />
        <div className="max-w-lg mx-auto px-6 py-24 text-center">
          <Package size={48} className="mx-auto text-slate-300 mb-4" />
          <h2 className="text-xl font-bold text-slate-800 mb-2">No pudimos cargar este pedido</h2>
          <p className="text-slate-500">Puede que ya no exista o que necesites iniciar sesión de nuevo.</p>
        </div>
        <BottomTabBar />
      </div>
    );
  }

  const itemCount = order.items?.reduce((s, it) => s + it.quantity, 0) ?? 0;

  return (
    <div className="min-h-screen bg-slate-50 pb-tabbar">
      <MarketplaceHeader showSearch={false} showBack backHref="/my-orders" title={`Pedido #${order.orderNumber}`} />

      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        {/* Tracking */}
        <div className="card-ios p-5">
          <div className="flex items-center justify-between mb-4">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Seguimiento</p>
            <span className={`badge-${order.status.toLowerCase()}`}>{order.status}</span>
          </div>
          <OrderStatusStepper status={order.status} pickup={(order as any).fleetType === 'retiro_local'} />
          {order.status === 'Cancelado' && order.rejectionReason && (
            <p className="text-sm text-red-500 mt-4">Motivo: {order.rejectionReason}</p>
          )}
        </div>

        {/* ADR-032: código de entrega y etapa del viaje */}
        {order.status === 'Despachado' && order.fleetType !== 'retiro_local' && <DeliveryTripCard order={order} />}

        {/* ADR-028: retiro en el local */}
        {(order as any).fleetType === 'retiro_local' && (
          <div className="card-ios p-5">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3 flex items-center gap-1.5">
              <MapPin size={14} /> Retiro en el local
            </p>
            {order.status === 'Despachado' && (
              <p className="text-sm font-semibold text-green-600 mb-2">¡Tu pedido está listo para retirar!</p>
            )}
            <p className="font-semibold text-slate-800">{(order as any).pickupInfo?.address ?? 'En el local del vendedor'}</p>
            {(order as any).pickupInfo?.hours && <p className="text-sm text-slate-500">{(order as any).pickupInfo.hours}</p>}
          </div>
        )}

        {/* Delivery address */}
        {order.deliveryAddress && (order as any).fleetType !== 'retiro_local' && (
          <div className="card-ios p-5">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3 flex items-center gap-1.5">
              <MapPin size={14} /> Entrega en
            </p>
            <p className="font-semibold text-slate-800">{order.deliveryAddress.street}</p>
            <p className="text-sm text-slate-500">
              {[order.deliveryAddress.city, order.deliveryAddress.province, order.deliveryAddress.postalCode]
                .filter(Boolean)
                .join(', ')}
            </p>
            {order.deliveryAddress.notes && <p className="text-sm text-slate-400 mt-1">{order.deliveryAddress.notes}</p>}
          </div>
        )}

        {/* Items */}
        <div className="card-ios p-5">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">
            {itemCount} ítem{itemCount !== 1 ? 's' : ''}
          </p>
          <div className="space-y-2">
            {order.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 bg-slate-50 rounded-xl px-3 py-2.5">
                <span className="text-sm text-slate-700 flex-1 line-clamp-2">
                  {item.productName ?? 'Producto'} × {item.quantity}
                </span>
                <span className="text-sm font-bold text-slate-900 shrink-0">{formatARS(item.subtotal)}</span>
              </div>
            ))}
          </div>
          <div className="border-t border-slate-100 mt-4 pt-4 flex items-center justify-between">
            <span className="font-semibold text-slate-800">Total</span>
            <span className="text-xl font-extrabold text-slate-900">{formatARS(order.totalAmount)}</span>
          </div>
          {/* Bug #11: datos de la factura electrónica (AFIP) */}
          {(order as any).afipInvoiceNumber && (
            <p className="text-xs text-slate-500 mt-3">
              Factura {(order as any).afipInvoiceType} N° {(order as any).afipInvoiceNumber}
              {(order as any).afipCae && ` · CAE ${(order as any).afipCae}`}
            </p>
          )}
        </div>

        {/* Calificar pedido (solo si ya fue entregado) */}
        {order.status === 'Entregado' && <div id="calificar" className="scroll-mt-24"><ReviewSection orderId={order.id} /></div>}

        {/* Actions */}
        <div className="flex flex-col gap-3">
          <button
            onClick={handleReorder}
            className="flex items-center justify-center gap-2 w-full py-4 bg-orange-500 text-white rounded-2xl font-bold hover:bg-orange-600 transition-colors btn-ios shadow-sm"
          >
            <RotateCcw size={18} /> Repetir pedido
          </button>
          <a
            href="/marketplace"
            className="flex items-center justify-center gap-2 w-full py-3 text-sm text-slate-500 hover:text-slate-700 font-medium transition-colors"
          >
            <ShoppingBag size={16} /> Seguir comprando
          </a>
        </div>
      </main>
      <BottomTabBar />
    </div>
  );
}

// Calificar un pedido entregado (backlog #6 marketplace-comprador.md, ver ADR-008).
// Un pedido admite una sola reseña: si ya existe, se muestra en modo lectura.
function ReviewSection({ orderId }: { orderId: string }) {
  const queryClient = useQueryClient();
  const [rating, setRating] = React.useState(0);
  const [hoverRating, setHoverRating] = React.useState(0);
  const [comment, setComment] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const { data: myReviews, isLoading } = useQuery({
    queryKey: ['buyer-reviews-mine'],
    queryFn: getMyReviews,
  });

  const existingReview = myReviews?.find((r) => r.orderId === orderId);

  async function handleSubmit() {
    if (rating < 1) {
      setError('Elegí una cantidad de estrellas');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await createReview({ orderId, rating, comment: comment.trim() || undefined });
      await queryClient.invalidateQueries({ queryKey: ['buyer-reviews-mine'] });
    } catch {
      setError('No pudimos guardar tu reseña. Probá de nuevo en unos minutos.');
    } finally {
      setSubmitting(false);
    }
  }

  if (isLoading) return null;

  return (
    <div className="card-ios p-5">
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">
        {existingReview ? 'Tu calificación' : 'Calificá este pedido'}
      </p>
      <div className="flex items-center gap-1 mb-3">
        {Array.from({ length: 5 }).map((_, i) => {
          const value = i + 1;
          const filled = existingReview
            ? value <= existingReview.rating
            : value <= (hoverRating || rating);
          return (
            <button
              key={value}
              type="button"
              disabled={!!existingReview}
              onClick={() => setRating(value)}
              onMouseEnter={() => !existingReview && setHoverRating(value)}
              onMouseLeave={() => !existingReview && setHoverRating(0)}
              className={clsx(!existingReview && 'btn-ios')}
            >
              <Star size={24} className={filled ? 'text-amber-400 fill-amber-400' : 'text-slate-200'} />
            </button>
          );
        })}
      </div>

      {existingReview ? (
        existingReview.comment && <p className="text-sm text-slate-700">{existingReview.comment}</p>
      ) : (
        <>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Contanos cómo fue tu experiencia (opcional)"
            rows={3}
            maxLength={1000}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none"
          />
          {error && <p className="text-sm text-red-500 mt-2">{error}</p>}
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="mt-3 w-full py-3 bg-orange-500 text-white rounded-xl font-bold hover:bg-orange-600 transition-colors btn-ios shadow-sm disabled:opacity-50"
          >
            {submitting ? 'Enviando...' : 'Enviar calificación'}
          </button>
        </>
      )}
    </div>
  );
}

// ADR-032: el comprador ve en qué va el viaje y su código de entrega, que le
// tiene que dictar al repartidor cuando recibe el pedido.
function DeliveryTripCard({ order }: { order: Order }) {
  const time = (d?: Date | string | null) =>
    d ? new Date(d).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  const stage = order.deliveryStage;
  const text =
    stage === 'arriving'
      ? { title: 'El repartidor está llegando', detail: `Avisó a las ${time(order.arrivingAt)}.` }
      : stage === 'picked_up'
        ? { title: 'Tu pedido va en camino', detail: `Salió del local a las ${time(order.pickedUpAt)}.` }
        : stage === 'assigned'
          ? { title: 'Un repartidor tomó tu pedido', detail: 'Lo está por retirar del local.' }
          : stage === 'failed' || stage === 'returned'
            ? {
                title: 'No pudimos entregar tu pedido',
                detail: `${order.deliveryFailure ? DELIVERY_FAILURE_LABELS[order.deliveryFailure.reason] : ''}. Escribile al vendedor para coordinar una nueva entrega.`,
              }
            : { title: 'Buscando repartidor', detail: 'Tu pedido está listo y esperando que lo retiren.' };

  return (
    <div className="card-ios p-5 space-y-4">
      <div className="flex items-start gap-3">
        <Truck size={20} className="text-orange-500 shrink-0 mt-0.5" />
        <div>
          <p className="font-bold text-slate-900">{text.title}</p>
          <p className="text-sm text-slate-500">{text.detail}</p>
        </div>
      </div>
      {order.deliveryCode && stage !== 'failed' && stage !== 'returned' && (
        <div className="rounded-2xl bg-orange-50 border border-orange-200 p-4 text-center">
          <p className="text-xs font-semibold text-orange-700 uppercase tracking-wide flex items-center justify-center gap-1.5">
            <KeyRound size={13} /> Código de entrega
          </p>
          <p className="text-4xl font-extrabold tracking-[0.4em] text-slate-900 mt-1 pl-[0.4em]">{order.deliveryCode}</p>
          <p className="text-xs text-slate-600 mt-2">
            Dáselo al repartidor solo cuando tengas el pedido en tus manos. Si recibe otra persona, pasale el código.
          </p>
        </div>
      )}
    </div>
  );
}
