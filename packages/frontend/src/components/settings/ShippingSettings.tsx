'use client';

import React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Loader2, MapPin, Plus, Store, Trash2, Truck, X } from 'lucide-react';
import type { DeliveryOption, FleetType, GeoArea, ShippingConfig } from '@obraya/shared';
import { api } from '@/lib/api';
import { PlaceSearch } from '@/components/geo/PlaceSearch';

// ADR-028 (rev. 19/11): envíos configurados con Google.
// - Dirección del local (buscador de Google).
// - Distancias desde el local: hasta X km, con flota propia y/o repartidor
//   ObraYa, cada uno con costo y tiempo.
// - Retiro en el local, para compradores de ciertos barrios (o todos).

interface RingDraft {
  id: string;
  maxKm: string;
  propia: { on: boolean; cost: string; hours: string };
  tercerizada: { on: boolean; cost: string; hours: string };
}

const toPesos = (cents?: number) => (cents ? String(cents / 100) : '');
const toCents = (v: string) => Math.round((parseFloat(v.replace(',', '.')) || 0) * 100);

function ringFromConfig(r: ShippingConfig['rings'][number]): RingDraft {
  const of = (t: FleetType) => r.options.find((o) => o.type === t);
  const p = of('propia');
  const t = of('tercerizada');
  return {
    id: r.id,
    maxKm: String(r.maxKm),
    propia: { on: !!p, cost: toPesos(p?.shippingCost), hours: String(p?.promisedHours ?? 24) },
    tercerizada: { on: !!t, cost: toPesos(t?.shippingCost), hours: String(t?.promisedHours ?? 24) },
  };
}

function apiError(err: any): string {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join('. ');
  return typeof msg === 'string' ? msg : 'No se pudo guardar. Revisá los datos.';
}

