'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Package, ArrowRight, LogIn, MapPin, CheckCircle2, Weight, X, Wallet, Banknote, ShieldCheck } from 'lucide-react';
import { PlaceSearch } from '@/components/geo/PlaceSearch';
import { api, formatARS } from '@/lib/api';
import { useStoredDelivery, deliveryLogout, VehicleType, VEHICLE_LABELS, capacityLabel } from '@/lib/delivery-auth';
import type { DeliveryVerificationStatus, GeoArea, Order } from '@obraya/shared';

async function fetchAvailable(): Promise<Order[]> {
  return api.get('/delivery-orders/available').then((r) => r.data);
}

async function fetchMine(): Promise<Order[]> {
  return api.get('/delivery-orders/mine').then((r) => r.data);
}

export default function DeliveryOrdersPage() {
  const { delivery, ready } = useStoredDelivery();
  const [tab, setTab] = useState<'available' | 'mine'>('available');
  const queryClient = useQueryClient();

  const availableQuery = useQuery({
    queryKey: ['delivery-orders-available'],
    queryFn: fetchAvailable,
    enabled: !!delivery && tab === 'available',
  });

  const mineQuery = useQuery({
    queryKey: ['delivery-orders-mine'],
    queryFn: fetchMine,
    enabled: !!delivery && tab === 'mine',
  });

  // ADR-028: perfil con vehículo y zonas de trabajo.
  const profileQuery = useQuery({
    queryKey: ['delivery-profile'],
    queryFn: () => api.get('/delivery-profile').then((r) => r.data as DeliveryProfile),
    enabled: !!delivery,
  });

  const claimMutation = useMutation({
    mutationFn: (id: string) => api.post(`/delivery-orders/${id}/claim`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['delivery-orders-available'] });
      queryClient.invalidateQueries({ queryKey: ['delivery-orders-mine'] });
      setTab('mine');
    },
  });

  const deliveredMutation = useMutation({
    mutationFn: (id: string) => api.put(`/delivery-orders/${id}/delivered`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['delivery-orders-mine'] }),
  });

  if (!ready) return <div className="min-h-screen bg-slate-50"><Header /></div>;

  if (!delivery) {
    return (
      <div className="min-h-screen bg-slate-50">
        <Header />
        <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6">
          <LoginPrompt />
        </main>
      </div>
    );
  }

  const query = tab === 'available' ? availableQuery : mineQuery;
  const orders = query.data ?? [];

  return (
    <div className="min-h-screen bg-slate-50">
      <Header delivery={delivery} />

      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6">
        {profileQuery.data?.orderBlockReason && (
          <VerificationBanner status={profileQuery.data.verificationStatus} reason={profileQuery.data.orderBlockReason} />
        )}

        {profileQuery.data && (
          <ZonesPanel
            profile={profileQuery.data}
            onSaved={() => {
              queryClient.invalidateQueries({ queryKey: ['delivery-profile'] });
              queryClient.invalidateQueries({ queryKey: ['delivery-orders-available'] });
            }}
          />
        )}

        {claimMutation.isError && (
          <p className="mb-4 text-sm text-red-600 bg-red-50 rounded-xl px-4 py-2">
            {(claimMutation.error as any)?.response?.data?.message ?? 'No se pudo reclamar el pedido.'}
          </p>
        )}

        <div className="flex gap-2 mb-5">
          <TabButton active={tab === 'available'} onClick={() => setTab('available')}>
            Disponibles
          </TabButton>
          <TabButton active={tab === 'mine'} onClick={() => setTab('mine')}>
            Mis pedidos
          </TabButton>
        </div>

        {query.isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="rounded-2xl p-4 h-24 animate-pulse bg-slate-100" />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <EmptyState tab={tab} noZones={tab === 'available' && !!profileQuery.data && !profileQuery.data.areas?.length && !profileQuery.data.zipCodes.length} />
        ) : (
          <div className="space-y-3">
            {orders.map((order) => (
              <OrderRow
                key={order.id}
                order={order}
                tab={tab}
                onClaim={() => claimMutation.mutate(order.id)}
                onDelivered={() => deliveredMutation.mutate(order.id)}
                claiming={claimMutation.isPending}
                delivering={deliveredMutation.isPending}
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

function Header({ delivery }: { delivery?: { firstName: string } | null }) {
  return (
    <header className="bg-white border-b border-slate-100 px-4 sm:px-6 py-4 flex items-center justify-between">
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 rounded-xl bg-orange-500 flex items-center justify-center">
          <Package size={16} className="text-white" />
        </div>
        <span className="font-extrabold text-slate-900">ObraYa Delivery</span>
      </div>
      {delivery && (
        <div className="flex items-center gap-4">
        <Link href="/delivery/earnings" className="text-sm font-bold text-orange-600 hover:text-orange-700 flex items-center gap-1.5">
          <Wallet size={15} /> Ganancias
        </Link>
        <button
          onClick={() => {
            deliveryLogout();
            window.location.href = '/delivery/login';
          }}
          className="text-sm font-semibold text-slate-400 hover:text-slate-600"
        >
          Salir
        </button>
        </div>
      )}
    </header>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-colors ${
        active ? 'bg-orange-500 text-white' : 'bg-white text-slate-500'
      }`}
    >
      {children}
    </button>
  );
}

function OrderRow({
  order,
  tab,
  onClaim,
  onDelivered,
  claiming,
  delivering,
}: {
  order: Order;
  tab: 'available' | 'mine';
  onClaim: () => void;
  onDelivered: () => void;
  claiming: boolean;
  delivering: boolean;
}) {
  const itemCount = order.items?.reduce((s, it) => s + it.quantity, 0) ?? 0;
  const address = order.deliveryAddress;

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-2">
        <p className="font-bold text-slate-900 text-sm">Pedido #{order.orderNumber}</p>
        <span className="text-xs font-semibold text-orange-600 bg-orange-50 px-2 py-0.5 rounded-full">
          {order.status}
        </span>
      </div>
      {address && (
        <p className="text-xs text-slate-500 flex items-start gap-1.5 mb-2">
          <MapPin size={14} className="shrink-0 mt-0.5" />
          {address.street}, {address.city}
        </p>
      )}
      <p className="text-xs text-slate-400 mb-3 flex items-center gap-1.5">
        {itemCount} ítem{itemCount !== 1 ? 's' : ''} · {formatARS(order.totalAmount)}
        {(order as any).totalWeightKg != null && (
          <>
            {' · '}
            <Weight size={12} />
            {(order as any).weightIncomplete ? 'grande' : `${Number((order as any).totalWeightKg)} kg`}
          </>
        )}
      </p>

      {/* ADR-029: cuánto gana y cuánto efectivo cobra, antes de tomarlo */}
      {order.deliveryPay && (
        <div className="flex flex-wrap gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">
            <Wallet size={14} />
            {order.status === 'Entregado' ? 'Ganaste' : 'Ganás'} {formatARS(order.deliveryPay.earning)}
          </span>
          {order.deliveryPay.cashToCollect > 0 && (
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg">
              <Banknote size={14} />
              {order.status === 'Entregado' ? 'Cobraste' : 'Cobrás'} {formatARS(order.deliveryPay.cashToCollect)} en efectivo
            </span>
          )}
        </div>
      )}

      {tab === 'available' ? (
        <button
          onClick={onClaim}
          disabled={claiming}
          className="w-full py-2.5 bg-orange-500 text-white rounded-xl font-bold text-sm hover:bg-orange-600 disabled:opacity-60 transition-colors"
        >
          {claiming ? 'Reclamando...' : 'Reclamar pedido'}
        </button>
      ) : order.status !== 'Entregado' ? (
        <button
          onClick={onDelivered}
          disabled={delivering}
          className="w-full py-2.5 bg-emerald-500 text-white rounded-xl font-bold text-sm hover:bg-emerald-600 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
        >
          <CheckCircle2 size={16} />
          {delivering ? 'Marcando...' : 'Marcar como entregado'}
        </button>
      ) : null}
    </div>
  );
}

function LoginPrompt() {
  return (
    <div className="text-center py-20">
      <div className="w-24 h-24 bg-orange-50 rounded-full flex items-center justify-center mx-auto mb-6">
        <LogIn size={40} className="text-orange-300" />
      </div>
      <h1 className="text-2xl font-extrabold text-slate-900 mb-3">Ingresá para ver tus pedidos</h1>
      <p className="text-slate-500 mb-8 max-w-xs mx-auto">
        Ingresá con tu cuenta de delivery para ver pedidos disponibles y gestionar tus entregas.
      </p>
      <Link
        href="/delivery/login"
        className="inline-flex items-center gap-2 px-8 py-4 bg-orange-500 text-white rounded-full font-bold hover:bg-orange-600 transition-colors shadow-sm"
      >
        Ingresar <ArrowRight size={18} />
      </Link>
    </div>
  );
}

// ADR-030: sin verificación aprobada no ve ni toma pedidos.
function VerificationBanner({ status, reason }: { status: DeliveryVerificationStatus; reason: string }) {
  const text = {
    pending: { title: 'Verificá tu identidad para tomar pedidos', cta: 'Verificar ahora' },
    in_review: { title: 'Estamos revisando tu documentación', cta: 'Ver estado' },
    rejected: { title: 'Tenés que corregir tu documentación', cta: 'Ver qué corregir' },
    // Aprobado pero con licencia o seguro vencidos.
    approved: { title: reason, cta: 'Actualizar' },
  }[status];
  return (
    <Link
      href="/delivery/verification"
      className="flex items-center gap-3 bg-orange-50 border border-orange-200 rounded-2xl p-4 mb-5 hover:bg-orange-100 transition-colors"
    >
      <ShieldCheck size={22} className="text-orange-500 shrink-0" />
      <div className="flex-1">
        <p className="text-sm font-bold text-slate-900">{text.title}</p>
        <p className="text-xs text-slate-600">
          {status === 'approved' ? 'Mientras tanto no vas a ver pedidos disponibles.' : 'Hasta que ObraYa te apruebe no vas a ver pedidos disponibles.'}
        </p>
      </div>
      <span className="text-sm font-bold text-orange-600 whitespace-nowrap">{text.cta}</span>
    </Link>
  );
}

function EmptyState({ tab, noZones }: { tab: 'available' | 'mine'; noZones?: boolean }) {
  if (noZones) {
    return (
      <div className="text-center py-16">
        <MapPin size={40} className="mx-auto text-orange-300 mb-4" />
        <h1 className="text-xl font-extrabold text-slate-900 mb-2">Elegí tus barrios de trabajo</h1>
        <p className="text-slate-500 max-w-xs mx-auto">Solo te mostramos pedidos de los barrios que elijas arriba.</p>
      </div>
    );
  }
  return (
    <div className="text-center py-20">
      <div className="w-24 h-24 bg-orange-50 rounded-full flex items-center justify-center mx-auto mb-6">
        <Package size={40} className="text-orange-300" />
      </div>
      <h1 className="text-xl font-extrabold text-slate-900 mb-2">
        {tab === 'available' ? 'No hay pedidos disponibles' : 'Todavía no reclamaste pedidos'}
      </h1>
      <p className="text-slate-500 max-w-xs mx-auto">
        {tab === 'available'
          ? 'Volvé a revisar en un rato, aparecen nuevos pedidos todo el tiempo.'
          : 'Reclamá un pedido de la pestaña "Disponibles" para empezar.'}
      </p>
    </div>
  );
}

interface DeliveryProfile {
  vehicleType: VehicleType;
  verificationStatus: DeliveryVerificationStatus;
  orderBlockReason: string | null;
  zipCodes: string[];
  areas: GeoArea[];
}

// ADR-028 (rev. 19/11): el delivery elige sus barrios de trabajo con el
// buscador de Google. Solo ve pedidos de esos barrios que su vehículo puede
// llevar.
function ZonesPanel({ profile, onSaved }: { profile: DeliveryProfile; onSaved: () => void }) {
  const hasZones = profile.areas.length > 0 || profile.zipCodes.length > 0;
  const [editing, setEditing] = useState(!hasZones);
  const [draft, setDraft] = useState<GeoArea[]>(profile.areas);

  const save = useMutation({
    mutationFn: () => api.put('/delivery-profile/zones', { areaPlaceIds: draft.map((a) => a.placeId) }),
    onSuccess: () => {
      setEditing(false);
      onSaved();
    },
  });

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm mb-5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <MapPin size={15} className="text-orange-500" /> Tus barrios de trabajo
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {VEHICLE_LABELS[profile.vehicleType]} · pedidos {capacityLabel(profile.vehicleType)}
          </p>
        </div>
        {!editing && (
          <button onClick={() => { setDraft(profile.areas); setEditing(true); }} className="text-xs font-semibold text-orange-600 hover:text-orange-700">
            Editar
          </button>
        )}
      </div>

      {!editing ? (
        <p className="text-sm text-slate-700">
          {profile.areas.length
            ? profile.areas.map((a) => a.name).join(', ')
            : profile.zipCodes.length
              ? `${profile.zipCodes.length} códigos postales (elegí tus barrios para actualizar)`
              : 'Sin barrios'}
        </p>
      ) : (
        <>
          <PlaceSearch
            kind="area"
            onSelect={(s) => {
              if (draft.some((a) => a.placeId === s.placeId)) return;
              setDraft([...draft, { placeId: s.placeId, name: s.mainText, province: s.secondaryText || null }]);
            }}
          />
          {draft.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {draft.map((a) => (
                <span key={a.placeId} className="inline-flex items-center gap-1 bg-orange-50 text-orange-700 text-sm font-semibold px-3 py-1 rounded-full border border-orange-200">
                  {a.name}
                  <button type="button" onClick={() => setDraft(draft.filter((x) => x.placeId !== a.placeId))} aria-label={`Quitar ${a.name}`}>
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {save.isError && <p className="text-xs text-red-600">No se pudieron guardar los barrios. Probá de nuevo.</p>}
          <div className="flex gap-2">
            {hasZones && (
              <button onClick={() => setEditing(false)} className="flex-1 py-2 rounded-xl text-sm font-bold bg-slate-100 text-slate-600">
                Cancelar
              </button>
            )}
            <button
              onClick={() => save.mutate()}
              disabled={save.isPending || draft.length === 0}
              className="flex-1 py-2 rounded-xl text-sm font-bold bg-orange-500 text-white disabled:opacity-50"
            >
              {save.isPending ? 'Guardando…' : 'Guardar barrios'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
