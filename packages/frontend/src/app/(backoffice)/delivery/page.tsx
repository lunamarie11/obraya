'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, formatARS } from '@/lib/api';
import { getStoredUser } from '@/lib/auth';
import {
  Truck, MapPin, CheckCircle2, Clock, Package,
  ChevronRight, Zap, DollarSign, Navigation, AlertCircle, Bike,
} from 'lucide-react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { clsx } from 'clsx';

// Estado local del flow de entrega (la API solo tiene Despachado → Entregado)
type DeliveryStep = 'available' | 'heading' | 'arrived' | 'picked' | 'delivering' | 'done';

const STEPS: { key: DeliveryStep; label: string; icon: React.ReactNode; cta: string }[] = [
  { key: 'heading',   label: 'Yendo al origen',     icon: <Navigation size={16} />,  cta: 'Llegué al origen' },
  { key: 'arrived',   label: 'En el origen',         icon: <MapPin size={16} />,      cta: 'Tomé el pedido' },
  { key: 'picked',    label: 'Pedido en mano',       icon: <Package size={16} />,     cta: 'Salir a entregar' },
  { key: 'delivering',label: 'En camino al cliente', icon: <Truck size={16} />,       cta: 'Entregué el pedido' },
];

export default function DeliveryPage() {
  const router = useRouter();
  const qc = useQueryClient();

  const [companyId, setCompanyId] = useState<string | null>(null);
  const [deliveryStep, setDeliveryStep] = useState<DeliveryStep>('available');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [showProfile, setShowProfile] = useState(false);

  useEffect(() => {
    const user = getStoredUser();
    if (user) setCompanyId(user.companyId);
  }, []);

  const { data: company } = useQuery({
    queryKey: ['delivery-company', companyId],
    queryFn: () => api.get(`/companies/${companyId}`).then(r => r.data),
    enabled: !!companyId,
  });
  // Ver ADR-017: reemplaza el COMMISSION = 0.08 hardcodeado.
  const commission = (company?.driverCommissionPercent ?? 8) / 100;
  const earn = (cents: number) => Math.round(Number(cents) * commission);

  // Ver docs/specs/fase4c-entidad-driver.md: "En línea" pasó de ser un
  // toggle puramente local a reflejar la disponibilidad real (Driver.isAvailable),
  // que ahora también bloquea POST /orders/:id/claim del lado del backend.
  const { data: profile } = useQuery({
    queryKey: ['driver-profile'],
    queryFn: () => api.get('/logistics/drivers/me').then(r => r.data),
  });
  const isOnline = profile?.isAvailable ?? true;

  const toggleAvailability = useMutation({
    mutationFn: (next: boolean) => api.put('/logistics/drivers/me/availability', { isAvailable: next }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['driver-profile'] }),
  });

  // Disponibles: Despachado y sin repartidor asignado (ver ADR-017).
  const { data: availableData, isLoading } = useQuery({
    queryKey: ['delivery-available'],
    queryFn: () => api.get('/orders', { params: { status: 'Despachado', unassigned: true, limit: 50 } }).then(r => r.data),
    refetchInterval: 30_000,
    enabled: isOnline,
  });

  // Mis pedidos: Despachado y asignados a mí.
  const { data: mineData } = useQuery({
    queryKey: ['delivery-mine'],
    queryFn: () => api.get('/orders', { params: { status: 'Despachado', assignedToMe: true, limit: 50 } }).then(r => r.data),
    refetchInterval: 30_000,
    enabled: isOnline,
  });

  const { data: historyData } = useQuery({
    queryKey: ['delivery-history'],
    queryFn: () => api.get('/orders', { params: { status: 'Entregado', limit: 200 } }).then(r => r.data),
  });

  const claimOrder = useMutation({
    mutationFn: (id: string) => api.post(`/orders/${id}/claim`),
    onSuccess: () => {
      setClaimError(null);
      setDeliveryStep('heading');
      qc.invalidateQueries({ queryKey: ['delivery-available'] });
      qc.invalidateQueries({ queryKey: ['delivery-mine'] });
    },
    onError: (err: any) => {
      setClaimError(err?.response?.data?.message ?? 'Este pedido ya fue tomado por otro repartidor');
      qc.invalidateQueries({ queryKey: ['delivery-available'] });
    },
  });

  const markDelivered = useMutation({
    mutationFn: (id: string) => api.put(`/orders/${id}/status`, { status: 'Entregado' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['delivery-available'] });
      qc.invalidateQueries({ queryKey: ['delivery-mine'] });
      qc.invalidateQueries({ queryKey: ['delivery-history'] });
      setDeliveryStep('available');
    },
  });

  const availableOrders: any[] = availableData?.data ?? [];
  const historyOrders: any[] = historyData?.data ?? [];
  // Ver docs/specs/fase4d-ruteo-optimizado.md: un repartidor puede tener
  // varios pedidos Despachado asignados a la vez. El primero mantiene el
  // timeline cosmético paso a paso; el resto se muestra como lista simple.
  const mineOrders: any[] = mineData?.data ?? [];
  const activeOrder = mineOrders[0] ?? null;
  const extraOrders = mineOrders.slice(1);

  // Si ya tengo un pedido asignado (ej. al recargar la página), arranco el
  // timeline cosmético en "heading" en vez de "available".
  useEffect(() => {
    if (activeOrder && deliveryStep === 'available') setDeliveryStep('heading');
    if (!activeOrder && deliveryStep !== 'available') setDeliveryStep('available');
  }, [activeOrder, deliveryStep]);

  // Ver ADR-018: mientras tengo al menos un pedido activo asignado, reporto
  // mi posición con la Geolocation API del navegador (throttle de ~15s
  // entre envíos). Best-effort: si el permiso se niega o falla, no bloquea
  // el resto del flujo.
  const lastSentAtRef = useRef(0);
  const watchIdRef = useRef<number | null>(null);
  const hasActiveOrder = mineOrders.length > 0;

  useEffect(() => {
    if (!hasActiveOrder || typeof navigator === 'undefined' || !navigator.geolocation) return;

    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        if (now - lastSentAtRef.current < 15_000) return;
        lastSentAtRef.current = now;

        api.put('/logistics/location', {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          recordedAt: new Date(position.timestamp).toISOString(),
        }).catch(() => {});
      },
      () => {
        // Permiso denegado o error de geolocalización: no se manda nada.
      },
      { enableHighAccuracy: true, maximumAge: 10_000 },
    );

    return () => {
      if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    };
  }, [hasActiveOrder]);

  const todayStr = new Date().toDateString();
  const todayDeliveries = historyOrders.filter(o =>
    o.actualDeliveryDate && new Date(o.actualDeliveryDate).toDateString() === todayStr,
  );
  const todayEarnings = todayDeliveries.reduce((s, o) => s + earn(o.totalAmount), 0);
  const weekEarnings = historyOrders.slice(0, 20).reduce((s, o) => s + earn(o.totalAmount), 0);

  function handleStepCta() {
    if (deliveryStep === 'heading')    setDeliveryStep('arrived');
    else if (deliveryStep === 'arrived')    setDeliveryStep('picked');
    else if (deliveryStep === 'picked')     setDeliveryStep('delivering');
    else if (deliveryStep === 'delivering') {
      if (activeOrder) markDelivered.mutate(activeOrder.id);
    }
  }

  function takeOrder(order: any) {
    claimOrder.mutate(order.id);
  }

  // Ver docs/specs/fase4d-ruteo-optimizado.md (Opción B, ADR-022): no
  // geocodificamos ni calculamos la ruta nosotros; armamos un deep link a
  // Google Maps y dejamos que la app/navegador del repartidor resuelva el
  // orden óptimo de las paradas.
  function openRoute(orders: any[]) {
    const addresses = orders
      .map((o) => [o.deliveryAddress?.street, o.deliveryAddress?.city, o.deliveryAddress?.province]
        .filter(Boolean).join(', '))
      .filter(Boolean);
    if (addresses.length < 2) return;

    const destination = addresses[addresses.length - 1];
    const waypoints = addresses.slice(0, -1);

    function buildUrl(origin?: string) {
      const params = new URLSearchParams({ api: '1', destination, travelmode: 'driving' });
      if (waypoints.length) params.set('waypoints', waypoints.join('|'));
      if (origin) params.set('origin', origin);
      return `https://www.google.com/maps/dir/?${params.toString()}`;
    }

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => window.open(buildUrl(`${pos.coords.latitude},${pos.coords.longitude}`), '_blank'),
        () => window.open(buildUrl(), '_blank'),
        { maximumAge: 30_000, timeout: 3_000 },
      );
    } else {
      window.open(buildUrl(), '_blank');
    }
  }

  const currentStepIndex = STEPS.findIndex(s => s.key === deliveryStep);
  const currentStepInfo = STEPS[currentStepIndex];

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="h-14 bg-white border-b border-slate-200 flex items-center justify-between px-5 sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-orange-500 flex items-center justify-center">
            <Truck size={16} className="text-white" />
          </div>
          <span className="font-bold text-slate-900">Mis Entregas</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowProfile(v => !v)}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 transition-colors"
            title="Mi perfil de repartidor"
          >
            <Bike size={16} />
          </button>
          {/* Online toggle: ahora persiste en Driver.isAvailable (ver fase4c-entidad-driver.md) */}
          <button
            onClick={() => toggleAvailability.mutate(!isOnline)}
            disabled={toggleAvailability.isPending}
            className={clsx(
              'flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-bold transition-all disabled:opacity-60',
              isOnline
                ? 'bg-green-50 text-green-600 border border-green-200'
                : 'bg-slate-100 text-slate-500 border border-slate-300',
            )}
          >
            <span className={clsx('w-2 h-2 rounded-full', isOnline ? 'bg-green-500 animate-pulse' : 'bg-slate-400')} />
            {isOnline ? 'En línea' : 'Sin conexión'}
          </button>
        </div>
      </header>

      {showProfile && (
        <div className="max-w-2xl mx-auto p-4 pb-0">
          <DriverProfileForm profile={profile} onSaved={() => setShowProfile(false)} />
        </div>
      )}

      <div className="p-4 space-y-4 max-w-2xl mx-auto">

        {/* Stats bar */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Hoy', value: `${todayDeliveries.length} entregas`, icon: <CheckCircle2 size={15} className="text-green-600" />, bg: 'bg-green-50' },
            { label: 'Ganado hoy', value: formatARS(todayEarnings), icon: <DollarSign size={15} className="text-orange-500" />, bg: 'bg-orange-50' },
            { label: 'Esta semana', value: formatARS(weekEarnings), icon: <Zap size={15} className="text-purple-600" />, bg: 'bg-purple-50' },
          ].map(s => (
            <div key={s.label} className="bg-white border border-slate-200 rounded-2xl p-3 shadow-sm">
              <div className={clsx('w-7 h-7 rounded-xl flex items-center justify-center mb-2', s.bg)}>{s.icon}</div>
              <p className="text-slate-900 font-bold text-sm leading-tight">{s.value}</p>
              <p className="text-slate-500 text-xs mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>

        {claimError && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-center gap-2 text-red-600 text-sm">
            <AlertCircle size={16} />
            {claimError}
          </div>
        )}

        {/* Ver docs/specs/fase4d-ruteo-optimizado.md: con 2+ pedidos asignados,
            delegamos el orden óptimo de las paradas a Google Maps (deep link). */}
        {mineOrders.length >= 2 && (
          <button
            onClick={() => openRoute(mineOrders)}
            className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-sm transition-colors flex items-center justify-center gap-2"
          >
            <Navigation size={16} />
            Abrir ruta en Google Maps ({mineOrders.length} paradas)
          </button>
        )}

        {/* Entrega activa */}
        {activeOrder && (
          <section>
            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 px-1">Entrega activa</h2>
            <div className="bg-orange-50 border border-orange-200 rounded-2xl overflow-hidden">
              {/* Progress steps */}
              <div className="flex items-center justify-between px-5 py-3 border-b border-orange-200">
                {STEPS.map((step, i) => (
                  <div key={step.key} className="flex items-center gap-1.5">
                    <div className={clsx(
                      'w-7 h-7 rounded-full flex items-center justify-center text-xs transition-all',
                      i < currentStepIndex
                        ? 'bg-green-500 text-white'
                        : i === currentStepIndex
                        ? 'bg-orange-500 text-white shadow-lg shadow-orange-500/30'
                        : 'bg-slate-200 text-slate-400',
                    )}>
                      {i < currentStepIndex ? <CheckCircle2 size={14} /> : step.icon}
                    </div>
                    {i < STEPS.length - 1 && (
                      <div className={clsx('h-0.5 w-6', i < currentStepIndex ? 'bg-green-500' : 'bg-slate-300')} />
                    )}
                  </div>
                ))}
              </div>

              <div className="p-4 space-y-3">
                {/* Status label */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-orange-500">{currentStepInfo?.icon}</span>
                    <span className="text-orange-600 font-semibold text-sm">{currentStepInfo?.label}</span>
                  </div>
                  <span className="text-slate-500 text-xs font-mono">{activeOrder.orderNumber}</span>
                </div>

                {/* Addresses */}
                <div className="space-y-2 bg-white border border-slate-200 rounded-xl p-3">
                  <div className="flex items-start gap-2.5">
                    <div className="w-5 h-5 rounded-full bg-orange-100 flex items-center justify-center shrink-0 mt-0.5">
                      <Package size={11} className="text-orange-500" />
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Retirá en</p>
                      <p className="text-sm text-slate-900 font-medium">Ferretería ObraYa Demo</p>
                      <p className="text-xs text-slate-500">Av. Corrientes 1234, CABA</p>
                    </div>
                  </div>
                  <div className="border-l-2 border-dashed border-slate-300 h-4 ml-2.5" />
                  <div className="flex items-start gap-2.5">
                    <div className="w-5 h-5 rounded-full bg-green-100 flex items-center justify-center shrink-0 mt-0.5">
                      <MapPin size={11} className="text-green-600" />
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Entregá en</p>
                      <p className="text-sm text-slate-900 font-medium">{activeOrder.buyerName}</p>
                      <p className="text-xs text-slate-500">{activeOrder.deliveryAddress?.street}, {activeOrder.deliveryAddress?.city}</p>
                    </div>
                  </div>
                </div>

                {/* Items summary */}
                <div className="text-xs text-slate-500">
                  {activeOrder.items?.length} ítem{activeOrder.items?.length !== 1 ? 's' : ''} · {formatARS(activeOrder.totalAmount)}
                  <span className="ml-2 text-green-600 font-semibold">+{formatARS(earn(activeOrder.totalAmount))} para vos</span>
                </div>

                {/* CTA */}
                <button
                  onClick={handleStepCta}
                  disabled={markDelivered.isPending}
                  className="w-full py-3.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-bold rounded-xl transition-colors text-sm"
                >
                  {markDelivered.isPending ? 'Confirmando...' : currentStepInfo?.cta}
                </button>

                {/* Ver detalle */}
                <button
                  onClick={() => router.push(`/delivery/${activeOrder.id}`)}
                  className="w-full py-2.5 text-slate-500 text-xs font-medium hover:text-slate-900 transition-colors flex items-center justify-center gap-1"
                >
                  Ver detalle completo <ChevronRight size={12} />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Otros pedidos asignados (ver docs/specs/fase4d-ruteo-optimizado.md) */}
        {extraOrders.length > 0 && (
          <section>
            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 px-1">
              También asignados a vos ({extraOrders.length})
            </h2>
            <div className="space-y-3">
              {extraOrders.map((order: any) => (
                <AssignedOrderCard
                  key={order.id}
                  order={order}
                  earn={earn}
                  onDeliver={() => markDelivered.mutate(order.id)}
                  delivering={markDelivered.isPending}
                />
              ))}
            </div>
          </section>
        )}

        {/* Sin conexión */}
        {!isOnline && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm">
            <AlertCircle size={32} className="text-slate-400 mx-auto mb-2" />
            <p className="text-slate-700 font-medium">Sin conexión</p>
            <p className="text-slate-500 text-sm mt-1">Activá tu estado para ver pedidos disponibles.</p>
          </div>
        )}

        {/* Pedidos disponibles. Ver docs/specs/fase4d-ruteo-optimizado.md:
            un repartidor puede tomar más de un pedido a la vez, ya no se
            oculta esta sección mientras hay una entrega activa. */}
        {isOnline && (
          <section>
            <div className="flex items-center justify-between mb-2 px-1">
              <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Pedidos disponibles
              </h2>
              {isLoading && <span className="text-xs text-slate-400 animate-pulse">Actualizando...</span>}
            </div>

            {availableOrders.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-sm">
                <Clock size={32} className="text-slate-300 mx-auto mb-3" />
                <p className="text-slate-600 font-medium">Sin pedidos disponibles</p>
                <p className="text-slate-500 text-sm mt-1">Los pedidos nuevos aparecerán acá automáticamente.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {availableOrders.map((order: any) => (
                  <OrderCard key={order.id} order={order} earn={earn} onTake={() => takeOrder(order)} taking={claimOrder.isPending} />
                ))}
              </div>
            )}
          </section>
        )}

      </div>
    </div>
  );
}

