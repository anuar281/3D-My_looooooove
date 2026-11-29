import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SensoryMatViewport } from './components/SensoryMatViewport';
import { ControlOverlay } from './components/ControlOverlay';
import {
  AppMode,
  CameraPreset,
  COLOR_MAP,
  createAssemblyStarterTiles,
  createInitialShowcaseTiles,
  gridToWorldXZ,
  InteractionTool,
  SensoryPatternId,
  TileColorId,
  TileData,
  worldXZToNearestGrid,
} from './types/mat';
import { playTactileDetachSound, playTactileSnapSound } from './three/soundFx';

function findNextOpenGridSlot(layerTiles: TileData[]): { gridX: number; gridZ: number } {
  const occupied = new Set(
    layerTiles
      .filter((t) => t.gridX !== null && t.gridZ !== null)
      .map((t) => `${t.gridX},${t.gridZ}`),
  );

  // Spiral search centered around the 2x2 starter mat (-1..0, -1..0)
  const candidates: Array<{ gridX: number; gridZ: number; dist: number; adj: number }> = [];
  for (let gz = -3; gz <= 2; gz++) {
    for (let gx = -3; gx <= 2; gx++) {
      if (occupied.has(`${gx},${gz}`)) continue;
      let adj = 0;
      if (occupied.has(`${gx + 1},${gz}`)) adj++;
      if (occupied.has(`${gx - 1},${gz}`)) adj++;
      if (occupied.has(`${gx},${gz + 1}`)) adj++;
      if (occupied.has(`${gx},${gz - 1}`)) adj++;

      const dist = Math.hypot(gx + 0.5, gz + 0.5);
      candidates.push({ gridX: gx, gridZ: gz, dist, adj });
    }
  }

  // Prefer slots adjacent to existing tiles and closest to mat center
  candidates.sort((a, b) => {
    if (a.adj > 0 && b.adj === 0) return -1;
    if (b.adj > 0 && a.adj === 0) return 1;
    return a.dist - b.dist;
  });

  return candidates[0] ?? { gridX: 1, gridZ: 0 };
}

