import React from 'react';
import {
  Backpack,
  Camera,
  Flame,
  Map as MapIcon,
  Pause,
  Save,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { HudSnapshot } from '../types/world';

interface GameHUDProps {
  hud: HudSnapshot;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onOpenInventory: () => void;
  onOpenMap: () => void;
  onSave: () => void;
  onPause: () => void;
  onToggleTorch: () => void;
  onThrowStone: () => void;
  onInteract: () => void;
  onConsumeAlchemy: () => void;
  onToggleCamera: () => void;
  onMoveInput?: (code: string, down: boolean) => void;
}

function formatHour(hour: number): string {
  const h = Math.floor(hour) % 24;
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function CompassTape({ hud }: { hud: HudSnapshot }) {
  const cardinals = [
    { deg: 0, label: 'N', major: true },
    { deg: 45, label: 'NE' },
    { deg: 90, label: 'E', major: true },
    { deg: 135, label: 'SE' },
    { deg: 180, label: 'S', major: true },
    { deg: 225, label: 'SW' },
    { deg: 270, label: 'W', major: true },
    { deg: 315, label: 'NW' },
  ];
  const fovSpan = 128;

  const projectDelta = (deg: number) => {
    let d = deg - hud.headingDeg;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return d;
  };

  return (
    <div
      className="hidden sm:flex fixed top-4 left-1/2 -translate-x-1/2 w-[340px] h-10 rounded-full border border-[#f2ede2]/20 items-center overflow-hidden pointer-events-none"
      style={{ backgroundColor: 'rgba(11, 18, 14, 0.86)' }}
    >
      <div className="relative w-full h-full">
        {cardinals.map((c) => {
          const delta = projectDelta(c.deg);
          if (Math.abs(delta) > fovSpan * 0.56) return null;
          const pct = 50 + (delta / fovSpan) * 100;
          return (
            <div
              key={c.label}
              className="absolute top-1.5 -translate-x-1/2 font-mono-tabular leading-none"
              style={{ left: `${pct}%` }}
            >
              <span className={c.major ? 'text-[11px] font-semibold text-[#e2a44c]' : 'text-[9px] text-[#f2ede2]/55'}>
                {c.label}
              </span>
            </div>
          );
        })}

        {hud.markers.map((m) => {
          const delta = projectDelta(m.bearingDeg);
          if (Math.abs(delta) > fovSpan * 0.55) return null;
          const pct = 50 + (delta / fovSpan) * 100;
          const color =
            m.kind === 'obelisk' ? (m.lit ? '#ffd166' : '#e07a5f') : m.kind === 'cave' ? '#52e0cf' : '#d6d2c4';
          return (
            <div
              key={m.id}
              className="absolute bottom-1 -translate-x-1/2 flex flex-col items-center leading-none"
              style={{ left: `${pct}%` }}
            >
              <span
                className="w-1.5 h-1.5 rotate-45 block"
                style={{ backgroundColor: color }}
              />
            </div>
          );
        })}
        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-[#e2a44c]/45 -translate-x-1/2" />
      </div>
    </div>
  );
}

function MeterBar({ label, value, color }: { label: string; value: number; color: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="flex items-center gap-1 sm:gap-2">
      <span className="text-[9px] sm:text-[10px] tracking-wider uppercase text-[#f2ede2]/65 w-7 sm:w-9">{label}</span>
      <div className="w-14 sm:w-24 h-1.5 rounded-full bg-[#f2ede2]/15 overflow-hidden">
        <div className="h-full rounded-full transition-[width] duration-150" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <span className="text-[9px] sm:text-[10px] font-mono-tabular text-[#f2ede2]/85 w-5 sm:w-6 text-right">{pct}</span>
    </div>
  );
}

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  onToggleMute,
  onOpenSettings,
  onOpenInventory,
  onOpenMap,
  onSave,
  onPause,
  onToggleTorch,
  onThrowStone,
  onInteract,
  onConsumeAlchemy,
  onToggleCamera,
  onMoveInput,
}) => {
  return (
    <div className="fixed inset-0 z-10 pointer-events-none">
      {/* Low-health peripheral vignette */}
      {hud.vitals.health < 35 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 120px rgba(190, 38, 32, ${(35 - hud.vitals.health) / 55})`,
          }}
        />
      )}

      {/* Top-Left Compact Ranger Vitals Cluster */}
      <div
        className="fixed top-3 left-3 sm:top-4 sm:left-4 rounded-xl border border-[#f2ede2]/15 px-2.5 py-2 sm:px-3.5 sm:py-2.5 flex flex-col gap-1 sm:gap-1.5 max-w-[170px] sm:max-w-none"
        style={{ backgroundColor: 'rgba(11, 18, 14, 0.84)' }}
      >
        <div className="flex items-center gap-1 sm:gap-2 text-[10px] sm:text-xs text-[#f2ede2]/90 font-medium whitespace-nowrap overflow-hidden">
          <span className="truncate max-w-[92px] sm:max-w-none">{hud.biomeName}</span>
          <span aria-hidden="true" className="text-[#f2ede2]/35">·</span>
          <span className="font-mono-tabular text-[#e2a44c]">{formatHour(hud.timeOfDay)}</span>
        </div>
        <MeterBar label="HP" value={hud.vitals.health} color="#d95d4c" />
        <MeterBar label="STM" value={hud.vitals.stamina} color="#6bb379" />
        <MeterBar label="TMP" value={hud.vitals.warmth} color="#e2a44c" />
        <div className="flex items-center gap-1.5 sm:gap-2 pt-0.5 text-[9px] sm:text-[11px] font-mono-tabular text-[#f2ede2]/75 whitespace-nowrap">
          <span>Beacons {hud.obelisksLit}/{hud.obelisksTotal}</span>
          {hud.companionName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#78e8d6]">{hud.companionName}</span>
            </>
          )}
        </div>
        {(hud.buffs.featherLeapTimer > 0 || hud.buffs.coldImmunityTimer > 0 || hud.buffs.solarStrideUnlocked) && (
          <div className="flex items-center gap-2 text-[10px] font-mono-tabular text-[#ffd166]">
            {hud.buffs.solarStrideUnlocked && <span>Solar Stride</span>}
            {hud.buffs.featherLeapTimer > 0 && <span>Leap {Math.ceil(hud.buffs.featherLeapTimer)}s</span>}
            {hud.buffs.coldImmunityTimer > 0 && <span>Warmth {Math.ceil(hud.buffs.coldImmunityTimer)}s</span>}
          </div>
        )}
      </div>

      {/* Top-Center 360° Horizon Azimuth Compass Tape */}
      <CompassTape hud={hud} />

      {/* Top-Right Compact Utility Icon Buttons */}
      <div className="fixed top-3 right-3 sm:top-4 sm:right-4 flex items-center gap-1 sm:gap-1.5 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          aria-label="Open inventory and crafting"
          onClick={(e) => { e.currentTarget.blur(); onOpenInventory(); }}
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-[#f2ede2]/18 flex items-center justify-center text-[#f2ede2] hover:bg-[#1a2820] cursor-pointer"
          style={{ backgroundColor: 'rgba(11, 18, 14, 0.84)' }}
        >
          <Backpack className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Open world map and chronicle"
          onClick={(e) => { e.currentTarget.blur(); onOpenMap(); }}
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-[#f2ede2]/18 flex items-center justify-center text-[#f2ede2] hover:bg-[#1a2820] cursor-pointer"
          style={{ backgroundColor: 'rgba(11, 18, 14, 0.84)' }}
        >
          <MapIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label={hud.settings.muted ? 'Unmute audio' : 'Mute audio'}
          onClick={(e) => { e.currentTarget.blur(); onToggleMute(); }}
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-[#f2ede2]/18 flex items-center justify-center text-[#f2ede2] hover:bg-[#1a2820] cursor-pointer"
          style={{ backgroundColor: 'rgba(11, 18, 14, 0.84)' }}
        >
          {hud.settings.muted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Save expedition"
          onClick={(e) => { e.currentTarget.blur(); onSave(); }}
          className="hidden sm:flex w-9 h-9 rounded-lg border border-[#f2ede2]/18 items-center justify-center text-[#f2ede2] hover:bg-[#1a2820] cursor-pointer"
          style={{ backgroundColor: 'rgba(11, 18, 14, 0.84)' }}
        >
          <Save className="w-4 h-4" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Graphics and world settings"
          onClick={(e) => { e.currentTarget.blur(); onOpenSettings(); }}
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-[#f2ede2]/18 flex items-center justify-center text-[#f2ede2] hover:bg-[#1a2820] cursor-pointer"
          style={{ backgroundColor: 'rgba(11, 18, 14, 0.84)' }}
        >
          <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Pause game"
          onClick={(e) => { e.currentTarget.blur(); onPause(); }}
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-[#f2ede2]/18 flex items-center justify-center text-[#f2ede2] hover:bg-[#1a2820] cursor-pointer"
          style={{ backgroundColor: 'rgba(11, 18, 14, 0.84)' }}
        >
          <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </button>
      </div>

      {/* Subtle status notification toast — kept clear of top HUD & mobile touch D-pad */}
      {hud.statusMessage && (
        <div
          className="fixed bottom-40 sm:bottom-16 left-1/2 -translate-x-1/2 max-w-[calc(100vw-2rem)] sm:max-w-md px-4 py-1.5 rounded-lg border border-[#e2a44c]/35 text-xs text-[#f6f2e8] font-medium text-center leading-snug"
          style={{ backgroundColor: 'rgba(13, 21, 16, 0.92)' }}
        >
          {hud.statusMessage}
        </div>
      )}

      {/* Living NPC Dialogue Banner */}
      {hud.npcDialogue && (
        <div
          className="fixed bottom-40 sm:bottom-20 left-1/2 -translate-x-1/2 max-w-md w-[90vw] px-4 py-3 rounded-xl border border-[#e2a44c]/35 text-left"
          style={{ backgroundColor: 'rgba(11, 18, 14, 0.92)' }}
        >
          <div className="flex items-center gap-2 text-xs text-[#e2a44c] font-semibold mb-1">
            <span>{hud.npcDialogue.speaker}</span>
            <span aria-hidden="true" className="text-[#f2ede2]/35">·</span>
            <span className="capitalize text-[#f2ede2]/65 font-normal">{hud.npcDialogue.role}</span>
          </div>
          <p className="text-xs leading-relaxed text-[#f2ede2]/90">{hud.npcDialogue.text}</p>
        </div>
      )}

      {/* Contextual Interact Prompt */}
      {hud.interactPrompt && (
        <div className="fixed bottom-20 right-4 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => { e.currentTarget.blur(); onInteract(); }}
            className="px-4 py-2 rounded-lg border border-[#e2a44c] text-xs font-semibold text-[#0d1410] bg-[#e2a44c] hover:bg-[#eeb563] cursor-pointer whitespace-nowrap"
          >
            [E] {hud.interactPrompt}
          </button>
        </div>
      )}

      {/* Bottom-Center Compact Action Quick-Belt */}
      <div
        className="fixed bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#f2ede2]/15 pointer-events-auto"
        style={{ backgroundColor: 'rgba(11, 18, 14, 0.86)' }}
      >
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => { e.currentTarget.blur(); onToggleTorch(); }}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            hud.torchActive ? 'bg-[#e2a44c] text-[#0d1410]' : 'text-[#f2ede2]/85 hover:bg-[#1a2820]'
          }`}
        >
          <Flame className="w-3.5 h-3.5" />
          <span>[T] Torch</span>
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => { e.currentTarget.blur(); onThrowStone(); }}
          className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#f2ede2]/85 hover:bg-[#1a2820] cursor-pointer font-mono-tabular whitespace-nowrap"
        >
          [Q] Stone · {hud.inventory.stones}
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => { e.currentTarget.blur(); onConsumeAlchemy(); }}
          className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#f2ede2]/85 hover:bg-[#1a2820] cursor-pointer font-mono-tabular whitespace-nowrap"
        >
          [F] Ration · {hud.inventory.berries + hud.inventory.mushrooms + hud.inventory.herbs}
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => { e.currentTarget.blur(); onToggleCamera(); }}
          className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#f2ede2]/85 hover:bg-[#1a2820] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          aria-label="Toggle camera perspective"
        >
          <Camera className="w-3.5 h-3.5" />
          <span>{hud.cameraMode === 'third' ? '3rd' : '1st'}</span>
        </button>
      </div>

      {/* Compact Mobile Touch Movement Pad (only visible on small screens) */}
      {onMoveInput && (
        <div className="sm:hidden fixed bottom-16 left-3 grid grid-cols-3 gap-1 pointer-events-auto opacity-85">
          <div />
          <button
            type="button"
            aria-label="Move forward"
            onPointerDown={() => onMoveInput('KeyW', true)}
            onPointerUp={() => onMoveInput('KeyW', false)}
            onPointerCancel={() => onMoveInput('KeyW', false)}
            onPointerLeave={() => onMoveInput('KeyW', false)}
            className="w-10 h-10 rounded-lg border border-[#f2ede2]/20 text-xs text-[#f2ede2] font-bold"
            style={{ backgroundColor: 'rgba(11, 18, 14, 0.82)' }}
          >
            ▲
          </button>
          <div />
          <button
            type="button"
            aria-label="Move left"
            onPointerDown={() => onMoveInput('KeyA', true)}
            onPointerUp={() => onMoveInput('KeyA', false)}
            onPointerCancel={() => onMoveInput('KeyA', false)}
            onPointerLeave={() => onMoveInput('KeyA', false)}
            className="w-10 h-10 rounded-lg border border-[#f2ede2]/20 text-xs text-[#f2ede2] font-bold"
            style={{ backgroundColor: 'rgba(11, 18, 14, 0.82)' }}
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Move backward"
            onPointerDown={() => onMoveInput('KeyS', true)}
            onPointerUp={() => onMoveInput('KeyS', false)}
            onPointerCancel={() => onMoveInput('KeyS', false)}
            onPointerLeave={() => onMoveInput('KeyS', false)}
            className="w-10 h-10 rounded-lg border border-[#f2ede2]/20 text-xs text-[#f2ede2] font-bold"
            style={{ backgroundColor: 'rgba(11, 18, 14, 0.82)' }}
          >
            ▼
          </button>
          <button
            type="button"
            aria-label="Move right"
            onPointerDown={() => onMoveInput('KeyD', true)}
            onPointerUp={() => onMoveInput('KeyD', false)}
            onPointerCancel={() => onMoveInput('KeyD', false)}
            onPointerLeave={() => onMoveInput('KeyD', false)}
            className="w-10 h-10 rounded-lg border border-[#f2ede2]/20 text-xs text-[#f2ede2] font-bold"
            style={{ backgroundColor: 'rgba(11, 18, 14, 0.82)' }}
          >
            ▶
          </button>
        </div>
      )}
    </div>
  );
};
