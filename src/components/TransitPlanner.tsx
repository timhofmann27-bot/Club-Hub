import { createPortal } from 'react-dom';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Train, Bus, TramFront as Tram, Footprints as Walk,
  MapPin, Clock, ArrowRight, X, Loader2, Navigation,
  AlertCircle, Search, ExternalLink, Share, Sun, CloudRain
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { format, parseISO, addHours } from 'date-fns';
import { fetchTransitConnections } from '../services/transitService';
import { processConnections, EnrichedConnection } from '../services/transitIntelligence';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  destination: string;
  destinationName: string;
  eventStartTime?: string;
}

export default function TransitPlanner({ isOpen, onClose, destination, destinationName, eventStartTime }: Props) {
  const [startPoint, setStartPoint] = useState('');
  const [useCurrentLocation, setUseCurrentLocation] = useState(true);
  const [departureTime, setDepartureTime] = useState('');
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [tripMode, setTripMode] = useState<'outbound' | 'return'>('outbound');
  const [weather, setWeather] = useState<{ temperature: number; weathercode: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [connections, setConnections] = useState<EnrichedConnection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const googleMapsUrl = useMemo(() => {
    const base = 'https://www.google.com/maps/dir/?api=1';
    const dest = `&destination=${encodeURIComponent(destination)}`;
    const mode = '&travelmode=transit';
    const orig = startPoint ? `&origin=${encodeURIComponent(startPoint)}` : '';
    return `${base}${dest}${orig}${mode}`;
  }, [destination, startPoint]);

  useEffect(() => {
    if (!isOpen) return;
    if (useCurrentLocation && !startPoint) {
      setLoading(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => setStartPoint(pos.coords.latitude + ',' + pos.coords.longitude),
        () => { setUseCurrentLocation(false); setLoading(false); },
        { timeout: 8000 }
      );
    }
  }, [isOpen]);

  // Weather
  useEffect(() => {
    if (!isOpen || !destination) return;
    const fetchWeather = async () => {
      try {
        const parts = destination.split(',');
        const city = parts[parts.length - 1].replace(/[0-9]/g, '').trim() || destinationName;
        const geo = await (await fetch('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(city)+'&count=1&language=de')).json();
        if (!geo.results?.[0]) return;
        const { latitude, longitude, timezone } = geo.results[0];
        const wx = await (await fetch('https://api.open-meteo.com/v1/forecast?latitude='+latitude+'&longitude='+longitude+'&current_weather=true&timezone='+(timezone||'Europe/Berlin'))).json();
        if (wx.current_weather) setWeather(wx.current_weather);
      } catch {}
    };
    fetchWeather();
  }, [isOpen, destination, destinationName]);

  const getIcon = useMemo(() => (mode: string) => {
    if (mode==='train'||mode==='suburban'||mode==='subway') return <Train className="w-3.5 h-3.5" />;
    if (mode==='tram') return <Tram className="w-3.5 h-3.5" />;
    if (mode==='walk') return <Walk className="w-3.5 h-3.5" />;
    return <Bus className="w-3.5 h-3.5" />;
  }, []);

  const findRoutes = useCallback(async (start: string, mode: 'outbound'|'return' = tripMode) => {
    if (!destination) { setError('Kein Ziel'); return; }
    setLoading(true); setError(null); setHasSearched(true);
    let searchDate: string|undefined, isArr = false;
    if (departureTime) { searchDate = departureTime; }
    else if (eventStartTime && mode === 'outbound') { searchDate = eventStartTime; isArr = true; }
    else if (eventStartTime) { searchDate = addHours(parseISO(eventStartTime), 3).toISOString(); }
    const from = mode === 'outbound' ? start : destination;
    const to = mode === 'outbound' ? destination : start;
    try {
      const routes = await fetchTransitConnections(from, to, searchDate, isArr);
      if (!routes.length) { setError('Keine Verbindung'); setLoading(false); return; }
      if (eventStartTime && mode === 'outbound') {
        const result = await processConnections(
          { location: destinationName, startTime: eventStartTime, type: 'party' },
          { from: start, preferences: { priority: 'balanced' } }, routes
        );
        setConnections(result.connections);
      } else {
        setConnections(routes.slice(0,5).map(r => ({
          ...r, recommendationScore: 50, urgency: 'safe' as const,
          confidence: 'medium' as const, tags: [], summary: ''
        })));
      }
    } catch { setError('Fehler bei Routensuche'); }
    finally { setLoading(false); }
  }, [destination, destinationName, eventStartTime, departureTime, tripMode]);

  const handleSearch = (e: React.FormEvent) => { e.preventDefault(); if (startPoint) findRoutes(startPoint); };

  // Portal an <body> (sonst malt das Dock über das Panel) + Escape schließt.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="transit-title">
          <motion.div initial={{ opacity:0 }} animate={{ opacity:1 }} exit={{ opacity:0 }}
            onClick={onClose} className="absolute inset-0 bg-black/80" />
          <motion.div initial={{ y:'100%' }} animate={{ y:0 }} exit={{ y:'100%' }}
            transition={{ type:'spring', damping:30, stiffness:300 }}
            drag="y"
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.75 }}
            onDragEnd={(e, info) => {
              if (info.velocity.y > 350 || info.offset.y > 150) {
                onClose();
              }
            }}
            className="relative flex max-h-[90dvh] w-full flex-col rounded-t-xl border-t border-border-strong bg-surface-muted pb-[env(safe-area-inset-bottom)] shadow-overlay sm:max-w-lg sm:rounded-xl sm:border">
            
            {/* Drag Handle Indicator */}
            <div className="mx-auto mt-3 h-1 w-12 shrink-0 rounded-full bg-border sm:hidden" />

            {/* Header */}
            <div className="shrink-0 border-b border-border px-5 pb-3 pt-5 sm:px-7 sm:pt-7">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-md border border-border bg-surface-elevated">
                    <Train className="h-4 w-4 text-accent" />
                  </div>
                  <div>
                    <h2 id="transit-title" className="font-display text-lg font-bold text-text">Anreise planen</h2>
                    <p className="text-micro font-bold uppercase tracking-widest text-text-dim">Nahverkehr</p>
                  </div>
                  {weather && (
                    <div className="flex min-h-11 items-center gap-1 rounded-md border border-border bg-surface-elevated px-2">
                      {weather.weathercode <= 3 ? <Sun className="h-3 w-3 text-warning" /> : <CloudRain className="h-3 w-3 text-info" />}
                      <span className="text-xs font-bold text-text">{Math.round(weather.temperature)}°</span>
                    </div>
                  )}
                </div>
                <button onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-md bg-surface-elevated text-text-dim hover:text-text active:scale-90" aria-label="Routenplaner schließen">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex gap-1.5 rounded-md border border-border bg-surface-muted p-1">
                <button onClick={() => setTripMode('outbound')}
                  className={'min-h-11 flex-1 rounded-sm py-2 text-micro font-black uppercase tracking-widest transition-all '+ (tripMode==='outbound'?'bg-accent/15 text-accent':'text-text-dim')}>
                  <ArrowRight className="w-3 h-3 inline mr-1" /> Hin
                </button>
                <button onClick={() => setTripMode('return')}
                  className={'min-h-11 flex-1 rounded-sm py-2 text-micro font-black uppercase tracking-widest transition-all '+ (tripMode==='return'?'bg-accent/15 text-accent':'text-text-dim')}>
                  <ArrowRight className="w-3 h-3 inline mr-1 rotate-180" /> Rück
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-7 space-y-4 pb-6">

              {/* Ziel */}
              <div className="flex items-center gap-3 rounded-md border border-border bg-surface-muted p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/10">
                  <MapPin className="h-3.5 w-3.5 text-accent" />
                </span>
                <p className="truncate text-sm font-bold text-text">{destinationName}</p>
              </div>

              {/* Suche */}
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <input type="text"
                    placeholder={tripMode==='outbound'?'Startort...':'Zielort...'}
                    value={startPoint} onChange={e => { setStartPoint(e.target.value); setUseCurrentLocation(false); }}
                    className="h-11 w-full rounded-md border border-border bg-surface-elevated pl-10 pr-3 text-base text-text outline-none placeholder:text-text-dim/45 focus:border-accent/40" />
                  <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim" />
                </div>
                <button type="submit" className="h-11 shrink-0 rounded-md bg-accent px-5 text-sm font-bold text-accent-foreground hover:bg-accent-hover active:scale-95">
                  Los
                </button>
              </form>

              {/* Quick actions row */}
              <div className="flex gap-2 flex-wrap">
                <button onClick={() => {
                  navigator.geolocation.getCurrentPosition(
                    p => findRoutes(p.coords.latitude+','+p.coords.longitude),
                    () => toast.error('Standort nicht verfügbar'), {timeout:8000}
                  );
                }} className="flex min-h-11 items-center gap-1.5 rounded-md border border-accent/20 bg-accent/10 px-2.5 py-1.5 text-micro font-black uppercase tracking-widest text-accent active:scale-95">
                  <Navigation className="w-3 h-3" /> Live
                </button>
                <button onClick={() => setShowTimePicker(!showTimePicker)}
                  className={'flex min-h-11 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-micro font-black uppercase tracking-widest active:scale-95 '+
                    (departureTime?'bg-accent/10 border-accent/20 text-accent':'bg-surface-elevated border-border text-text-dim')}>
                  <Clock className="w-3 h-3" /> {departureTime?format(parseISO(departureTime),'dd.MM HH:mm'):'Zeit'}
                </button>
              </div>

              {showTimePicker && (
                <div className="flex gap-2">
                  <input type="datetime-local" value={departureTime}
                    onChange={e => { setDepartureTime(e.target.value); findRoutes(startPoint); }}
                    className="min-h-11 flex-1 rounded-md border border-border bg-surface-elevated px-3 py-2.5 text-base text-text outline-none [color-scheme:dark]" />
                  {departureTime && <button onClick={() => { setDepartureTime(''); findRoutes(startPoint); }}
                    className="min-h-11 rounded-md border border-border bg-surface-elevated px-3 py-2 text-micro font-black text-text-dim">Jetzt</button>}
                </div>
              )}

              {/* Google Maps Premium Nav Card */}
              <div className="space-y-2.5 rounded-md border border-border bg-surface-muted p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-accent/10">
                      <Navigation className="h-3.5 w-3.5 text-accent" />
                    </div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-text">Direkte Navigation</h3>
                  </div>
                  <span className="rounded bg-success/10 px-1.5 py-0.5 text-micro font-black uppercase text-success">Zuverlässig</span>
                </div>
                <p className="text-micro font-medium leading-relaxed text-text-dim">
                  Startet die Routenführung direkt in Google Maps – inklusive Live-GPS, Echtzeit-Fahrplänen und Fußgängerführung.
                </p>
                <a href={googleMapsUrl}
                  target="_blank" rel="noopener noreferrer"
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-accent py-3 text-micro font-black uppercase tracking-widest text-accent-foreground transition-all hover:bg-accent-hover active:scale-[0.98]">
                  <ExternalLink className="w-3.5 h-3.5" />
                  Google Maps Starten
                </a>
              </div>

              {/* Loading */}
              {loading && (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="h-6 w-6 animate-spin text-text-dim" />
                </div>
              )}

              {/* Error */}
              {error && !loading && (
                <div className="space-y-2 rounded-md border border-danger/20 bg-danger/5 p-4 text-center">
                  <AlertCircle className="mx-auto h-6 w-6 text-danger" />
                  <div>
                    <p className="text-xs font-bold text-text-muted">{error}</p>
                    <p className="mt-1 text-micro leading-relaxed text-text-dim">
                      Der Nahverkehrs-Fahrplandienst ist offline oder überlastet. Bitte nutze den Google Maps Routenplaner oben für eine reibungslose Navigation.
                    </p>
                  </div>
                </div>
              )}

              {/* Connections */}
              {connections.length > 0 && !loading && (
                <div className="space-y-2">
                  <p className="pt-2 text-center text-micro font-black uppercase tracking-widest text-text-dim">Verbindungen</p>
                  {connections.slice(0,5).map((conn, i) => {
                    const dep = format(parseISO(conn.departure), 'HH:mm');
                    const arr = format(parseISO(conn.arrival), 'HH:mm');
                    return (
                      <div key={conn.id||i}
                        className={'flex items-center gap-3 rounded-md border bg-surface-elevated p-3 transition-all ' +
                          (i===0?'border-accent/30':'border-border')}>
                        <div className="w-10 shrink-0 flex flex-col items-center">
                          <span className="text-sm font-bold leading-none text-text">{dep}</span>
                          <span className="mt-0.5 text-micro leading-none text-text-dim">{arr}</span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 text-micro font-bold uppercase text-text-dim">
                            <span>{conn.duration} Min</span>
                            <span>&middot;</span>
                            <span>{conn.transfers} Umstieg{conn.transfers!==1?'e':''}</span>
                          </div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {conn.legs.slice(0,4).map((l, j) => (
                              <span key={j} className="flex items-center gap-0.5 rounded bg-surface-muted px-1.5 py-0.5 text-micro font-bold uppercase text-text-muted">
                                {getIcon(l.mode)} {l.line||''}
                              </span>
                            ))}
                          </div>
                        </div>
                        <button onClick={() => {
                          const txt = 'Ich fahre um '+dep+' Uhr zu '+destinationName;
                          if (navigator.share) navigator.share({text: txt});
                          else { navigator.clipboard.writeText(txt); toast('Route kopiert'); }
                        }} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-surface-muted text-text-dim hover:text-text" aria-label="Verbindung teilen">
                          <Share className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
