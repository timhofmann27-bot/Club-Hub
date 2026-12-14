import React, { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { MapPin, Star, ExternalLink } from 'lucide-react';
import ReactDOMServer from 'react-dom/server';

import 'leaflet/dist/leaflet.css';

// Fix for default marker icons in Leaflet with Vite
const favoriteIcon = L.divIcon({
  html: ReactDOMServer.renderToString(
    <div className="relative">
      <MapPin className="h-8 w-8 text-accent" />
      <Star className="absolute -right-1 -top-1 h-4 w-4 fill-text text-text" />
    </div>
  ),
  className: 'custom-map-marker',
  iconSize: [32, 32],
  iconAnchor: [16, 32],
});

function ChangeView({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center, 15);
  }, [map, center]);
  return null;
}

export default function LeafletMap({ coords, location, handleOpenMaps }: { coords: [number, number], location: string, handleOpenMaps: () => void }) {
  return (
    <>
      <MapContainer
        center={coords}
        zoom={13}
        scrollWheelZoom={false}
        style={{ height: '100%', width: '100%', background: 'var(--color-surface)', minHeight: '180px' }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
        <ChangeView center={coords} />
        <Marker position={coords} icon={favoriteIcon}>
          <Popup>
            <div className="flex items-center gap-2 font-sans text-sm font-semibold text-text">
              <Star className="h-4 w-4 fill-accent text-accent" />
              {location}
            </div>
          </Popup>
        </Marker>
      </MapContainer>
      
      <button 
        onClick={handleOpenMaps}
        className="absolute bottom-3 right-3 z-[1000] flex min-h-11 items-center gap-2 rounded-md border border-border-strong bg-surface-elevated px-3 font-display text-xs font-bold uppercase tracking-[0.06em] text-text transition-colors hover:border-accent/50 hover:text-accent"
      >
        <ExternalLink className="w-4 h-4" />
        Karten
      </button>

      <style>{`
        .leaflet-control-container .leaflet-control {
          background: var(--color-surface-muted) !important;
          border: 1px solid var(--color-border-strong) !important;
          border-radius: 8px !important;
          overflow: hidden;
        }
        .leaflet-control-zoom-in, .leaflet-control-zoom-out {
          color: var(--color-text) !important;
          background: var(--color-surface-muted) !important;
          border-bottom: 1px solid var(--color-border) !important;
        }
        .leaflet-popup-content-wrapper {
          background: var(--color-surface-elevated);
          color: var(--color-text);
          border: 1px solid var(--color-border-strong);
          border-radius: var(--radius-md);
          font-family: var(--font-sans);
        }
        .leaflet-popup-tip {
          background: var(--color-surface-elevated);
        }
        .custom-map-marker {
          filter: none;
        }
      `}</style>
    </>
  );
}