function OrderCard({ order, earn, onTake, taking }: { order: any; earn: (cents: number) => number; onTake: () => void; taking: boolean }) {
  const earnings = earn(order.totalAmount);
  const itemCount = order.items?.length ?? 0;
  const createdAt = order.createdAt ? new Date(order.createdAt) : null;

  return (
    <div className="bg-white border border-slate-200 hover:border-orange-300 rounded-2xl overflow-hidden transition-all shadow-sm">
      <div className="p-4">
        <div className="flex items-start justify-between mb-3">
          <div>
            <span className="text-xs font-mono text-slate-500">{order.orderNumber}</span>
            <p className="text-slate-900 font-semibold text-sm mt-0.5">{order.buyerName}</p>
          </div>
          <div className="text-right">
            <p className="text-green-600 font-extrabold text-lg">+{formatARS(earnings)}</p>
            <p className="text-slate-500 text-xs">tu ganancia</p>
          </div>
        </div>

        {/* Addresses */}
        <div className="space-y-2 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-2 h-2 rounded-full bg-orange-500 shrink-0 ml-0.5" />
            <p className="text-xs text-slate-500">Retirá en <span className="text-slate-700 font-medium">Ferretería ObraYa</span></p>
          </div>
          <div className="border-l border-dashed border-slate-300 h-3 ml-1.5" />
          <div className="flex items-center gap-2.5">
            <MapPin size={14} className="text-green-600 shrink-0" />
            <p className="text-xs text-slate-500 truncate">
              {order.deliveryAddress?.street}, <span className="text-slate-700 font-medium">{order.deliveryAddress?.city}</span>
            </p>
          </div>
        </div>

        {/* Meta */}
        <div className="flex items-center justify-between text-xs text-slate-500 mb-3">
          <span>{itemCount} ítem{itemCount !== 1 ? 's' : ''} · {formatARS(order.totalAmount)}</span>
          {createdAt && (
            <span className="flex items-center gap-1">
              <Clock size={11} />
              {format(createdAt, "HH:mm", { locale: es })}
            </span>
          )}
        </div>

        <button
          onClick={onTake}
          disabled={taking}
          className="w-full py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-bold rounded-xl text-sm transition-colors"
        >
          {taking ? 'Tomando...' : 'Tomar pedido'}
        </button>
      </div>
    </div>
  );
}

