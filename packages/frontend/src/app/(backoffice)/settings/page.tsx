'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import { api, formatARS } from '@/lib/api';
import { Header } from '@/components/layout/Header';
import { getStoredUser } from '@/lib/auth';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { clsx } from 'clsx';
import { UserPlus, Copy, CheckCheck, Building2, CreditCard, MapPin, Plus, X, Loader2, Trash2 } from 'lucide-react';
import type { DeliveryOption, DeliveryZone, FleetType } from '@obraya/shared';

// Ver ADR-028: una zona puede ofrecer varias opciones a la vez.
const FLEET_TYPES: { value: FleetType; label: string; help: string }[] = [
  { value: 'propia', label: 'Flota propia', help: 'Lo entregan tus repartidores' },
  { value: 'tercerizada', label: 'Tercerizada', help: 'Lo toma un repartidor independiente de ObraYa de esa zona' },
  { value: 'retiro_local', label: 'Retiro en el local', help: 'El comprador lo retira, sin costo de envío' },
];

// Mensaje de error de la API (class-validator devuelve un array).
function apiError(err: any): string {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join('. ');
  return typeof msg === 'string' ? msg : 'No se pudieron guardar las zonas. Revisá los datos.';
}

const ROLES = [
  { value: 'Admin',        label: 'Admin',        desc: 'Acceso completo' },
  { value: 'Vendedor',     label: 'Vendedor',      desc: 'Productos y pedidos' },
  { value: 'Logistica',    label: 'Logística',     desc: 'Despacho y entregas' },
  { value: 'Contabilidad', label: 'Contabilidad',  desc: 'Reportes y facturación' },
];

const ROLE_COLORS: Record<string, string> = {
  Admin:        'bg-blue-50 text-blue-600 border-blue-200',
  Vendedor:     'bg-green-50 text-green-600 border-green-200',
  Logistica:    'bg-purple-50 text-purple-600 border-purple-200',
  Contabilidad: 'bg-yellow-50 text-yellow-700 border-yellow-200',
};

