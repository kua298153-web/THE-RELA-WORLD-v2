import React from 'react';

interface GameTitleProps {
  onStart: () => void;
  hasSave: boolean;
  onContinue: () => void;
}

export const GameTitle: React.FC<GameTitleProps> = ({ onStart, hasSave, onContinue }) => {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-8 sm:p-12 pointer-events-none">
      {/* Subtle bottom-left vignette scrim ensuring crisp WCAG contrast over live 3D valley */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(to top, rgba(9,15,11,0.78) 0%, rgba(9,15,11,0.18) 45%, rgba(9,15,11,0.28) 100%)',
        }}
      />

      {/* Top calm breathing space */}
      <div className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs tracking-widest uppercase text-[#f2ede2]/75 font-mono-tabular">
          <span>Valley Basin</span>
          <span aria-hidden="true">·</span>
          <span>42° N</span>
        </div>
      </div>

      {/* Bottom-left asymmetric lockup over calm negative space */}
      <div className="relative z-10 max-w-xl flex flex-col items-start gap-6">
        <div className="flex flex-col gap-3">
          {/* Bespoke inline SVG Title Crest & Wordmark */}
          <svg
            viewBox="0 0 420 96"
            className="w-72 sm:w-96 md:w-[420px] h-auto"
            role="img"
            aria-label="Verdant Reach"
          >
            <g fill="none" stroke="#e2a44c" strokeWidth="1.6">
              <path d="M2 54 L26 24 L42 42 L56 18 L80 54" strokeLinecap="round" strokeLinejoin="round" />
              <line x1="2" y1="62" x2="80" y2="62" />
              <circle cx="56" cy="10" r="3" fill="#e2a44c" stroke="none" />
            </g>
            <text
              x="98"
              y="46"
              fill="#f6f2e8"
              fontFamily="'Cinzel', Georgia, serif"
              fontWeight="700"
              fontSize="40"
              letterSpacing="3"
            >
              VERDANT
            </text>
            <text
              x="100"
              y="76"
              fill="#e2a44c"
              fontFamily="'Cinzel', Georgia, serif"
              fontWeight="600"
              fontSize="24"
              letterSpacing="11"
            >
              REACH
            </text>
          </svg>
        </div>

        <div className="flex flex-wrap items-center gap-4 pointer-events-auto">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="px-8 py-3.5 bg-[#e2a44c] hover:bg-[#eeb563] text-[#0d1410] font-semibold text-sm tracking-wide rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Explore Valley
          </button>
          {hasSave && (
            <button
              type="button"
              onClick={onContinue}
              className="px-6 py-3.5 bg-[#0e1712]/88 hover:bg-[#18251e] border border-[#f2ede2]/25 text-[#f2ede2] font-medium text-sm rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Continue Save
            </button>
          )}
        </div>

        <p className="text-xs text-[#f2ede2]/75 tracking-wide">
          WASD Move · Drag Look · Space Jump / Glide · T Torch · Q Skip Stone · E Interact · Esc Pause
        </p>
      </div>
    </div>
  );
};