export function ShippingSettings({
  companyId,
  config,
  hasLegacyZones,
}: {
  companyId: string;
  config: ShippingConfig | null | undefined;
  hasLegacyZones: boolean;
}) {
  const qc = useQueryClient();
  const [origin, setOrigin] = React.useState<{ placeId: string; address: string } | null>(
    config?.origin ? { placeId: config.origin.placeId, address: config.origin.address } : null,
  );
  const [rings, setRings] = React.useState<RingDraft[]>(() =>
    config?.rings?.length
      ? config.rings.map(ringFromConfig)
      : [{ id: 'r-5', maxKm: '5', propia: { on: true, cost: '', hours: '24' }, tercerizada: { on: false, cost: '', hours: '24' } }],
  );
  const [pickupOn, setPickupOn] = React.useState(!!config?.pickup?.enabled);
  const [pickupAddress, setPickupAddress] = React.useState(config?.pickup?.address ?? config?.origin?.address ?? '');
  const [pickupHours, setPickupHours] = React.useState(config?.pickup?.hours ?? '');
  const [pickupReady, setPickupReady] = React.useState(String(config?.pickup?.promisedHours ?? 2));
  const [pickupAreas, setPickupAreas] = React.useState<GeoArea[]>(config?.pickup?.areas ?? []);
  const [error, setError] = React.useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) => api.put(`/companies/${companyId}/shipping-config`, body),
    onSuccess: () => {
      setError(null);
      qc.invalidateQueries({ queryKey: ['company', companyId] });
    },
    onError: (err) => setError(apiError(err)),
  });

  const patchRing = (id: string, patch: Partial<RingDraft>) =>
    setRings(rings.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const handleSave = () => {
    const cleanRings = rings
      .filter((r) => r.maxKm.trim())
      .map((r) => {
        const options: DeliveryOption[] = [];
        if (r.propia.on) options.push({ type: 'propia', shippingCost: toCents(r.propia.cost), promisedHours: Number(r.propia.hours) || 0 });
        if (r.tercerizada.on) options.push({ type: 'tercerizada', shippingCost: toCents(r.tercerizada.cost), promisedHours: Number(r.tercerizada.hours) || 0 });
        return { id: r.id, maxKm: parseFloat(r.maxKm.replace(',', '.')), options };
      });
    if (cleanRings.length && !origin) return setError('Elegí la dirección del local para calcular las distancias.');
    const noOpt = cleanRings.find((r) => !r.options.length);
    if (noOpt) return setError(`En "hasta ${noOpt.maxKm} km" marcá al menos una forma de envío.`);
    if (pickupOn && !pickupAddress.trim()) return setError('Falta la dirección de retiro.');
    if (!cleanRings.length && !pickupOn) return setError('Configurá al menos una distancia de envío o el retiro en el local.');
    setError(null);
    save.mutate({
      originPlaceId: origin?.placeId,
      rings: cleanRings,
      pickup: {
        enabled: pickupOn,
        address: pickupAddress.trim(),
        hours: pickupHours.trim() || undefined,
        promisedHours: Number(pickupReady) || 0,
        areaPlaceIds: pickupAreas.map((a) => a.placeId),
      },
    });
  };

  return (
    <div className="space-y-4">
      <div className="card p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Truck size={16} className="text-slate-500" />
          <h2 className="font-bold text-slate-900">Envíos</h2>
        </div>
        {hasLegacyZones && !config?.origin && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Tus zonas anteriores por código postal siguen funcionando hasta que guardes esta configuración.
          </p>
        )}

        {/* Local */}
        <div>
          <label className="label flex items-center gap-1.5"><Store size={14} /> Dirección del local (desde donde salen los envíos)</label>
          {origin ? (
            <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
              <span className="text-sm text-slate-800">{origin.address}</span>
              <button type="button" onClick={() => setOrigin(null)} className="text-xs font-semibold text-orange-600">Cambiar</button>
            </div>
          ) : (
            <PlaceSearch
              kind="address"
              placeholder="Buscá la dirección del local"
              onSelect={(s, d) => {
                setOrigin({ placeId: s.placeId, address: d?.formattedAddress || s.text });
                if (!pickupAddress) setPickupAddress(d?.formattedAddress || s.text);
              }}
            />
          )}
        </div>

        {/* Distancias */}
        <div className="space-y-3">
          <div>
            <p className="label mb-0">Costo y tiempo según la distancia</p>
            <p className="text-xs text-slate-500">Se calcula con Google desde el local hasta la dirección del comprador. Si queda más lejos que la distancia máxima, no se ofrece envío.</p>
          </div>
          {rings.map((r, i) => (
            <div key={r.id} className="border border-slate-200 rounded-xl p-3 space-y-3 bg-slate-50/50">
              <div className="flex items-center gap-2">
                <span className="text-sm text-slate-600">{i === 0 ? 'Hasta' : `Desde ${rings[i - 1].maxKm || '…'} hasta`}</span>
                <input
                  type="number" min="0.5" step="0.5" className="input w-24 text-sm"
                  value={r.maxKm}
                  onChange={(e) => patchRing(r.id, { maxKm: e.target.value })}
                />
                <span className="text-sm text-slate-600">km</span>
                <button type="button" onClick={() => setRings(rings.filter((x) => x.id !== r.id))} className="ml-auto text-slate-400 hover:text-red-500 p-1" title="Quitar">
                  <Trash2 size={15} />
                </button>
              </div>
              {(['propia', 'tercerizada'] as const).map((t) => (
                <div key={t} className={clsx('rounded-lg border p-2.5', r[t].on ? 'border-orange-200 bg-white' : 'border-slate-200')}>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" className="accent-orange-500" checked={r[t].on} onChange={() => patchRing(r.id, { [t]: { ...r[t], on: !r[t].on } } as Partial<RingDraft>)} />
                    <span className="text-sm font-semibold text-slate-800">{t === 'propia' ? 'Flota propia' : 'Repartidor ObraYa'}</span>
                  </label>
                  {r[t].on && (
                    <div className="grid grid-cols-2 gap-2 mt-2 pl-6">
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Costo ($)</label>
                        <input type="number" min="0" step="0.01" className="input w-full text-sm" placeholder="0" value={r[t].cost}
                          onChange={(e) => patchRing(r.id, { [t]: { ...r[t], cost: e.target.value } } as Partial<RingDraft>)} />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Llega en (hs)</label>
                        <input type="number" min="0" className="input w-full text-sm" value={r[t].hours}
                          onChange={(e) => patchRing(r.id, { [t]: { ...r[t], hours: e.target.value } } as Partial<RingDraft>)} />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              const last = parseFloat(rings[rings.length - 1]?.maxKm || '0') || 0;
              setRings([...rings, { id: `r-${Date.now()}`, maxKm: String(last ? last + 5 : 5), propia: { on: false, cost: '', hours: '48' }, tercerizada: { on: true, cost: '', hours: '48' } }]);
            }}
            className="btn-secondary text-sm flex items-center gap-1.5"
          >
            <Plus size={14} /> Agregar distancia
          </button>
        </div>

        {/* Retiro */}
        <div className={clsx('rounded-xl border p-3 space-y-3', pickupOn ? 'border-orange-200' : 'border-slate-200')}>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" className="accent-orange-500" checked={pickupOn} onChange={() => setPickupOn(!pickupOn)} />
            <span className="text-sm font-semibold text-slate-800">Retiro en el local (sin costo)</span>
          </label>
          {pickupOn && (
            <div className="space-y-3 pl-6">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Dirección de retiro</label>
                <input className="input w-full text-sm" value={pickupAddress} onChange={(e) => setPickupAddress(e.target.value)} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Días y horario</label>
                  <input className="input w-full text-sm" placeholder="Lun a Vie 8 a 17" value={pickupHours} onChange={(e) => setPickupHours(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Listo para retirar en (hs)</label>
                  <input type="number" min="0" className="input w-full text-sm" value={pickupReady} onChange={(e) => setPickupReady(e.target.value)} />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1 flex items-center gap-1"><MapPin size={12} /> Barrios donde ofrecés retiro</label>
                <PlaceSearch
                  kind="area"
                  onSelect={(s) => {
                    if (pickupAreas.some((a) => a.placeId === s.placeId)) return;
                    setPickupAreas([...pickupAreas, { placeId: s.placeId, name: s.mainText, province: s.secondaryText || null }]);
                  }}
                />
                {pickupAreas.length ? (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {pickupAreas.map((a) => (
                      <span key={a.placeId} className="inline-flex items-center gap-1 bg-white text-slate-700 text-xs px-2.5 py-1 rounded-full border border-slate-200">
                        {a.name}
                        <button type="button" onClick={() => setPickupAreas(pickupAreas.filter((x) => x.placeId !== a.placeId))} className="text-slate-500 hover:text-red-400">
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 mt-1">Sin barrios elegidos: el retiro se ofrece a cualquier comprador.</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-2">{error}</p>}
      <div className="flex justify-end">
        <button onClick={handleSave} disabled={save.isPending} className="btn-primary flex items-center gap-2 disabled:opacity-60">
          {save.isPending && <Loader2 size={15} className="animate-spin" />}
          {save.isPending ? 'Guardando...' : save.isSuccess ? '¡Guardado!' : 'Guardar envíos'}
        </button>
      </div>
    </div>
  );
}