export default function SettingsPage() {
  const qc = useQueryClient();
  const [companyId, setCompanyId] = useState('');
  const [role, setRole] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [inviteToken, setInviteToken] = useState('');
  const [copied, setCopied] = useState(false);

  const [form, setForm] = useState({
    email: '', firstName: '', lastName: '', role: 'Vendedor',
  });

  useEffect(() => {
    const user = getStoredUser();
    if (user) {
      setCompanyId(user.companyId);
      setRole(user.role ?? '');
    }
  }, []);

  const isAdmin = role === 'Admin';

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['company-users', companyId],
    queryFn: () => api.get(`/companies/${companyId}/users`).then((r) => r.data),
    enabled: !!companyId && isAdmin,
  });

  // Ver docs/specs/fase4c-entidad-driver.md: vehículo/patente/disponibilidad
  // de los usuarios con rol Logistica, cruzado por companyUserId con la
  // tabla de arriba (no es una pantalla nueva).
  const { data: drivers = [] } = useQuery({
    queryKey: ['logistics-drivers', companyId],
    queryFn: () => api.get('/logistics/drivers').then((r) => r.data),
    enabled: !!companyId && isAdmin,
  });
  const driverByUserId = new Map<string, any>(drivers.map((d: any) => [d.companyUserId, d]));

  const invite = useMutation({
    mutationFn: (data: typeof form) =>
      api.post(`/companies/${companyId}/users/invite`, data).then((r) => r.data),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['company-users', companyId] });
      setInviteToken(data.inviteToken ?? '');
      setForm({ email: '', firstName: '', lastName: '', role: 'Vendedor' });
    },
  });

  const copyToken = () => {
    const link = `${window.location.origin}/accept-invite?token=${inviteToken}`;
    navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div>
      <Header title="Configuración" />
      <div className="p-6 max-w-3xl space-y-6">

        {/* Usuarios (solo Admin: invitar y ver usuarios es Admin-only en el backend) */}
        {isAdmin && (
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="font-bold text-slate-900">Usuarios de la empresa</h2>
              <p className="text-xs text-slate-500 mt-0.5">Administrá quién tiene acceso al backoffice</p>
            </div>
            <button
              onClick={() => { setShowInvite(!showInvite); setInviteToken(''); }}
              className="btn-primary flex items-center gap-2 text-sm"
            >
              <UserPlus size={15} />
              Invitar usuario
            </button>
          </div>

          {showInvite && (
            <div className="px-5 py-4 bg-orange-50 border-b border-orange-200">
              {inviteToken ? (
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-slate-900">
                    ¡Invitación creada! Compartí este enlace con el nuevo usuario:
                  </p>
                  <div className="flex gap-2">
                    <div className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-600 truncate">
                      {`${typeof window !== 'undefined' ? window.location.origin : ''}/accept-invite?token=${inviteToken}`}
                    </div>
                    <button
                      onClick={copyToken}
                      className="btn-secondary text-sm flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {copied ? <CheckCheck size={14} className="text-green-600" /> : <Copy size={14} />}
                      {copied ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500">
                    El usuario usará este enlace para configurar su contraseña y acceder.
                  </p>
                  <button
                    onClick={() => { setShowInvite(false); setInviteToken(''); }}
                    className="text-sm text-orange-500 hover:text-orange-600 font-medium transition-colors"
                  >
                    Invitar otro usuario
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-slate-900">Datos del nuevo usuario</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Nombre</label>
                      <input className="input w-full text-sm" placeholder="Juan" value={form.firstName}
                        onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Apellido</label>
                      <input className="input w-full text-sm" placeholder="García" value={form.lastName}
                        onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Email</label>
                    <input className="input w-full text-sm" type="email" placeholder="juan@empresa.com" value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Rol</label>
                    <div className="grid grid-cols-2 gap-2">
                      {ROLES.map((r) => (
                        <button
                          key={r.value}
                          type="button"
                          onClick={() => setForm({ ...form, role: r.value })}
                          className={clsx(
                            'flex items-start gap-2 p-2.5 rounded-xl border text-left transition-colors',
                            form.role === r.value
                              ? 'border-orange-400 bg-orange-50'
                              : 'border-slate-200 bg-white hover:bg-slate-50',
                          )}
                        >
                          <div className={clsx(
                            'mt-0.5 w-4 h-4 rounded-full border-2 flex-shrink-0 flex items-center justify-center',
                            form.role === r.value ? 'border-orange-500 bg-orange-500' : 'border-slate-300',
                          )}>
                            {form.role === r.value && <div className="w-1.5 h-1.5 bg-white rounded-full" />}
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-slate-900">{r.label}</p>
                            <p className="text-xs text-slate-500">{r.desc}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={() => setShowInvite(false)} className="btn-secondary text-sm">
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => invite.mutate(form)}
                      disabled={!form.email || !form.firstName || !form.lastName || invite.isPending}
                      className="btn-primary text-sm flex items-center gap-2 disabled:opacity-60"
                    >
                      {invite.isPending ? 'Enviando...' : 'Crear invitación'}
                    </button>
                  </div>
                  {invite.isError && (
                    <p className="text-xs text-red-500">Error al crear la invitación. El email puede ya estar en uso.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {isLoading ? (
            <div className="p-6 text-center text-slate-500 text-sm">Cargando usuarios...</div>
          ) : users.length === 0 ? (
            <div className="p-6 text-center text-slate-500 text-sm">No hay usuarios en esta empresa.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="text-left px-5 py-3 text-xs font-medium text-slate-500 uppercase tracking-wide">Usuario</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-500 uppercase tracking-wide">Rol</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-500 uppercase tracking-wide">Estado</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-500 uppercase tracking-wide">Vehículo</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-500 uppercase tracking-wide">Patente</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-500 uppercase tracking-wide">Disponible</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-500 uppercase tracking-wide">Último acceso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u: any) => {
                  const driver = u.role === 'Logistica' ? driverByUserId.get(u.id) : null;
                  return (
                  <tr key={u.id} className="hover:bg-orange-50/50 transition-colors">
                    <td className="px-5 py-3">
                      <p className="font-semibold text-slate-900">{u.firstName} {u.lastName}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={clsx('inline-flex px-2 py-0.5 rounded-full text-xs font-semibold border', ROLE_COLORS[u.role] ?? 'bg-slate-100 text-slate-600 border-slate-200')}>
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={clsx(
                        'inline-flex px-2 py-0.5 rounded-full text-xs font-semibold border',
                        u.isActive
                          ? 'bg-green-50 text-green-600 border-green-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200',
                      )}>
                        {u.isActive ? 'Activo' : u.inviteToken ? 'Pendiente' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{driver ? (driver.vehicleType ?? '—') : '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 font-mono">{driver ? (driver.licensePlate ?? '—') : '—'}</td>
                    <td className="px-4 py-3">
                      {driver ? (
                        <span className={clsx(
                          'inline-flex px-2 py-0.5 rounded-full text-xs font-semibold border',
                          driver.isAvailable
                            ? 'bg-green-50 text-green-600 border-green-200'
                            : 'bg-slate-100 text-slate-500 border-slate-200',
                        )}>
                          {driver.isAvailable ? 'Sí' : 'No'}
                        </span>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {u.lastLoginAt
                        ? format(new Date(u.lastLoginAt), "d MMM yyyy 'a las' HH:mm", { locale: es })
                        : '—'}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        )}

        <CompanyProfile companyId={companyId} role={role} />
      </div>
    </div>
  );
}

function CompanyProfile({ companyId, role }: { companyId: string; role: string }) {
  const qc = useQueryClient();
  // Datos bancarios/perfil son Admin-only en el backend (PUT /companies/:id).
  // Zonas de entrega las puede configurar Admin o Logistica (PUT
  // /companies/:id/delivery-zones), ver ADR-016.
  const canEditProfile = role === 'Admin';
  const canEditZones = role === 'Admin' || role === 'Logistica';

  const { data: company, isLoading } = useQuery({
    queryKey: ['company', companyId],
    queryFn: () => api.get(`/companies/${companyId}`).then((r) => r.data),
    enabled: !!companyId,
  });

  const [profile, setProfile] = useState({ phone: '', address: '', city: '', province: '' });
  const [banking, setBanking] = useState({ cbu: '', alias: '', bank: '', accountHolder: '' });
  const [zones, setZones] = useState<DeliveryZone[]>([]);

  useEffect(() => {
    if (company) {
      setProfile({ phone: company.phone ?? '', address: company.address ?? '', city: company.city ?? '', province: company.province ?? '' });
      setBanking({ cbu: company.bankingData?.cbu ?? '', alias: company.bankingData?.alias ?? '', bank: company.bankingData?.bank ?? '', accountHolder: company.bankingData?.accountHolder ?? '' });
      setZones(company.deliveryZones ?? []);
    }
  }, [company]);

  const updateProfile = useMutation({
    mutationFn: (data: any) => api.put(`/companies/${companyId}`, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['company', companyId] }),
  });

  const updateZones = useMutation({
    mutationFn: (deliveryZones: DeliveryZone[]) => api.put(`/companies/${companyId}/delivery-zones`, { deliveryZones }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['company', companyId] }),
  });

  const handleSaveProfile = () => {
    updateProfile.mutate({ ...profile, bankingData: banking });
  };

  const [zonesError, setZonesError] = useState<string | null>(null);

  // Validación previa (el backend valida lo mismo): bug #11, una zona sin
  // códigos postales nunca se aplica.
  const handleSaveZones = () => {
    for (const z of zones) {
      const name = z.name.trim() || 'sin nombre';
      if (!z.name.trim()) return setZonesError('Cada zona necesita un nombre.');
      if (!z.zipCodes.length) return setZonesError(`La zona "${name}" no tiene códigos postales.`);
      if (!z.options.length) return setZonesError(`La zona "${name}" no tiene ninguna opción de envío marcada.`);
      const pickup = z.options.find((o) => o.type === 'retiro_local');
      if (pickup && !pickup.pickupAddress?.trim()) {
        return setZonesError(`En la zona "${name}" falta la dirección de retiro.`);
      }
    }
    setZonesError(null);
    updateZones.mutate(zones, { onError: (err) => setZonesError(apiError(err)) });
  };

  const addZone = () => {
    setZones([...zones, {
      id: `zone-${Date.now()}`,
      name: '',
      zipCodes: [],
      options: [{ type: 'propia', shippingCost: 0, promisedHours: 24 }],
    }]);
  };

  const updateZone = (id: string, patch: Partial<DeliveryZone>) => {
    setZones(zones.map((z) => (z.id === id ? { ...z, ...patch } : z)));
  };

  const removeZone = (id: string) => setZones(zones.filter((z) => z.id !== id));

  if (isLoading || !company) return null;

  return (
    <div className="space-y-5">

      {canEditProfile && (
      <>
      {/* Datos empresa */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Building2 size={16} className="text-slate-500" />
          <h2 className="font-bold text-slate-900">Datos de la empresa</h2>
        </div>

        <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-200">
          <div>
            <label className="block text-xs text-slate-600 mb-1">Razón social</label>
            <p className="text-sm font-semibold text-slate-900">{company.razonSocial}</p>
          </div>
          <div>
            <label className="block text-xs text-slate-600 mb-1">CUIT</label>
            <p className="text-sm font-mono text-slate-700">{company.cuit}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Teléfono</label>
            <input className="input w-full text-sm" value={profile.phone}
              onChange={(e) => setProfile({ ...profile, phone: e.target.value })} placeholder="+54 11 1234-5678" />
          </div>
          <div>
            <label className="label">Provincia</label>
            <input className="input w-full text-sm" value={profile.province}
              onChange={(e) => setProfile({ ...profile, province: e.target.value })} placeholder="Buenos Aires" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Ciudad</label>
            <input className="input w-full text-sm" value={profile.city}
              onChange={(e) => setProfile({ ...profile, city: e.target.value })} placeholder="CABA" />
          </div>
          <div>
            <label className="label">Dirección</label>
            <input className="input w-full text-sm" value={profile.address}
              onChange={(e) => setProfile({ ...profile, address: e.target.value })} placeholder="Av. Corrientes 1234" />
          </div>
        </div>
      </div>

      {/* Datos bancarios */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <CreditCard size={16} className="text-slate-500" />
          <h2 className="font-bold text-slate-900">Datos bancarios</h2>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">CBU</label>
            <input className="input w-full text-sm font-mono" value={banking.cbu}
              onChange={(e) => setBanking({ ...banking, cbu: e.target.value })} placeholder="0000000000000000000000" maxLength={22} />
          </div>
          <div>
            <label className="label">Alias</label>
            <input className="input w-full text-sm" value={banking.alias}
              onChange={(e) => setBanking({ ...banking, alias: e.target.value })} placeholder="empresa.banco.alias" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Banco</label>
            <input className="input w-full text-sm" value={banking.bank}
              onChange={(e) => setBanking({ ...banking, bank: e.target.value })} placeholder="Banco Nación" />
          </div>
          <div>
            <label className="label">Titular de la cuenta</label>
            <input className="input w-full text-sm" value={banking.accountHolder}
              onChange={(e) => setBanking({ ...banking, accountHolder: e.target.value })} placeholder="Empresa S.A." />
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button onClick={handleSaveProfile} disabled={updateProfile.isPending} className="btn-primary flex items-center gap-2 disabled:opacity-60">
          {updateProfile.isPending && <Loader2 size={15} className="animate-spin" />}
          {updateProfile.isPending ? 'Guardando...' : updateProfile.isSuccess ? '¡Guardado!' : 'Guardar datos de empresa'}
        </button>
      </div>
      </>
      )}

      {/* Zonas de entrega (Admin o Logistica) */}
      {canEditZones && (
      <>
      <div className="card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MapPin size={16} className="text-slate-500" />
            <h2 className="font-bold text-slate-900">Zonas de entrega</h2>
          </div>
          <button type="button" onClick={addZone} className="btn-secondary text-sm flex items-center gap-1.5">
            <Plus size={14} /> Nueva zona
          </button>
        </div>
        <p className="text-xs text-slate-500">
          Definí zonas por código postal y marcá qué opciones ofrecés en cada una (podés marcar varias). En el checkout el comprador elige entre las opciones de su zona.
        </p>

        {zones.length === 0 && (
          <p className="text-xs text-slate-500 italic">Sin zonas de entrega configuradas.</p>
        )}

        <div className="space-y-3">
          {zones.map((zone) => (
            <ZoneEditor key={zone.id} zone={zone} onChange={(patch) => updateZone(zone.id, patch)} onRemove={() => removeZone(zone.id)} />
          ))}
        </div>
      </div>

      {zonesError && (
        <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-2">{zonesError}</p>
      )}
      <div className="flex justify-end">
        <button onClick={handleSaveZones} disabled={updateZones.isPending} className="btn-primary flex items-center gap-2 disabled:opacity-60">
          {updateZones.isPending && <Loader2 size={15} className="animate-spin" />}
          {updateZones.isPending ? 'Guardando...' : updateZones.isSuccess ? '¡Guardado!' : 'Guardar zonas de entrega'}
        </button>
      </div>
      </>
      )}
    </div>
  );
}

function ZoneEditor({
  zone,
  onChange,
  onRemove,
}: {
  zone: DeliveryZone;
  onChange: (patch: Partial<DeliveryZone>) => void;
  onRemove: () => void;
}) {
  const [newZip, setNewZip] = useState('');

  const addZip = () => {
    const z = newZip.trim().replace(/\D/g, '').slice(0, 8);
    if (z && !zone.zipCodes.includes(z)) onChange({ zipCodes: [...zone.zipCodes, z] });
    setNewZip('');
  };

  const optionOf = (type: FleetType) => zone.options.find((o) => o.type === type);
  const toggleOption = (type: FleetType) => {
    if (optionOf(type)) {
      onChange({ options: zone.options.filter((o) => o.type !== type) });
    } else {
      const fresh: DeliveryOption =
        type === 'retiro_local'
          ? { type, shippingCost: 0, promisedHours: 2, pickupAddress: '', pickupHours: '' }
          : { type, shippingCost: 0, promisedHours: 24 };
      onChange({ options: [...zone.options, fresh] });
    }
  };
  const patchOption = (type: FleetType, patch: Partial<DeliveryOption>) =>
    onChange({ options: zone.options.map((o) => (o.type === type ? { ...o, ...patch } : o)) });

  return (
    <div className="border border-slate-200 rounded-xl p-4 space-y-4 bg-slate-50/50">
      <div className="flex items-start justify-between gap-2">
        <input
          className="input flex-1 text-sm font-semibold"
          placeholder="Nombre de la zona (ej: Almagro)"
          value={zone.name}
          onChange={(e) => onChange({ name: e.target.value })}
        />
        <button type="button" onClick={onRemove} className="text-slate-400 hover:text-red-500 transition-colors p-2" title="Eliminar zona">
          <Trash2 size={15} />
        </button>
      </div>

      <div>
        <label className="label">Códigos postales <span className="text-red-400">*</span></label>
        <div className="flex gap-2">
          <input
            className="input flex-1 text-sm"
            placeholder="Ej: 1173"
            value={newZip}
            onChange={(e) => setNewZip(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addZip(); } }}
          />
          <button type="button" onClick={addZip} className="btn-secondary text-sm flex items-center gap-1.5">
            <Plus size={14} /> Agregar
          </button>
        </div>
        {zone.zipCodes.length > 0 ? (
          <div className="flex flex-wrap gap-2 mt-2">
            {zone.zipCodes.map((z) => (
              <span key={z} className="inline-flex items-center gap-1 bg-white text-slate-700 text-xs font-mono px-2.5 py-1 rounded-full border border-slate-200">
                {z}
                <button type="button" onClick={() => onChange({ zipCodes: zone.zipCodes.filter((x) => x !== z) })} className="text-slate-500 hover:text-red-400 ml-0.5 transition-colors">
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-amber-600 mt-1.5">Sin códigos postales la zona no se aplica a ningún comprador.</p>
        )}
      </div>

      <div className="space-y-2">
        <label className="label mb-0">Opciones de envío en esta zona</label>
        {FLEET_TYPES.map((f) => {
          const opt = optionOf(f.value);
          return (
            <div key={f.value} className={clsx('rounded-xl border p-3', opt ? 'border-orange-200 bg-white' : 'border-slate-200 bg-transparent')}>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" className="mt-0.5 accent-orange-500" checked={!!opt} onChange={() => toggleOption(f.value)} />
                <span>
                  <span className="text-sm font-semibold text-slate-800">{f.label}</span>
                  <span className="block text-xs text-slate-500">{f.help}</span>
                </span>
              </label>
              {opt && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 pl-6">
                  {f.value !== 'retiro_local' && (
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Costo de envío ($)</label>
                      <input
                        type="number" min="0" step="0.01" className="input w-full text-sm"
                        defaultValue={opt.shippingCost ? String(opt.shippingCost / 100) : ''}
                        placeholder="0"
                        onChange={(e) => patchOption(f.value, { shippingCost: Math.round((parseFloat(e.target.value) || 0) * 100) })}
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">
                      {f.value === 'retiro_local' ? 'Listo para retirar en (hs)' : 'Tiempo de entrega (hs)'}
                    </label>
                    <input
                      type="number" min={0} className="input w-full text-sm"
                      value={opt.promisedHours}
                      onChange={(e) => patchOption(f.value, { promisedHours: Number(e.target.value) || 0 })}
                    />
                  </div>
                  {f.value === 'retiro_local' && (
                    <>
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-slate-500 mb-1">Dirección de retiro <span className="text-red-400">*</span></label>
                        <input
                          className="input w-full text-sm"
                          placeholder="Ej: Av. Corrientes 1234, CABA"
                          value={opt.pickupAddress ?? ''}
                          onChange={(e) => patchOption(f.value, { pickupAddress: e.target.value })}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-slate-500 mb-1">Días y horario</label>
                        <input
                          className="input w-full text-sm"
                          placeholder="Ej: Lun a Vie de 8 a 17, Sáb de 8 a 12"
                          value={opt.pickupHours ?? ''}
                          onChange={(e) => patchOption(f.value, { pickupHours: e.target.value })}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
