import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { useNavigate } from 'react-router-dom';
import type { Deal, Restaurant } from '../types';
import { isWithinSchedule } from '../lib/timeUtils';

export interface MapVenueItem {
  restaurant: Restaurant;
  deal: Deal;
}

interface NeighborhoodMapProps {
  items: MapVenueItem[];
  selectedRestaurantId?: string | null;
  onSelectRestaurant?: (restaurantId: string) => void;
  heightClass?: string;
  interactive?: boolean;
}

export function NeighborhoodMap({
  items,
  selectedRestaurantId,
  onSelectRestaurant,
  heightClass = 'h-[480px]',
  interactive = true,
}: NeighborhoodMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const navigate = useNavigate();

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] =
      items.length > 0 ? [items[0].restaurant.lat, items[0].restaurant.lng] : [27.7172, 85.324];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: items.length === 1 ? 15 : 7,
      zoomControl: interactive,
      scrollWheelZoom: interactive,
      dragging: interactive,
    });

    // Clean, crisp CartoDB Positron OpenStreetMap tiles (no API key needed)
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current.clear();
    };
  }, [interactive]);

  // Sync markers whenever items or selection change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clear existing markers
    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current.clear();

    if (items.length === 0) return;

    const bounds = L.latLngBounds([]);

    items.forEach(({ restaurant, deal }) => {
      const isSelected = selectedRestaurantId === restaurant.id;
      const openNow = isWithinSchedule(restaurant.openDays, restaurant.openTime, restaurant.closeTime);

      const safeLabel = deal.shortLabel.replace(/[<>&"']/g, '');
      const icon = L.divIcon({
        className: 'tablepass-map-pin',
        html: `
          <div style="
            display:inline-flex;
            align-items:center;
            white-space:nowrap;
            padding:6px 11px;
            border-radius:10px;
            font-family:'DM Sans',sans-serif;
            font-size:12px;
            font-weight:700;
            letter-spacing:-0.01em;
            background:${isSelected ? '#111315' : '#0F766E'};
            color:#FFFFFF;
            border:2px solid #FFFFFF;
            box-shadow:0 6px 14px rgba(17,19,21,0.22);
            transform:translate(-50%,-100%) ${isSelected ? 'scale(1.08)' : 'scale(1)'};
            transition:transform 150ms ease;
          ">
            ${safeLabel}
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([restaurant.lat, restaurant.lng], {
        icon,
        zIndexOffset: isSelected ? 500 : 100,
      }).addTo(map);

      // Build popup DOM safely without raw unsanitized HTML injection
      const popupEl = document.createElement('div');
      popupEl.style.padding = '14px';
      popupEl.style.fontFamily = "'DM Sans', sans-serif";

      const metaEl = document.createElement('div');
      metaEl.style.fontSize = '11px';
      metaEl.style.color = '#5B6168';
      metaEl.style.marginBottom = '4px';
      metaEl.textContent = `${restaurant.cuisine} · ${openNow ? 'Open now' : 'Closed now'}`;

      const nameEl = document.createElement('div');
      nameEl.style.fontFamily = "'Bricolage Grotesque', sans-serif";
      nameEl.style.fontSize = '16px';
      nameEl.style.fontWeight = '700';
      nameEl.style.color = '#111315';
      nameEl.style.marginBottom = '4px';
      nameEl.textContent = restaurant.name;

      const dealEl = document.createElement('div');
      dealEl.style.fontSize = '13px';
      dealEl.style.fontWeight = '600';
      dealEl.style.color = '#0F766E';
      dealEl.style.marginBottom = '10px';
      dealEl.textContent = deal.title;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'View Deal & Redeem';
      btn.style.width = '100%';
      btn.style.padding = '8px 12px';
      btn.style.borderRadius = '10px';
      btn.style.background = '#111315';
      btn.style.color = '#FFFFFF';
      btn.style.fontSize = '12px';
      btn.style.fontWeight = '600';
      btn.style.cursor = 'pointer';
      btn.style.border = 'none';
      btn.onclick = () => {
        navigate(`/deal/${deal.id}`);
      };

      popupEl.appendChild(metaEl);
      popupEl.appendChild(nameEl);
      popupEl.appendChild(dealEl);
      popupEl.appendChild(btn);

      marker.bindPopup(popupEl, { offset: [0, -28] });

      marker.on('click', () => {
        onSelectRestaurant?.(restaurant.id);
      });

      markersRef.current.set(restaurant.id, marker);
      bounds.extend([restaurant.lat, restaurant.lng]);
    });

    if (items.length === 1) {
      map.setView([items[0].restaurant.lat, items[0].restaurant.lng], 15, { animate: false });
    } else {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 14 });
    }
  }, [items, selectedRestaurantId, navigate, onSelectRestaurant]);

  // Smoothly pan to selected restaurant when triggered from list
  useEffect(() => {
    if (!selectedRestaurantId || !mapRef.current) return;
    const marker = markersRef.current.get(selectedRestaurantId);
    if (marker) {
      mapRef.current.panTo(marker.getLatLng(), { animate: true, duration: 0.35 });
    }
  }, [selectedRestaurantId]);

  return (
    <div
      className={`w-full ${heightClass} rounded-2xl overflow-hidden border border-gray-200 bg-gray-100 relative`}
    >
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}