// Ver docs/specs/fase4d-ruteo-optimizado.md: tarjeta simple (sin timeline
// paso a paso) para los pedidos asignados más allá del primero.
function AssignedOrderCard({ order, earn, onDeliver, delivering }: {
  order: any; earn: (cents: number) => number; onDeliver: () => void; delivering: boolean;
}) {
  const earnings = earn(order.totalAmount);
  const itemCount = order.items?.length ?? 0;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
      <div className="p-4">
        <div className="flex items-start justify-between mb-3">
          <div>
            <span className="text-xs font-mono text-slate-500">{order.orderNumber}</span>
            <p className="text-slate-900 font-semibold text-sm mt-0.5">{order.buyerName}</p>
          </div>
          <div className="text-right">
            <p className="text-green-600 font-extrabold text-lg">+{formatARS(earnings)}</p>
            <p className="text-slate-500 text-xs">tu ganancia</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 mb-3">
          <MapPin size={14} className="text-green-600 shrink-0" />
          <p className="text-xs text-slate-500 truncate">
            {order.deliveryAddress?.street}, <span className="text-slate-700 font-medium">{order.deliveryAddress?.city}</span>
          </p>
        </div>

        <div className="text-xs text-slate-500 mb-3">
          {itemCount} ítem{itemCount !== 1 ? 's' : ''} · {formatARS(order.totalAmount)}
        </div>

        <button
          onClick={onDeliver}
          disabled={delivering}
          className="w-full py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-bold rounded-xl text-sm transition-colors"
        >
          {delivering ? 'Confirmando...' : 'Marcar entregado'}
        </button>
      </div>
    </div>
  );
}

