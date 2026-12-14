import React, { useEffect, useState, lazy, Suspense } from 'react';
import { MapPin, ExternalLink, Loader2 } from 'lucide-react';

// Lazy load the heavy Leaflet components
const LeafletMap = lazy(() => import('./LeafletMap'));

interface MapComponentProps {
  location: string;
  latitude?: number | null;
  longitude?: number | null;
  className?: string;
  height?: string;
}

export default function MapComponent({ location, latitude, longitude, className = '', height = 'h-80' }: MapComponentProps) {
  const [coords, setCoords] = useState<[number, number] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!location) return;

    if (latitude != null && longitude != null) {
      setCoords([latitude, longitude]);
      setLoading(false);
      return;
    }

    // Fallback: If no coords provided, try to geocode
    setLoading(true);
    setError(null);
    fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(location)}`)
      .then(res => res.json())
      .then(data => {
        if (data && data.length > 0) {
          setCoords([parseFloat(data[0].lat), parseFloat(data[0].lon)]);
        } else {
          setError('Standort konnte nicht gefunden werden');
        }
      })
      .catch(() => {
        setError('Fehler beim Laden der Kartendaten');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [location, latitude, longitude]);

  const handleOpenMaps = () => {
    const query = coords ? `${coords[0]},${coords[1]}` : encodeURIComponent(location);
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    
    if (isIOS) {
      window.open(`http://maps.apple.com/?q=${query}`, '_blank');
    } else {
      window.open(`https://www.google.com/maps/search/?api=1&query=${query}`, '_blank');
    }
  };

  if (loading) {
    return (
      <div className={`relative flex w-full ${height} flex-col items-center justify-center rounded-lg border border-border bg-surface-muted animate-pulse ${className}`}>
        <MapPin className="w-8 h-8 text-text-dim mb-4" />
        <span className="bc-label bc-label--plain">Karte wird geladen …</span>
      </div>
    );
  }

  if (error || !coords) {
    return (
      <div className={`relative flex w-full ${height} flex-col items-center justify-center rounded-lg border border-border bg-surface-muted p-4 text-center ${className}`}>
        <MapPin className="w-8 h-8 text-text-dim mb-4" />
        <span className="mb-4 text-sm font-semibold text-text-muted">{error || 'Karte nicht verfügbar'}</span>
        <button
          onClick={handleOpenMaps}
          className="flex min-h-11 items-center gap-2 rounded-md border border-border-strong bg-surface-elevated px-4 font-display text-xs font-bold uppercase tracking-[0.06em] text-text transition-colors hover:border-accent/50 hover:text-accent"
        >
          <ExternalLink className="w-4 h-4" />
          In Google Maps suchen
        </button>
      </div>
    );
  }

  return (
    <div className={`group relative z-0 w-full ${height} overflow-hidden rounded-lg border border-border ${className}`}>
      <Suspense fallback={
        <div className="w-full h-full flex flex-col items-center justify-center bg-surface-muted">
          <Loader2 className="w-6 h-6 text-accent animate-spin mb-3" />
          <span className="bc-label bc-label--plain">Lade Karte …</span>
        </div>
      }>
        <LeafletMap coords={coords} location={location} handleOpenMaps={handleOpenMaps} />
      </Suspense>
    </div>
  );
}
