import { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';

interface RestaurantArtworkProps {
  imageUrl?: string;
  name: string;
  cuisine: string;
  neighborhood: string;
  accentTheme?: string;
  className?: string;
}

const THEME_PALETTES: Record<string, { bg: string; stroke: string; text: string; sub: string }> = {
  ochre: {
    bg: 'from-[#2A221B] via-[#3A2E23] to-[#231B15]',
    stroke: '#E6B980',
    text: 'text-[#FAF5EE]',
    sub: 'text-[#D6C3A5]',
  },
  sage: {
    bg: 'from-[#1D2B27] via-[#263B35] to-[#17231F]',
    stroke: '#9CD3C2',
    text: 'text-[#F3FAF7]',
    sub: 'text-[#B5D6CB]',
  },
  emerald: {
    bg: 'from-[#142925] via-[#1C3B35] to-[#10211E]',
    stroke: '#7DD3C0',
    text: 'text-[#F1FAF8]',
    sub: 'text-[#A7D8CE]',
  },
  slate: {
    bg: 'from-[#181C20] via-[#252B31] to-[#14171B]',
    stroke: '#CBD5E1',
    text: 'text-white',
    sub: 'text-slate-300',
  },
  amber: {
    bg: 'from-[#2D2118] via-[#402E20] to-[#231912]',
    stroke: '#F3C78A',
    text: 'text-amber-50',
    sub: 'text-amber-200/80',
  },
  rose: {
    bg: 'from-[#2B181D] via-[#3D2229] to-[#211216]',
    stroke: '#F3A6B8',
    text: 'text-rose-50',
    sub: 'text-rose-200/80',
  },
  indigo: {
    bg: 'from-[#1B1F2E] via-[#262C42] to-[#151824]',
    stroke: '#A5B4FC',
    text: 'text-indigo-50',
    sub: 'text-indigo-200/80',
  },
};

export function RestaurantArtwork({
  imageUrl,
  name,
  cuisine,
  neighborhood,
  accentTheme = 'emerald',
  className = '',
}: RestaurantArtworkProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (imageUrl && !imgFailed) {
    return (
      <img
        src={imageUrl}
        alt={`${name} — ${cuisine} dining in ${neighborhood}`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  const palette = THEME_PALETTES[accentTheme] || THEME_PALETTES.emerald;

  return (
    <div
      className={`w-full h-full bg-gradient-to-br ${palette.bg} relative overflow-hidden flex flex-col justify-between p-5 ${className}`}
    >
      {/* Subtle geometric culinary plate motif */}
      <svg
        viewBox="0 0 320 240"
        className="absolute inset-0 w-full h-full opacity-20 pointer-events-none"
        aria-hidden="true"
      >
        <circle cx="250" cy="70" r="88" fill="none" stroke={palette.stroke} strokeWidth="1.2" />
        <circle cx="250" cy="70" r="64" fill="none" stroke={palette.stroke} strokeWidth="0.9" strokeDasharray="4 4" />
        <circle cx="250" cy="70" r="34" fill="none" stroke={palette.stroke} strokeWidth="0.8" />
        <line x1="20" y1="196" x2="300" y2="196" stroke={palette.stroke} strokeWidth="0.7" />
      </svg>

      <div className="relative z-10 flex items-center justify-between">
        <span className={`text-xs font-medium tracking-wide ${palette.sub}`}>
          {cuisine} · {neighborhood}
        </span>
        <UtensilsCrossed className={`w-4 h-4 ${palette.sub}`} />
      </div>

      <div className="relative z-10 space-y-1">
        <div className={`font-display text-2xl font-bold tracking-tight leading-tight ${palette.text}`}>
          {name}
        </div>
        <div className={`text-xs ${palette.sub}`}>Curated Neighborhood Kitchen</div>
      </div>
    </div>
  );
}
