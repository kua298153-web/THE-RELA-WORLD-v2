import { useEffect, useRef, useState } from 'react';
import { GameHUD } from './components/GameHUD';
import { GameTitle } from './components/GameTitle';
import { GameOverModal, PauseModal, SettingsDrawer } from './components/Overlays';
import { InventoryDrawer, WorldMapDrawer } from './components/WorldPanels';
import { OpenWorldEngine } from './engine/OpenWorldEngine';
import type { HudSnapshot } from './types/world';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<OpenWorldEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    document.body.dataset.state = 'title';
    const engine = new OpenWorldEngine(container, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.triggerStart();
    }

    const onPanelKey = (e: KeyboardEvent) => {
      if (document.body.dataset.state !== 'playing') return;
      if (e.code === 'KeyI') {
        setInventoryOpen((v) => !v);
        setMapOpen(false);
      } else if (e.code === 'KeyM' && e.shiftKey) {
        setMapOpen((v) => !v);
        setInventoryOpen(false);
      } else if (e.code === 'Tab') {
        e.preventDefault();
        setMapOpen((v) => !v);
        setInventoryOpen(false);
      }
    };
    window.addEventListener('keydown', onPanelKey);

    return () => {
      window.removeEventListener('keydown', onPanelKey);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const engine = engineRef.current;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0b120e]">
      {/* Isolated WebGL mount container (never re-rendered by HUD ticks) */}
      <div
        ref={mountRef}
        data-testid="world-canvas"
        className="w-full h-full cursor-grab active:cursor-grabbing"
      />

      {hud?.phase === 'title' && (
        <GameTitle
          hasSave={hud.hasSave}
          onStart={() => engine?.triggerStart()}
          onContinue={() => {
            engine?.loadGame();
            engine?.triggerStart();
          }}
        />
      )}

      {hud && hud.phase === 'playing' && (
        <GameHUD
          hud={hud}
          onToggleMute={() => engine?.updateSettings({ muted: !hud.settings.muted })}
          onOpenSettings={() => {
            setSettingsOpen((o) => !o);
            setMapOpen(false);
          }}
          onOpenInventory={() => {
            setInventoryOpen((o) => !o);
            setMapOpen(false);
          }}
          onOpenMap={() => {
            setMapOpen((o) => !o);
            setInventoryOpen(false);
            setSettingsOpen(false);
          }}
          onSave={() => engine?.saveGame()}
          onPause={() => engine?.triggerPause(true)}
          onToggleTorch={() => engine?.triggerToggleTorch()}
          onThrowStone={() => engine?.triggerThrowStone()}
          onInteract={() => engine?.triggerInteract()}
          onConsumeAlchemy={() => engine?.triggerConsumeAlchemy()}
          onToggleCamera={() => engine?.triggerToggleCamera()}
          onMoveInput={(code, down) => engine?.setVirtualKey(code, down)}
        />
      )}

      {hud && hud.phase === 'playing' && (
        <>
          <InventoryDrawer
            hud={hud}
            open={inventoryOpen}
            onClose={() => setInventoryOpen(false)}
            onCraft={(id) => engine?.triggerCraftRecipe(id)}
            onBuild={(kind) => engine?.triggerBuildStructure(kind)}
          />
          <WorldMapDrawer
            hud={hud}
            open={mapOpen}
            onClose={() => setMapOpen(false)}
          />
        </>
      )}

      {hud && (hud.phase === 'playing' || hud.phase === 'paused') && (
        <SettingsDrawer
          hud={hud}
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          onUpdateSettings={(partial) => engine?.updateSettings(partial)}
          onSetWeather={(w) => engine?.setWeather(w)}
          onSetSeason={(s) => engine?.setSeason(s)}
          onSetTimeOfDay={(h) => engine?.setTimeOfDay(h)}
          onCapture4K={() => engine?.captureUltraRes4056()}
        />
      )}

      {hud?.phase === 'paused' && (
        <PauseModal
          hud={hud}
          onResume={() => {
            setSettingsOpen(false);
            engine?.triggerPause(false);
          }}
          onSave={() => engine?.saveGame()}
          onLoad={() => engine?.loadGame()}
          onRestart={() => {
            setSettingsOpen(false);
            setInventoryOpen(false);
            setMapOpen(false);
            engine?.triggerRestart();
          }}
          onTitle={() => {
            setSettingsOpen(false);
            setInventoryOpen(false);
            setMapOpen(false);
            engine?.triggerReturnToTitle();
          }}
        />
      )}

      {hud?.phase === 'gameover' && (
        <GameOverModal
          hud={hud}
          onRestart={() => {
            setSettingsOpen(false);
            engine?.triggerRestart();
          }}
        />
      )}
    </div>
  );
}
