import React, { useMemo, useState } from 'react';
import { Hammer, Map as MapIcon, Sprout, Users, X } from 'lucide-react';
import type { HudSnapshot } from '../types/world';
import { WORLD_LANDMARKS } from '../world/biomes';

interface InventoryDrawerProps {
  hud: HudSnapshot;
  open: boolean;
  onClose: () => void;
  onCraft: (recipeId: string) => void;
  onBuild: (kind: 'shelter' | 'lantern') => void;
}

const RECIPES = [
  { id: 'elixir', label: 'Mooncap Elixir', cost: '1 Mushroom', desc: '+35% jump height for 60s', canCraft: (i: HudSnapshot['inventory']) => i.mushrooms >= 1 },
  { id: 'tea', label: 'Yarrow Tea', cost: '1 Herb', desc: 'Cold & storm immunity for 90s', canCraft: (i: HudSnapshot['inventory']) => i.herbs >= 1 },
  { id: 'meal', label: 'Trail Ration', cost: '2 Berries', desc: 'Restore +35 HP & +25 Warmth', canCraft: (i: HudSnapshot['inventory']) => i.berries >= 2 },
  { id: 'bundle', label: 'Carved Stones', cost: '1 Wood', desc: 'Craft +4 skipping river stones', canCraft: (i: HudSnapshot['inventory']) => i.wood >= 1 },
];

