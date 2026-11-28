'use client';

import React from 'react';
import { Loader2, MapPin, Search } from 'lucide-react';
import { api } from '@/lib/api';

// ADR-028 (rev. 19/11): buscador de direcciones y barrios con Google Places.
// Las búsquedas pasan por nuestro backend (/public/places), que usa la clave
// del servidor: la clave de Google nunca llega al navegador.

export interface PlaceSuggestion {
  placeId: string;
  text: string;
  mainText: string;
  secondaryText: string;
}

export interface GeoPlace {
  placeId: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  street: string | null;
  postalCode: string | null;
  locality: string | null;
  province: string | null;
  areaNames: string[];
}

function newSessionToken(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

export async function getPlaceDetails(placeId: string, session?: string): Promise<GeoPlace> {
  const { data } = await api.get(`/public/places/${encodeURIComponent(placeId)}`, { params: { session } });
  return data;
}

export async function isPlacesEnabled(): Promise<boolean> {
  try {
    const { data } = await api.get('/public/places/status');
    return !!data?.enabled;
  } catch {
    return false;
  }
}

export function PlaceSearch({
  kind,
  placeholder,
  onSelect,
  className,
  autoFocus,
}: {
  kind: 'address' | 'area';
  placeholder?: string;
  // Para direcciones devuelve también el detalle (calle, CP, barrio).
  onSelect: (suggestion: PlaceSuggestion, details?: GeoPlace) => void;
  className?: string;
  autoFocus?: boolean;
}) {
  const [input, setInput] = React.useState('');
  const [items, setItems] = React.useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [active, setActive] = React.useState(-1);
  const session = React.useRef(newSessionToken());
  const reqId = React.useRef(0);

  // Debounce: no llamar a Google en cada tecla.
  React.useEffect(() => {
    const text = input.trim();
    if (text.length < 3) {
      setItems([]);
      return;
    }
    const id = ++reqId.current;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const { data } = await api.get('/public/places/autocomplete', {
          params: { input: text, kind, session: session.current },
        });
        if (id !== reqId.current) return;
        setItems(data ?? []);
        setError(null);
        setOpen(true);
        setActive(-1);
      } catch {
        if (id !== reqId.current) return;
        setItems([]);
        setError('El buscador no está disponible en este momento.');
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [input, kind]);

  const choose = async (s: PlaceSuggestion) => {
    setOpen(false);
    setInput(kind === 'area' ? '' : s.text);
    let details: GeoPlace | undefined;
    if (kind === 'address') {
      try {
        details = await getPlaceDetails(s.placeId, session.current);
      } catch {
        setError('No pudimos completar la dirección. Probá de nuevo.');
        return;
      }
    }
    // Google cobra por sesión de búsqueda: una nueva después de elegir.
    session.current = newSessionToken();
    onSelect(s, details);
  };

  return (
    <div className={`relative ${className ?? ''}`}>
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          className="input w-full pl-9 pr-9"
          placeholder={placeholder ?? (kind === 'area' ? 'Buscá un barrio o localidad' : 'Buscá la dirección (calle y número)')}
          value={input}
          autoFocus={autoFocus}
          onChange={(e) => setInput(e.target.value)}
          onFocus={() => items.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (!open || !items.length) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(items[active]); }
            if (e.key === 'Escape') setOpen(false);
          }}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls="place-search-list"
        />
        {loading && <Loader2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-slate-400" />}
      </div>
      {open && items.length > 0 && (
        <ul id="place-search-list" role="listbox" className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-72 overflow-y-auto">
          {items.map((s, i) => (
            <li key={s.placeId} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(s)}
                className={`w-full text-left px-3 py-2.5 flex items-start gap-2 ${i === active ? 'bg-orange-50' : 'hover:bg-slate-50'}`}
              >
                <MapPin size={14} className="text-slate-400 mt-0.5 shrink-0" />
                <span>
                  <span className="block text-sm font-medium text-slate-800">{s.mainText}</span>
                  {s.secondaryText && <span className="block text-xs text-slate-500">{s.secondaryText}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && !loading && input.trim().length >= 3 && items.length === 0 && !error && (
        <p className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-500">Sin resultados</p>
      )}
      {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
    </div>
  );
}
