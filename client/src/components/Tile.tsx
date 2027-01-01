import type { OkeyDef, Tile as TileType, TileColor } from '@shared/types';
import { isOkeyTile } from '@shared/rules';
import { Sparkles } from 'lucide-react';

const COLOR_STYLES: Record<TileColor, { text: string; dot: string }> = {
  red: { text: 'text-[#d92d20]', dot: 'bg-[#d92d20]' },
  black: { text: 'text-[#18181b]', dot: 'bg-[#18181b]' },
  blue: { text: 'text-[#1570ef]', dot: 'bg-[#1570ef]' },
  yellow: { text: 'text-[#d97706]', dot: 'bg-[#d97706]' },
};

interface TileProps {
  tile: TileType;
  okeyDef?: OkeyDef | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'rack';
  selected?: boolean;
  highlight?: 'okey' | 'required' | 'islek' | 'none';
  disabled?: boolean;
  className?: string;
  onClick?: () => void;
  title?: string;
}

const SIZE_CLASSES: Record<NonNullable<TileProps['size']>, { box: string; num: string; dot: string; star: string }> = {
  xs: {
    box: 'w-[22px] h-[30px] sm:w-6 sm:h-8 rounded-[4px]',
    num: 'text-[10px] sm:text-[11px] font-extrabold leading-none',
    dot: 'w-1 h-1 sm:w-1.5 sm:h-1.5 mt-0.5',
    star: 'w-2 h-2',
  },
  sm: {
    box: 'w-7 h-10 sm:w-8 sm:h-11 rounded-[5px]',
    num: 'text-[13px] sm:text-[15px] font-extrabold leading-none',
    dot: 'w-1.5 h-1.5 sm:w-2 sm:h-2 mt-0.5 sm:mt-1',
    star: 'w-2.5 h-2.5',
  },
  md: {
    box: 'w-10 h-14 sm:w-11 sm:h-[60px] rounded-[7px]',
    num: 'text-[20px] sm:text-[22px] font-black leading-none',
    dot: 'w-2.5 h-2.5 mt-1',
    star: 'w-3.5 h-3.5',
  },
  lg: {
    box: 'w-12 h-16 rounded-[8px]',
    num: 'text-[24px] font-black leading-none',
    dot: 'w-2.5 h-2.5 mt-1.5',
    star: 'w-4 h-4',
  },
  rack: {
    box: 'w-full h-full max-w-[48px] rounded-[4px] sm:rounded-[6px] md:rounded-[7px]',
    num: 'text-[12px] min-[400px]:text-[13px] sm:text-[18px] md:text-[21px] font-black leading-none tracking-tight',
    dot: 'w-1 h-1 min-[400px]:w-1.5 min-[400px]:h-1.5 sm:w-2 sm:h-2 md:w-2.5 md:h-2.5 mt-[2px] sm:mt-1',
    star: 'w-2 h-2 sm:w-2.5 sm:h-2.5',
  },
};

export function TileView({
  tile,
  okeyDef,
  size = 'md',
  selected = false,
  highlight = 'none',
  disabled = false,
  className = '',
  onClick,
  title,
}: TileProps) {
  const s = SIZE_CLASSES[size];
  const isRealOkey = okeyDef ? isOkeyTile(tile, okeyDef) : false;
  const displayColor = tile.isFakeOkey ? okeyDef?.color ?? 'red' : tile.color;
  const c = COLOR_STYLES[displayColor];

  const ringClass = selected
    ? 'ring-2 ring-amber-400 -translate-y-1.5 sm:-translate-y-2 shadow-[0_10px_20px_rgba(251,191,36,0.35)] z-20'
    : highlight === 'required'
      ? 'ring-2 ring-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.55)]'
      : highlight === 'islek'
        ? 'ring-2 ring-rose-400/90'
        : isRealOkey
          ? 'ring-1 ring-amber-500/80'
          : '';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={[
        'okey-tile relative flex flex-col items-center justify-center select-none transition-all duration-150 shrink-0',
        s.box,
        ringClass,
        onClick && !disabled ? 'cursor-pointer hover:-translate-y-0.5 active:translate-y-0' : 'cursor-default',
        disabled ? 'opacity-60' : '',
        className,
      ].join(' ')}
    >
      {isRealOkey && (
        <span
          className="absolute top-[1px] right-[1px] sm:top-0.5 sm:right-0.5 text-amber-500"
          title="Okey (Joker)"
        >
          <Sparkles className={s.star} strokeWidth={2.6} />
        </span>
      )}

      {tile.isFakeOkey ? (
        <div className="flex flex-col items-center justify-center">
          <span className={`${s.num} ${size === 'rack' ? 'okey-rack-tile-num' : ''} ${c.text}`}>★</span>
          {okeyDef && size !== 'xs' && (
            <span className="text-[7px] sm:text-[8px] font-bold text-stone-500 leading-none mt-[1px] sm:mt-0.5">
              {okeyDef.number}
            </span>
          )}
        </div>
      ) : isRealOkey ? (
        <div className="flex flex-col items-center justify-center">
          <span className={`${s.num} ${size === 'rack' ? 'okey-rack-tile-num' : ''} ${c.text}`}>{tile.number}</span>
          <span className={`${s.dot} ${size === 'rack' ? 'okey-rack-tile-dot' : ''} rounded-full bg-gradient-to-br from-amber-300 to-amber-500 ring-1 ring-amber-600/40`} />
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center">
          <span className={`${s.num} ${size === 'rack' ? 'okey-rack-tile-num' : ''} ${c.text}`}>{tile.number}</span>
          <span className={`${s.dot} ${size === 'rack' ? 'okey-rack-tile-dot' : ''} rounded-full ${c.dot}`} />
        </div>
      )}
    </button>
  );
}