export const InventoryDrawer: React.FC<InventoryDrawerProps> = ({
  hud,
  open,
  onClose,
  onCraft,
  onBuild,
}) => {
  if (!open) return null;
  const inv = hud.inventory;
  return (
    <aside
      role="dialog"
      aria-label="Inventory and crafting"
      className="fixed top-[142px] sm:top-[164px] left-3 sm:left-4 bottom-20 w-[300px] max-w-[calc(100vw-1.5rem)] z-20 rounded-2xl border border-[#f2ede2]/20 p-4 flex flex-col gap-3.5 overflow-y-auto text-[#f2ede2]"
      style={{ backgroundColor: 'rgba(11, 18, 14, 0.96)' }}
    >
      <div className="flex items-center justify-between">
        <h2 className="font-display text-sm tracking-[0.14em] uppercase text-[#e2a44c] flex items-center gap-2">
          <Hammer className="w-4 h-4" /> Pack & Craft
        </h2>
        <button
          type="button"
          aria-label="Close inventory"
          onClick={onClose}
          className="p-1 rounded hover:bg-[#1e2d24] text-[#f2ede2]/75 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Resource counts */}
      <div className="grid grid-cols-5 gap-1 text-center font-mono-tabular">
        {[
          { k: 'Wood', v: inv.wood },
          { k: 'Stone', v: inv.stones },
          { k: 'Berry', v: inv.berries },
          { k: 'Shroom', v: inv.mushrooms },
          { k: 'Herb', v: inv.herbs },
        ].map((item) => (
          <div key={item.k} className="rounded-lg bg-[#16221b] py-2 border border-[#f2ede2]/10">
            <div className="text-sm font-semibold text-[#e2a44c]">{item.v}</div>
            <div className="text-[9px] uppercase tracking-wider text-[#f2ede2]/60">{item.k}</div>
          </div>
        ))}
      </div>

      {/* Field Crafting */}
      <div className="flex flex-col gap-1.5">
        <div className="text-[11px] uppercase tracking-wider text-[#f2ede2]/60">Crafting</div>
        {RECIPES.map((r) => {
          const ok = r.canCraft(inv);
          return (
            <button
              key={r.id}
              type="button"
              disabled={!ok}
              onClick={() => onCraft(r.id)}
              className={`p-2.5 rounded-lg border text-left flex flex-col gap-0.5 transition-colors ${
                ok
                  ? 'border-[#e2a44c]/35 bg-[#16241c] hover:bg-[#1f3127] cursor-pointer'
                  : 'border-[#f2ede2]/10 bg-[#101813] opacity-50 cursor-not-allowed'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-medium">
                <span>{r.label}</span>
                <span className="font-mono-tabular text-[10px] text-[#e2a44c]">{r.cost}</span>
              </div>
              <div className="text-[10px] text-[#f2ede2]/60">{r.desc}</div>
            </button>
          );
        })}
      </div>

      {/* Persistent World Building */}
      <div className="flex flex-col gap-1.5 pt-1 border-t border-[#f2ede2]/12">
        <div className="text-[11px] uppercase tracking-wider text-[#f2ede2]/60">
          Build Structures ({hud.structures.length})
        </div>
        <button
          type="button"
          disabled={inv.wood < 2}
          onClick={() => onBuild('shelter')}
          className={`p-2.5 rounded-lg border text-left flex items-center justify-between text-xs ${
            inv.wood >= 2
              ? 'border-[#e2a44c]/40 bg-[#16241c] hover:bg-[#1f3127] cursor-pointer'
              : 'border-[#f2ede2]/10 bg-[#101813] opacity-50 cursor-not-allowed'
          }`}
        >
          <span>Timber Shelter</span>
          <span className="font-mono-tabular text-[10px] text-[#e2a44c]">2 Wood</span>
        </button>
        <button
          type="button"
          disabled={inv.stones < 2}
          onClick={() => onBuild('lantern')}
          className={`p-2.5 rounded-lg border text-left flex items-center justify-between text-xs ${
            inv.stones >= 2
              ? 'border-[#e2a44c]/40 bg-[#16241c] hover:bg-[#1f3127] cursor-pointer'
              : 'border-[#f2ede2]/10 bg-[#101813] opacity-50 cursor-not-allowed'
          }`}
        >
          <span>Waystone Lantern</span>
          <span className="font-mono-tabular text-[10px] text-[#e2a44c]">2 Stone</span>
        </button>
      </div>
    </aside>
  );
};

interface WorldMapDrawerProps {
  hud: HudSnapshot;
  open: boolean;
  onClose: () => void;
}

const WORLD_SPAN = 96; // maps [-48..+48] nicely into SVG box

function toMapCoord(v: number, size: number): number {
  return Math.max(8, Math.min(size - 8, ((v + WORLD_SPAN * 0.5) / WORLD_SPAN) * size));
}

export const WorldMapDrawer: React.FC<WorldMapDrawerProps> = ({ hud, open, onClose }) => {
  const [tab, setTab] = useState<'map' | 'world' | 'minds'>('map');
  const mapSize = 264;

  const playerPt = useMemo(
    () => ({
      x: toMapCoord(hud.playerPos.x, mapSize),
      y: toMapCoord(hud.playerPos.z, mapSize),
    }),
    [hud.playerPos.x, hud.playerPos.z]
  );

  if (!open) return null;

  return (
    <aside
      role="dialog"
      aria-label="World map and living simulation chronicle"
      className="fixed top-16 left-1/2 -translate-x-1/2 w-[312px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-8rem)] z-20 rounded-2xl border border-[#f2ede2]/20 p-4 flex flex-col gap-3 overflow-y-auto text-[#f2ede2]"
      style={{ backgroundColor: 'rgba(11, 18, 14, 0.96)' }}
    >
      <div className="flex items-center justify-between">
        <h2 className="font-display text-sm tracking-[0.14em] uppercase text-[#e2a44c] flex items-center gap-2">
          <MapIcon className="w-4 h-4" /> Valley Atlas
        </h2>
        <button
          type="button"
          aria-label="Close atlas"
          onClick={onClose}
          className="p-1 rounded hover:bg-[#1e2d24] text-[#f2ede2]/75 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1">
        {[
          { id: 'map' as const, label: 'Map', icon: MapIcon },
          { id: 'world' as const, label: 'Ecology', icon: Sprout },
          { id: 'minds' as const, label: 'People', icon: Users },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`py-1.5 rounded-md text-xs flex items-center justify-center gap-1 cursor-pointer ${
                tab === t.id ? 'bg-[#e2a44c] text-[#0d1410] font-semibold' : 'bg-[#16221b] text-[#f2ede2]/75 hover:bg-[#1f3026]'
              }`}
            >
              <Icon className="w-3 h-3" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'map' && (
        <div className="flex flex-col items-center gap-2">
          <svg
            width={mapSize}
            height={mapSize}
            viewBox={`0 0 ${mapSize} ${mapSize}`}
            className="rounded-xl border border-[#f2ede2]/15 bg-[#1b2b1d]"
          >
            {/* Mountain perimeter */}
            <circle cx={mapSize * 0.5} cy={mapSize * 0.45} r={mapSize * 0.48} fill="#273b27" />
            {/* Mirror Lake */}
            <ellipse
              cx={toMapCoord(WORLD_LANDMARKS.lakeCenter.x, mapSize)}
              cy={toMapCoord(WORLD_LANDMARKS.lakeCenter.z, mapSize)}
              rx={(WORLD_LANDMARKS.lakeRadiusX / WORLD_SPAN) * mapSize}
              ry={(WORLD_LANDMARKS.lakeRadiusZ / WORLD_SPAN) * mapSize}
              fill="#235c6b"
              stroke="#6cb5bd"
              strokeWidth="1"
            />
            {/* Key landmarks */}
            <circle
              cx={toMapCoord(WORLD_LANDMARKS.sanctuary.x, mapSize)}
              cy={toMapCoord(WORLD_LANDMARKS.sanctuary.z, mapSize)}
              r="5"
              fill="#d6ccb2"
            />
            <circle
              cx={toMapCoord(WORLD_LANDMARKS.rangerTower.x, mapSize)}
              cy={toMapCoord(WORLD_LANDMARKS.rangerTower.z, mapSize)}
              r="5"
              fill="#c98d4b"
            />
            <circle
              cx={toMapCoord(WORLD_LANDMARKS.caveCenter.x, mapSize)}
              cy={toMapCoord(WORLD_LANDMARKS.caveCenter.z, mapSize)}
              r="4.5"
              fill="#52e0cf"
            />
            <circle
              cx={toMapCoord(WORLD_LANDMARKS.campfire.x, mapSize)}
              cy={toMapCoord(WORLD_LANDMARKS.campfire.z, mapSize)}
              r="3.5"
              fill="#ff9e3d"
            />
            {/* Player-built structures */}
            {hud.structures.map((st) => (
              <rect
                key={st.id}
                x={toMapCoord(st.x, mapSize) - 3}
                y={toMapCoord(st.z, mapSize) - 3}
                width="6"
                height="6"
                fill={st.kind === 'shelter' ? '#a7d17d' : '#ffe082'}
              />
            ))}
            {/* Sun-Dial Beacons */}
            {hud.markers
              .filter((m) => m.kind === 'obelisk')
              .map((m) => {
                const ob = WORLD_LANDMARKS.obelisks.find((o) => o.id === m.id);
                if (!ob) return null;
                return (
                  <polygon
                    key={m.id}
                    points={`${toMapCoord(ob.x, mapSize)},${toMapCoord(ob.z, mapSize) - 5} ${toMapCoord(ob.x, mapSize) + 4},${toMapCoord(ob.z, mapSize) + 3} ${toMapCoord(ob.x, mapSize) - 4},${toMapCoord(ob.z, mapSize) + 3}`}
                    fill={m.lit ? '#ffd166' : '#e07a5f'}
                  />
                );
              })}
            {/* Player directional pip */}
            <g transform={`translate(${playerPt.x},${playerPt.y}) rotate(${hud.headingDeg})`}>
              <polygon points="0,-6 4,5 0,2 -4,5" fill="#ffffff" stroke="#0d1410" strokeWidth="1" />
            </g>
          </svg>
          <div className="w-full flex justify-between text-[10px] font-mono-tabular text-[#f2ede2]/65 px-1">
            <span>Day {hud.dayCount} · {hud.season}</span>
            <span>{Math.round(hud.playerPos.x)}, {Math.round(hud.playerPos.z)}</span>
          </div>
        </div>
      )}

      {tab === 'world' && (
        <div className="flex flex-col gap-2.5 text-xs">
          <div className="rounded-lg bg-[#16221b] p-2.5 flex flex-col gap-1.5 border border-[#f2ede2]/10 font-mono-tabular text-[11px]">
            {[
              ['Soil Moisture', hud.ecosystem.soilMoisture, '#55a8d4'],
              ['Flora Biomass', hud.ecosystem.floraBiomass, '#6bb379'],
              ['Herbivores', hud.ecosystem.herbivoreIndex, '#d4b46a'],
              ['Predators', hud.ecosystem.predatorIndex, '#d97654'],
              ['Drought Stress', hud.ecosystem.droughtStress, '#e08d3c'],
              ['Fire Risk', hud.ecosystem.fireRisk, '#d95d4c'],
            ].map(([label, val, col]) => (
              <div key={label as string} className="flex items-center gap-2">
                <span className="w-24 text-[#f2ede2]/70">{label as string}</span>
                <div className="flex-1 h-1.5 rounded bg-[#f2ede2]/15 overflow-hidden">
                  <div
                    className="h-full"
                    style={{ width: `${Math.round((val as number) * 100)}%`, backgroundColor: col as string }}
                  />
                </div>
                <span className="w-8 text-right">{Math.round((val as number) * 100)}%</span>
              </div>
            ))}
          </div>
          <div className="text-[11px] uppercase tracking-wider text-[#f2ede2]/60">Settlements</div>
          <div className="flex flex-col gap-1.5">
            {hud.settlements.map((s) => (
              <div key={s.id} className="rounded-lg bg-[#16221b] p-2 border border-[#f2ede2]/10 flex flex-col gap-0.5">
                <div className="flex items-center justify-between font-medium">
                  <span>{s.name}</span>
                  <span className="font-mono-tabular text-[10px] text-[#e2a44c]">Pop {s.population} · T{s.toolTier}</span>
                </div>
                <div className="text-[10px] text-[#f2ede2]/65">{s.culturalPractice}</div>
                <div className="text-[10px] text-[#78e8d6] font-mono-tabular">
                  {s.knowledgeTags.map((k) => k.replace('_', ' ')).join(' · ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'minds' && (
        <div className="flex flex-col gap-2 text-xs">
          {hud.npcMinds.map((n) => (
            <div key={n.id} className="rounded-lg bg-[#16221b] p-2.5 border border-[#f2ede2]/10 flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#e2a44c]">{n.name}</span>
                <span className="font-mono-tabular text-[10px] uppercase text-[#f2ede2]/55">{n.lodTier} · {n.lifeStage}</span>
              </div>
              <div className="text-[10px] text-[#f2ede2]/75 capitalize">
                {n.role} · Goal: <span className="text-[#f2ede2]">{n.goal.replace('_', ' ')}</span> · Mood: {n.mood >= 0 ? '+' : ''}{Math.round(n.mood * 100)}
              </div>
              {n.recentMemory && (
                <div className="text-[10px] italic text-[#f2ede2]/60">&ldquo;{n.recentMemory}&rdquo;</div>
              )}
              <div className="text-[9px] font-mono-tabular text-[#78e8d6]">
                {n.knowledge.map((k) => k.replace('_', ' ')).join(' · ')}
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
};