const VEHICLE_TYPES = [
  { value: 'Moto', label: 'Moto' },
  { value: 'Auto', label: 'Auto' },
  { value: 'Camioneta', label: 'Camioneta' },
  { value: 'Camion', label: 'Camión' },
  { value: 'Bicicleta', label: 'Bicicleta' },
  { value: 'APie', label: 'A pie' },
];

// Ver docs/specs/fase4c-entidad-driver.md: vehículo/patente/teléfono del
// repartidor, separado del toggle de disponibilidad (endpoint propio).
function DriverProfileForm({ profile, onSaved }: { profile: any; onSaved: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ vehicleType: '', licensePlate: '', phone: '' });

  useEffect(() => {
    if (profile) {
      setForm({
        vehicleType: profile.vehicleType ?? '',
        licensePlate: profile.licensePlate ?? '',
        phone: profile.phone ?? '',
      });
    }
  }, [profile]);

  const save = useMutation({
    mutationFn: () => api.put('/logistics/drivers/me', {
      ...(form.vehicleType && { vehicleType: form.vehicleType }),
      licensePlate: form.licensePlate || undefined,
      phone: form.phone || undefined,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['driver-profile'] });
      onSaved();
    },
  });

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-sm">
      <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Mi perfil de repartidor</h2>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-600 mb-1">Vehículo</label>
          <select
            className="input w-full text-sm"
            value={form.vehicleType}
            onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}
          >
            <option value="">Sin especificar</option>
            {VEHICLE_TYPES.map((v) => (
              <option key={v.value} value={v.value}>{v.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-600 mb-1">Patente</label>
          <input
            className="input w-full text-sm"
            placeholder="AB123CD"
            value={form.licensePlate}
            onChange={(e) => setForm({ ...form, licensePlate: e.target.value })}
          />
        </div>
      </div>
      <div>
        <label className="block text-xs text-slate-600 mb-1">Teléfono de contacto</label>
        <input
          className="input w-full text-sm"
          placeholder="+54 9 11 1234-5678"
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
        />
      </div>
      <button
        onClick={() => save.mutate()}
        disabled={save.isPending}
        className="w-full py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-bold rounded-xl text-sm transition-colors"
      >
        {save.isPending ? 'Guardando...' : 'Guardar perfil'}
      </button>
    </div>
  );
}
