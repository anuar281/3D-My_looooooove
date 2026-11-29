import React, { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Expand,
  Hand,
  Layers,
  Link2,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Unlink2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AppMode,
  CameraPreset,
  COLOR_MAP,
  InteractionTool,
  PALETTE_COLORS,
  SENSORY_PATTERN_LABELS,
  SensoryPatternId,
  TileColorId,
  TileData,
} from '../types/mat';

interface ControlOverlayProps {
  mode: AppMode;
  interactionTool: InteractionTool;
  explodeAmount: number;
  animateLayers: boolean;
  autoRotate: boolean;
  soundEnabled: boolean;
  tiles: TileData[];
  selectedTile: TileData | null;
  activeColorId: TileColorId;
  activePreset: CameraPreset;
  statusMessage: string | null;
  onModeChange: (mode: AppMode) => void;
  onToolChange: (tool: InteractionTool) => void;
  onExplodeChange: (val: number) => void;
  onToggleExplodedState: () => void;
  onToggleAnimateLayers: () => void;
  onToggleAutoRotate: () => void;
  onToggleSound: () => void;
  onSelectCameraPreset: (preset: CameraPreset) => void;
  onAddTile: () => void;
  onRemoveTile: () => void;
  onToggleConnectTile: () => void;
  onAssembleAll: () => void;
  onSeparateAll: () => void;
  onSelectColor: (colorId: TileColorId) => void;
  onSelectPattern: (patternId: SensoryPatternId) => void;
  onReset: () => void;
}

type DockTab = 'build' | 'layers' | 'camera';

const CAMERA_PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'iso', label: '3D Iso' },
  { id: 'top', label: 'Top' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
  { id: 'bottom', label: 'Bottom' },
];

const PATTERN_LIST: SensoryPatternId[] = ['spikes', 'pebbles', 'ridges', 'pods', 'waves'];