function findNearestOpenSlotForPosition(
  posX: number,
  posZ: number,
  otherLayerTiles: TileData[],
): { gridX: number; gridZ: number } {
  const occupied = new Set(
    otherLayerTiles
      .filter((t) => t.gridX !== null && t.gridZ !== null)
      .map((t) => `${t.gridX},${t.gridZ}`),
  );

  const preferred = worldXZToNearestGrid(posX, posZ);
  if (!occupied.has(`${preferred.gridX},${preferred.gridZ}`)) {
    return preferred;
  }

  let best: { gridX: number; gridZ: number; score: number } | null = null;
  for (let gz = -3; gz <= 2; gz++) {
    for (let gx = -3; gx <= 2; gx++) {
      if (occupied.has(`${gx},${gz}`)) continue;
      const world = gridToWorldXZ(gx, gz);
      const d = Math.hypot(world.posX - posX, world.posZ - posZ);
      let adj = 0;
      if (occupied.has(`${gx + 1},${gz}`)) adj++;
      if (occupied.has(`${gx - 1},${gz}`)) adj++;
      if (occupied.has(`${gx},${gz + 1}`)) adj++;
      if (occupied.has(`${gx},${gz - 1}`)) adj++;

      const score = d - (adj > 0 ? 0.8 : 0);
      if (!best || score < best.score) {
        best = { gridX: gx, gridZ: gz, score };
      }
    }
  }

  return best ? { gridX: best.gridX, gridZ: best.gridZ } : { gridX: 1, gridZ: 0 };
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('showcase');
  const [showcaseTiles, setShowcaseTiles] = useState<TileData[]>(() => createInitialShowcaseTiles());
  const [assemblyTiles, setAssemblyTiles] = useState<TileData[]>(() => createAssemblyStarterTiles());

  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [interactionTool, setInteractionTool] = useState<InteractionTool>('orbit');
  const [explodeAmount, setExplodeAmount] = useState<number>(0.5); // 0.5 matches reference image
  const [animateLayers, setAnimateLayers] = useState<boolean>(false);
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [activeColorId, setActiveColorId] = useState<TileColorId>('purple');
  const [activePreset, setActivePreset] = useState<CameraPreset>('iso');
  const [cameraPresetRequest, setCameraPresetRequest] = useState<{
    preset: CameraPreset;
    seq: number;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const nextTileSeqRef = useRef<number>(100);
  const toastTimerRef = useRef<number | null>(null);

  const showStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
    }, 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const activeTiles = mode === 'showcase' ? showcaseTiles : assemblyTiles;
  const setActiveTiles = mode === 'showcase' ? setShowcaseTiles : setAssemblyTiles;

  const selectedTile = useMemo(
    () => activeTiles.find((t) => t.id === selectedTileId) ?? null,
    [activeTiles, selectedTileId],
  );

  const triggerCameraPreset = useCallback((preset: CameraPreset) => {
    setActivePreset(preset);
    setCameraPresetRequest((prev) => ({ preset, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const handleModeChange = useCallback(
    (nextMode: AppMode) => {
      if (nextMode === mode) return;
      setMode(nextMode);
      setSelectedTileId(null);
      setAnimateLayers(false);
      setAutoRotate(false);
      // Re-frame camera cleanly for the new workspace
      window.setTimeout(() => {
        setActivePreset('iso');
        setCameraPresetRequest((prev) => ({ preset: 'iso', seq: (prev?.seq ?? 0) + 1 }));
      }, 20);
    },
    [mode],
  );

  const handleUpdateTile = useCallback(
    (tileId: string, patch: Partial<TileData>) => {
      setActiveTiles((prev) =>
        prev.map((t) => (t.id === tileId ? { ...t, ...patch } : t)),
      );
    },
    [setActiveTiles],
  );

  const handleNotifySnap = useCallback(
    (tileId: string) => {
      const t = activeTiles.find((item) => item.id === tileId);
      if (t) {
        showStatus(`Locked ${COLOR_MAP[t.colorId].name} tile into interlocking grid`);
      }
    },
    [activeTiles, showStatus],
  );

  const handleAddTile = useCallback(() => {
    const newId = `tile-${nextTileSeqRef.current++}`;
    const targetLayer =
      mode === 'assembly'
        ? 0
        : selectedTile
          ? selectedTile.layerIndex
          : 4;

    const layerTiles = activeTiles.filter((t) => t.layerIndex === targetLayer);
    const slot = findNextOpenGridSlot(layerTiles);
    const slotWorld = gridToWorldXZ(slot.gridX, slot.gridZ);
    const colorInfo = COLOR_MAP[activeColorId];

    // In Assembly mode, spawn slightly outside the slot so user can drag & snap it in;
    // in Showcase mode, snap cleanly into the next perimeter slot.
    const spawnDetached = mode === 'assembly';
    const dirLen = Math.hypot(slotWorld.posX, slotWorld.posZ) || 1;
    const posX = spawnDetached
      ? slotWorld.posX + (slotWorld.posX / dirLen) * 0.95
      : slotWorld.posX;
    const posZ = spawnDetached
      ? slotWorld.posZ + (slotWorld.posZ / dirLen) * 0.95
      : slotWorld.posZ;

    const newTile: TileData = {
      id: newId,
      layerIndex: targetLayer,
      gridX: spawnDetached ? null : slot.gridX,
      gridZ: spawnDetached ? null : slot.gridZ,
      posX,
      posZ,
      colorId: activeColorId,
      patternId: colorInfo.defaultPattern,
      connected: !spawnDetached,
    };

    setActiveTiles((prev) => [...prev, newTile]);
    setSelectedTileId(newId);
    playTactileSnapSound(soundEnabled);
    showStatus(
      spawnDetached
        ? `Added ${colorInfo.name} tile — drag near grid to interlock`
        : `Added ${colorInfo.name} tile to Layer ${targetLayer + 1}`,
    );
  }, [activeColorId, activeTiles, mode, selectedTile, setActiveTiles, showStatus, soundEnabled]);

  const handleRemoveTile = useCallback(() => {
    if (activeTiles.length === 0) return;

    const target = selectedTile ?? activeTiles[activeTiles.length - 1];
    setActiveTiles((prev) => prev.filter((t) => t.id !== target.id));
    if (selectedTileId === target.id) {
      setSelectedTileId(null);
    }
    playTactileDetachSound(soundEnabled);
    showStatus(`Removed ${COLOR_MAP[target.colorId].name} tile`);
  }, [activeTiles, selectedTile, selectedTileId, setActiveTiles, showStatus, soundEnabled]);

  const handleToggleConnectTile = useCallback(() => {
    if (activeTiles.length === 0) return;

    let target = selectedTile;
    if (!target) {
      // If none selected, prefer connecting a disconnected tile; otherwise disconnect a corner tile
      target =
        activeTiles.find((t) => !t.connected) ??
        activeTiles.find((t) => t.layerIndex === (mode === 'assembly' ? 0 : 4)) ??
        activeTiles[0];
      setSelectedTileId(target.id);
    }

    if (target.connected) {
      // Pull tile radially outward to visibly expose interlocking male tabs & female notches
      const len = Math.hypot(target.posX, target.posZ) || 1;
      const pushDist = 0.88;
      const nextX = target.posX + (target.posX / len) * pushDist;
      const nextZ = target.posZ + (target.posZ / len) * pushDist;

      handleUpdateTile(target.id, {
        posX: nextX,
        posZ: nextZ,
        gridX: null,
        gridZ: null,
        connected: false,
      });
      playTactileDetachSound(soundEnabled);
      showStatus(`Disconnected ${COLOR_MAP[target.colorId].name} tile`);
    } else {
      // Snap tile cleanly into nearest open adjacent slot on its layer
      const others = activeTiles.filter(
        (t) => t.id !== target!.id && t.layerIndex === target!.layerIndex,
      );
      const slot = findNearestOpenSlotForPosition(target.posX, target.posZ, others);
      const pos = gridToWorldXZ(slot.gridX, slot.gridZ);

      handleUpdateTile(target.id, {
        posX: pos.posX,
        posZ: pos.posZ,
        gridX: slot.gridX,
        gridZ: slot.gridZ,
        connected: true,
      });
      playTactileSnapSound(soundEnabled);
      showStatus(`Connected ${COLOR_MAP[target.colorId].name} tile`);
    }
  }, [activeTiles, handleUpdateTile, mode, selectedTile, showStatus, soundEnabled]);

  const handleAssembleAll = useCallback(() => {
    let snappedCount = 0;
    setActiveTiles((prev) => {
      const next = prev.map((t) => ({ ...t }));
      for (let i = 0; i < next.length; i++) {
        const tile = next[i];
        if (!tile.connected) {
          const others = next.filter((o, idx) => idx !== i && o.layerIndex === tile.layerIndex);
          const slot = findNearestOpenSlotForPosition(tile.posX, tile.posZ, others);
          const pos = gridToWorldXZ(slot.gridX, slot.gridZ);
          tile.gridX = slot.gridX;
          tile.gridZ = slot.gridZ;
          tile.posX = pos.posX;
          tile.posZ = pos.posZ;
          tile.connected = true;
          snappedCount++;
        }
      }
      return next;
    });

    if (mode === 'showcase') {
      setAnimateLayers(false);
      setExplodeAmount(0);
    }

    playTactileSnapSound(soundEnabled);
    showStatus(
      snappedCount > 0
        ? `Assembled & locked ${snappedCount} detached tile${snappedCount > 1 ? 's' : ''}`
        : mode === 'showcase'
          ? 'Assembled compact 5-layer mat stack'
          : 'All tiles interlocked',
    );
  }, [mode, setActiveTiles, showStatus, soundEnabled]);

  const handleSelectColor = useCallback(
    (colorId: TileColorId) => {
      setActiveColorId(colorId);
      if (selectedTile) {
        handleUpdateTile(selectedTile.id, { colorId });
        showStatus(`Recolored tile to ${COLOR_MAP[colorId].name}`);
      }
    },
    [handleUpdateTile, selectedTile, showStatus],
  );

  const handleSelectPattern = useCallback(
    (patternId: SensoryPatternId) => {
      if (selectedTile) {
        handleUpdateTile(selectedTile.id, { patternId });
        showStatus('Updated sensory surface pattern');
      } else {
        showStatus('Select a tile first to change its surface pattern');
      }
    },
    [handleUpdateTile, selectedTile, showStatus],
  );

  const handleToggleExplodedState = useCallback(() => {
    setAnimateLayers(false);
    setExplodeAmount((prev) => (prev > 0.15 ? 0 : 0.5));
  }, []);

  const handleReset = useCallback(() => {
    setShowcaseTiles(createInitialShowcaseTiles());
    setAssemblyTiles(createAssemblyStarterTiles());
    setSelectedTileId(null);
    setExplodeAmount(0.5);
    setAnimateLayers(false);
    setAutoRotate(false);
    setInteractionTool('orbit');
    setActiveColorId('purple');
    triggerCameraPreset('iso');
    showStatus('Reset to original 5-layer exploded mat');
  }, [showStatus, triggerCameraPreset]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#F4F1EA]">
      <SensoryMatViewport
        tiles={activeTiles}
        selectedTileId={selectedTileId}
        mode={mode}
        interactionTool={interactionTool}
        explodeAmount={explodeAmount}
        animateLayers={animateLayers}
        autoRotate={autoRotate}
        soundEnabled={soundEnabled}
        cameraPresetRequest={cameraPresetRequest}
        onSelectTile={setSelectedTileId}
        onUpdateTile={handleUpdateTile}
        onNotifySnap={handleNotifySnap}
      />

      <ControlOverlay
        mode={mode}
        interactionTool={interactionTool}
        explodeAmount={explodeAmount}
        animateLayers={animateLayers}
        autoRotate={autoRotate}
        soundEnabled={soundEnabled}
        tiles={activeTiles}
        selectedTile={selectedTile}
        activeColorId={activeColorId}
        activePreset={activePreset}
        statusMessage={statusMessage}
        onModeChange={handleModeChange}
        onToolChange={setInteractionTool}
        onExplodeChange={(v) => {
          setAnimateLayers(false);
          setExplodeAmount(v);
        }}
        onToggleExplodedState={handleToggleExplodedState}
        onToggleAnimateLayers={() => setAnimateLayers((v) => !v)}
        onToggleAutoRotate={() => setAutoRotate((v) => !v)}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        onSelectCameraPreset={triggerCameraPreset}
        onAddTile={handleAddTile}
        onRemoveTile={handleRemoveTile}
        onToggleConnectTile={handleToggleConnectTile}
        onAssembleAll={handleAssembleAll}
        onSelectColor={handleSelectColor}
        onSelectPattern={handleSelectPattern}
        onReset={handleReset}
      />
    </main>
  );
}
