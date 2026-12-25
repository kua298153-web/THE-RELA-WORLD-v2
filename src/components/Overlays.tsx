import React from 'react';
import { X } from 'lucide-react';
import type {
  GraphicsSettings,
  HudSnapshot,
  QualityPreset,
  SeasonType,
  ShaderDebugMode,
  WeatherType,
} from '../types/world';

interface SettingsDrawerProps {
  hud: HudSnapshot;
  open: boolean;
  onClose: () => void;
  onUpdateSettings: (partial: Partial<GraphicsSettings>) => void;
  onSetWeather: (w: WeatherType) => void;
  onSetSeason: (s: SeasonType) => void;
  onSetTimeOfDay: (h: number) => void;
  onCapture4K?: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  hud,
  open,
  onClose,
  onUpdateSettings,
  onSetWeather,
  onSetSeason,
  onSetTimeOfDay,
  onCapture4K,
}) => {
  if (!open) return null;
  const s = hud.settings;

  const presets: QualityPreset[] = ['low', 'medium', 'high', 'ultra'];
  const weathers: WeatherType[] = ['clear', 'rain', 'storm', 'fog'];
  const seasons: SeasonType[] = ['spring', 'summer', 'autumn', 'winter'];
  const debugModes: ShaderDebugMode[] = ['none', 'normals', 'biomes', 'wireframe'];

  return (
    <div
      role="dialog"
      aria-label="Graphics and world settings"
      className="fixed top-16 right-4 z-30 w-80 max-h-[82vh] overflow-y-auto rounded-2xl border border-[#f2ede2]/20 p-5 flex flex-col gap-4"
      style={{ backgroundColor: 'rgba(11, 18, 14, 0.96)' }}
    >
      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-semibold text-[#f2ede2]">World &amp; Graphics</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className="w-8 h-8 rounded-lg hover:bg-[#1a2820] flex items-center justify-center text-[#f2ede2]/80 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Quality Preset */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-[#f2ede2]/70">Quality Preset</span>
        <div className="grid grid-cols-4 gap-1">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onUpdateSettings({ preset: p })}
              className={`py-1.5 rounded-md text-xs capitalize cursor-pointer ${
                s.preset === p ? 'bg-[#e2a44c] text-[#0d1410] font-semibold' : 'bg-[#16221b] text-[#f2ede2]/80 hover:bg-[#1f3026]'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Rendering Toggles */}
      <div className="flex flex-col gap-2 text-xs text-[#f2ede2]/85">
        <label className="flex items-center justify-between cursor-pointer">
          <span>Directional Shadows</span>
          <input
            type="checkbox"
            checked={s.enableShadows}
            onChange={(e) => onUpdateSettings({ enableShadows: e.target.checked })}
            className="accent-[#e2a44c] w-4 h-4"
          />
        </label>
        <label className="flex items-center justify-between cursor-pointer">
          <span>Post-Processing (Bloom &amp; Grade)</span>
          <input
            type="checkbox"
            checked={s.enablePostProcessing}
            onChange={(e) => onUpdateSettings({ enablePostProcessing: e.target.checked })}
            className="accent-[#e2a44c] w-4 h-4"
          />
        </label>
        <label className="flex items-center justify-between cursor-pointer">
          <span>Screen-Space AO</span>
          <input
            type="checkbox"
            checked={s.enableSSAO}
            onChange={(e) => onUpdateSettings({ enableSSAO: e.target.checked })}
            className="accent-[#e2a44c] w-4 h-4"
          />
        </label>
        <label className="flex items-center justify-between cursor-pointer">
          <span>Volumetric Clouds</span>
          <input
            type="checkbox"
            checked={s.enableVolumetricClouds}
            onChange={(e) => onUpdateSettings({ enableVolumetricClouds: e.target.checked })}
            className="accent-[#e2a44c] w-4 h-4"
          />
        </label>
      </div>

      {/* Time of Day */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#f2ede2]/70">Time of Day</span>
          <span className="font-mono-tabular text-[#e2a44c]">{Math.floor(hud.timeOfDay).toString().padStart(2, '0')}:00</span>
        </div>
        <input
          type="range"
          min={0}
          max={23.9}
          step={0.1}
          value={hud.timeOfDay}
          onChange={(e) => onSetTimeOfDay(Number(e.target.value))}
          className="ranger-slider w-full"
        />
      </div>

      {/* Weather */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-[#f2ede2]/70">Weather</span>
        <div className="grid grid-cols-4 gap-1">
          {weathers.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => onSetWeather(w)}
              className={`py-1.5 rounded-md text-xs capitalize cursor-pointer ${
                hud.weather === w ? 'bg-[#e2a44c] text-[#0d1410] font-semibold' : 'bg-[#16221b] text-[#f2ede2]/80 hover:bg-[#1f3026]'
              }`}
            >
              {w}
            </button>
          ))}
        </div>
      </div>

      {/* Season */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-[#f2ede2]/70">Season</span>
        <div className="grid grid-cols-4 gap-1">
          {seasons.map((se) => (
            <button
              key={se}
              type="button"
              onClick={() => onSetSeason(se)}
              className={`py-1.5 rounded-md text-xs capitalize cursor-pointer ${
                hud.season === se ? 'bg-[#e2a44c] text-[#0d1410] font-semibold' : 'bg-[#16221b] text-[#f2ede2]/80 hover:bg-[#1f3026]'
              }`}
            >
              {se}
            </button>
          ))}
        </div>
      </div>

      {/* Shader Debug */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-[#f2ede2]/70">Terrain View</span>
        <div className="grid grid-cols-4 gap-1">
          {debugModes.map((dm) => (
            <button
              key={dm}
              type="button"
              onClick={() => onUpdateSettings({ shaderDebug: dm })}
              className={`py-1.5 rounded-md text-xs capitalize cursor-pointer ${
                s.shaderDebug === dm ? 'bg-[#e2a44c] text-[#0d1410] font-semibold' : 'bg-[#16221b] text-[#f2ede2]/80 hover:bg-[#1f3026]'
              }`}
            >
              {dm}
            </button>
          ))}
        </div>
      </div>

      {/* FOV */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#f2ede2]/70">Field of View</span>
          <span className="font-mono-tabular text-[#e2a44c]">{s.fov}°</span>
        </div>
        <input
          type="range"
          min={50}
          max={85}
          step={1}
          value={s.fov}
          onChange={(e) => onUpdateSettings({ fov: Number(e.target.value) })}
          className="ranger-slider w-full"
        />
      </div>

      {/* Compact Real Engine Info */}
      <div className="pt-2 border-t border-[#f2ede2]/12 text-[11px] font-mono-tabular text-[#f2ede2]/60 flex flex-col gap-1">
        <div className="flex justify-between">
          <span>Backend</span>
          <span>{hud.telemetry.rendererBackend}</span>
        </div>
        <div className="flex justify-between">
          <span>Frame Rate</span>
          <span>{hud.telemetry.fps} FPS · {hud.telemetry.avgFrameMs.toFixed(1)}ms</span>
        </div>
        <div className="flex justify-between">
          <span>1% Low / Calls</span>
          <span>{hud.telemetry.p99FrameMs.toFixed(1)}ms · {hud.telemetry.drawCalls}</span>
        </div>
        <div className="flex justify-between">
          <span>Simulation Pop</span>
          <span>{hud.telemetry.worldPopulation} ({hud.telemetry.activeHighNpcs} near)</span>
        </div>
        {onCapture4K && (
          <button
            type="button"
            onClick={onCapture4K}
            className="mt-2 w-full py-2 rounded-lg bg-[#18251e] hover:bg-[#23342a] border border-[#e2a44c]/35 text-[#e2a44c] text-xs font-medium cursor-pointer"
          >
            Capture 4056×4056 PNG
          </button>
        )}
      </div>
    </div>
  );
};

interface PauseModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onSave: () => void;
  onLoad: () => void;
  onRestart: () => void;
  onTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  hud,
  onResume,
  onSave,
  onLoad,
  onRestart,
  onTitle,
}) => (
  <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#070d09]/70">
    <div
      role="dialog"
      aria-label="Game paused"
      className="w-full max-w-sm rounded-2xl border border-[#f2ede2]/20 p-6 flex flex-col gap-4"
      style={{ backgroundColor: 'rgba(13, 20, 15, 0.96)' }}
    >
      <h2 className="font-display text-xl font-bold text-[#f2ede2]">Paused</h2>
      <div className="grid grid-cols-3 gap-2 text-center py-2 border-y border-[#f2ede2]/12">
        <div>
          <div className="font-mono-tabular text-base font-semibold text-[#e2a44c]">
            {hud.obelisksLit}/{hud.obelisksTotal}
          </div>
          <div className="text-[10px] text-[#f2ede2]/60">Beacons</div>
        </div>
        <div>
          <div className="font-mono-tabular text-base font-semibold text-[#f2ede2]">
            {hud.stonesSkippedBest}
          </div>
          <div className="text-[10px] text-[#f2ede2]/60">Best Skip</div>
        </div>
        <div>
          <div className="font-mono-tabular text-base font-semibold text-[#f2ede2]">
            {hud.collectiblesFound}
          </div>
          <div className="text-[10px] text-[#f2ede2]/60">Gathered</div>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={onResume}
          className="w-full py-2.5 rounded-lg bg-[#e2a44c] hover:bg-[#eeb563] text-[#0d1410] text-sm font-semibold cursor-pointer"
        >
          Resume
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onSave}
            className="py-2 rounded-lg bg-[#18251e] hover:bg-[#23342a] border border-[#f2ede2]/15 text-[#f2ede2] text-xs font-medium cursor-pointer"
          >
            Save Game
          </button>
          <button
            type="button"
            disabled={!hud.hasSave}
            onClick={onLoad}
            className="py-2 rounded-lg bg-[#18251e] hover:bg-[#23342a] disabled:opacity-40 border border-[#f2ede2]/15 text-[#f2ede2] text-xs font-medium cursor-pointer"
          >
            Load Game
          </button>
        </div>
        <button
          type="button"
          onClick={onRestart}
          className="w-full py-2 rounded-lg bg-[#18251e] hover:bg-[#23342a] text-[#f2ede2]/90 text-xs font-medium cursor-pointer"
        >
          Restart Expedition
        </button>
        <button
          type="button"
          onClick={onTitle}
          className="w-full py-2 rounded-lg text-[#f2ede2]/65 hover:text-[#f2ede2] text-xs cursor-pointer"
        >
          Return to Title
        </button>
      </div>
    </div>
  </div>
);

interface GameOverModalProps {
  hud: HudSnapshot;
  onRestart: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({ hud, onRestart }) => (
  <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#070d09]/78">
    <div
      role="dialog"
      aria-label="Expedition ended"
      className="w-full max-w-sm rounded-2xl border border-[#d95d4c]/40 p-6 flex flex-col gap-4"
      style={{ backgroundColor: 'rgba(13, 20, 15, 0.96)' }}
    >
      <h2 className="font-display text-xl font-bold text-[#f2ede2]">Fallen in the Wild</h2>
      <div className="grid grid-cols-3 gap-2 text-center py-2 border-y border-[#f2ede2]/12">
        <div>
          <div className="font-mono-tabular text-base font-semibold text-[#e2a44c]">
            {hud.obelisksLit}/{hud.obelisksTotal}
          </div>
          <div className="text-[10px] text-[#f2ede2]/60">Beacons</div>
        </div>
        <div>
          <div className="font-mono-tabular text-base font-semibold text-[#f2ede2]">
            {Math.round(hud.elapsedSeconds)}s
          </div>
          <div className="text-[10px] text-[#f2ede2]/60">Survived</div>
        </div>
        <div>
          <div className="font-mono-tabular text-base font-semibold text-[#f2ede2]">
            {hud.stonesSkippedBest}
          </div>
          <div className="text-[10px] text-[#f2ede2]/60">Best Skip</div>
        </div>
      </div>
      <button
        type="button"
        data-start="true"
        onClick={onRestart}
        className="w-full py-2.5 rounded-lg bg-[#e2a44c] hover:bg-[#eeb563] text-[#0d1410] text-sm font-semibold cursor-pointer"
      >
        Try Again
      </button>
    </div>
  </div>
);