export const ControlOverlay: React.FC<ControlOverlayProps> = ({
  mode,
  interactionTool,
  explodeAmount,
  animateLayers,
  autoRotate,
  soundEnabled,
  tiles,
  selectedTile,
  activeColorId,
  activePreset,
  statusMessage,
  onModeChange,
  onToolChange,
  onExplodeChange,
  onToggleExplodedState,
  onToggleAnimateLayers,
  onToggleAutoRotate,
  onToggleSound,
  onSelectCameraPreset,
  onAddTile,
  onRemoveTile,
  onToggleConnectTile,
  onAssembleAll,
  onSeparateAll,
  onSelectColor,
  onSelectPattern,
  onReset,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('build');

  const connectedCount = tiles.filter((t) => t.connected).length;
  const isExploded = explodeAmount > 0.15;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 sm:p-5">
      {/* Minimal Top Bar */}
      <header className="pointer-events-auto mx-auto flex w-full max-w-[1200px] items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-[#FAF8F4]/95 px-3.5 py-2.5 shadow-sm sm:px-5">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 sm:text-lg">
            TactileGrid 3D
          </span>
          <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap">
            {tiles.length} tiles · {connectedCount} locked
          </span>
        </div>

        {/* Mode Switch: Showcase vs Assembly */}
        <div
          role="tablist"
          aria-label="Workspace mode"
          className="flex items-center gap-1 rounded-lg bg-slate-200/75 p-1 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'showcase'}
            onClick={() => onModeChange('showcase')}
            className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'showcase'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Showcase
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'assembly'}
            onClick={() => onModeChange('assembly')}
            className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'assembly'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Assembly
          </button>
        </div>

        {/* Right utility actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Mute tactile sound' : 'Enable tactile sound'}
            title={soundEnabled ? 'Mute tactile sound' : 'Enable tactile sound'}
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-900/10 bg-white text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
          </button>
          <button
            type="button"
            onClick={onReset}
            className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </header>

      {/* Subtle transient feedback toast (only appears briefly on actions like Snap/Add) */}
      <div className="pointer-events-none flex flex-col items-center">
        {statusMessage && (
          <div className="mb-2 rounded-lg border border-slate-900/10 bg-slate-900/90 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm">
            {statusMessage}
          </div>
        )}
      </div>

      {/* Unified Collapsible Bottom Control Dock */}
      <div className="pointer-events-none mx-auto flex w-full max-w-[920px] flex-col items-center">
        {/* Collapse / Expand Toggle */}
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="pointer-events-auto mb-1.5 flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-900/10 bg-[#FAF8F4]/95 px-3 py-1 text-xs font-medium text-slate-700 shadow-xs hover:bg-white transition-colors whitespace-nowrap cursor-pointer"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Show Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Hide Controls</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto w-full rounded-2xl border border-slate-900/10 bg-[#FAF8F4]/95 p-3 shadow-lg sm:p-4">
            {/* Dock Top Row: Selected Tile Info / Mode Hint + Dock Section Tabs */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/8 pb-2.5">
              <div className="flex items-center gap-2 text-xs text-slate-600 min-w-0">
                {selectedTile ? (
                  <>
                    <span
                      className="h-3.5 w-3.5 rounded-sm border border-black/15 shrink-0"
                      style={{ backgroundColor: COLOR_MAP[selectedTile.colorId].hex }}
                    />
                    <span className="font-semibold text-slate-900 truncate">
                      {COLOR_MAP[selectedTile.colorId].name}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{SENSORY_PATTERN_LABELS[selectedTile.patternId]}</span>
                    <span aria-hidden="true" className="hidden sm:inline">·</span>
                    <span className="hidden sm:inline font-medium text-slate-700">
                      {selectedTile.connected ? 'Locked' : 'Detached'}
                    </span>
                  </>
                ) : (
                  <span className="truncate">
                    {mode === 'assembly'
                      ? 'Drag any tile to snap interlocking edges · Drag backdrop to orbit'
                      : interactionTool === 'move'
                        ? 'Drag any tile to pull apart or snap · Click to select'
                        : 'Drag to orbit 360° · Pinch or scroll to zoom · Tap tile to select'}
                  </span>
                )}
              </div>

              {/* Tab Switcher inside dock */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/75 p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('build')}
                  className={`flex min-h-[32px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'build' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Tiles & Color</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('layers')}
                  className={`flex min-h-[32px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'layers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Explode & Motion</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('camera')}
                  className={`flex min-h-[32px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'camera' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Camera</span>
                </button>
              </div>
            </div>

            {/* Tab 1: Tiles, Interlocking & Color Palette */}
            {activeTab === 'build' && (
              <div className="flex flex-col gap-3">
                {/* Action Row */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {mode === 'showcase' && (
                    <div className="flex items-center rounded-lg border border-slate-900/10 bg-white p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToolChange('orbit')}
                        className={`flex min-h-[38px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          interactionTool === 'orbit'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <MousePointerClick className="h-3.5 w-3.5" />
                        <span>Orbit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToolChange('move')}
                        className={`flex min-h-[38px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          interactionTool === 'move'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Hand className="h-3.5 w-3.5" />
                        <span>Move Tile</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={onAddTile}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Tile</span>
                  </button>

                  <button
                    type="button"
                    onClick={onRemoveTile}
                    disabled={tiles.length === 0}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove Tile</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleConnectTile}
                    disabled={tiles.length === 0}
                    className={`flex min-h-[42px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedTile && !selectedTile.connected
                        ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'border-slate-900/12 bg-white text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {selectedTile ? (
                      selectedTile.connected ? (
                        <>
                          <Unlink2 className="h-3.5 w-3.5" />
                          <span>Disconnect</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3.5 w-3.5" />
                          <span>Connect</span>
                        </>
                      )
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Connect / Disconnect</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onAssembleAll}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Assemble Mat</span>
                  </button>

                  <button
                    type="button"
                    onClick={onSeparateAll}
                    disabled={tiles.length === 0}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Expand className="h-3.5 w-3.5" />
                    <span>Separate All</span>
                  </button>

                  {mode === 'showcase' && (
                    <button
                      type="button"
                      onClick={onToggleExplodedState}
                      className={`flex min-h-[42px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isExploded
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-900/12 bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <span>{isExploded ? 'Collapse Stack' : 'Exploded View'}</span>
                    </button>
                  )}
                </div>

                {/* Color Palette + Sensory Texture Picker */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Exact Reference Color Swatches */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-slate-500 whitespace-nowrap">Color:</span>
                    <div className="flex items-center gap-2">
                      {PALETTE_COLORS.map((c) => {
                        const currentColor = selectedTile ? selectedTile.colorId : activeColorId;
                        const isActive = currentColor === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => onSelectColor(c.id)}
                            aria-label={`Color ${c.name}`}
                            title={c.name}
                            className={`h-9 w-9 rounded-lg border transition-transform cursor-pointer ${
                              isActive
                                ? 'scale-105 border-slate-900 ring-2 ring-slate-900/25'
                                : 'border-black/15 hover:scale-105'
                            }`}
                            style={{ backgroundColor: c.hex }}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Sensory Surface Texture Selector */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <span className="text-xs font-medium text-slate-500 whitespace-nowrap">Texture:</span>
                    {PATTERN_LIST.map((pid) => {
                      const activePattern = selectedTile ? selectedTile.patternId : COLOR_MAP[activeColorId].defaultPattern;
                      const isActive = activePattern === pid;
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => onSelectPattern(pid)}
                          className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isActive
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-900/10 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {SENSORY_PATTERN_LABELS[pid]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Exploded View & Layer Animation */}
            {activeTab === 'layers' && (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-1 items-center gap-3 min-w-[200px]">
                  <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                    Layer Gap
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={explodeAmount}
                    disabled={mode === 'assembly'}
                    onChange={(e) => onExplodeChange(parseFloat(e.target.value))}
                    aria-label="Exploded layer separation"
                    className="studio-slider flex-1"
                  />
                  <span className="w-10 text-right text-xs font-semibold tabular-nums text-slate-700">
                    {Math.round(explodeAmount * 100)}%
                  </span>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={onToggleExplodedState}
                    disabled={mode === 'assembly'}
                    className={`flex min-h-[42px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                      isExploded
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-900/12 bg-white text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>{isExploded ? 'Assembled Stack' : 'Exploded View'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleAnimateLayers}
                    disabled={mode === 'assembly'}
                    className={`flex min-h-[42px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                      animateLayers
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-900/12 bg-white text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {animateLayers ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    <span>{animateLayers ? 'Stop Animation' : 'Animate Layers'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onSeparateAll}
                    disabled={tiles.length === 0}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Expand className="h-3.5 w-3.5" />
                    <span>Separate All</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleAutoRotate}
                    className={`flex min-h-[42px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      autoRotate
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-900/12 bg-white text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    <span>Auto-Orbit</span>
                  </button>
                </div>
              </div>
            )}

            {/* Tab 3: Camera Presets */}
            {activeTab === 'camera' && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  {CAMERA_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSelectCameraPreset(preset.id)}
                      className={`min-h-[42px] rounded-lg border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        activePreset === preset.id
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-900/12 bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onToggleAutoRotate}
                  className={`flex min-h-[42px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    autoRotate
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-900/12 bg-white text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>{autoRotate ? 'Spinning 360°' : 'Auto-Orbit 360°'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
