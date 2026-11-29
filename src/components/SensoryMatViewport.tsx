import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AppMode,
  BREAKAWAY_DISTANCE,
  CameraPreset,
  COLOR_MAP,
  gridToWorldXZ,
  InteractionTool,
  SNAP_DISTANCE,
  TILE_HEIGHT,
  TILE_PITCH,
  TileData,
  worldXZToNearestGrid,
} from '../types/mat';
import {
  disposeCachedGeometries,
  getSelectionOutlineGeometry,
  getSensorySurfaceGeometry,
  getTileBaseGeometry,
  getUndersideRibsGeometry,
} from '../three/tileGeometry';
import { createContactShadowTexture, createPlasticGrainTexture } from '../three/proceduralTextures';
import { playTactileDetachSound, playTactileSnapSound } from '../three/soundFx';

interface SensoryMatViewportProps {
  tiles: TileData[];
  selectedTileId: string | null;
  mode: AppMode;
  interactionTool: InteractionTool;
  explodeAmount: number; // 0 = compact, 0.5 = reference stack, 1 = wide
  animateLayers: boolean;
  autoRotate: boolean;
  soundEnabled: boolean;
  cameraPresetRequest: { preset: CameraPreset; seq: number } | null;
  onSelectTile: (tileId: string | null) => void;
  onUpdateTile: (tileId: string, patch: Partial<TileData>) => void;
  onNotifySnap: (tileId: string) => void;
}

interface TileVisual {
  group: THREE.Group;
  baseMesh: THREE.Mesh;
  topMesh: THREE.Mesh;
  bottomMesh: THREE.Mesh;
  outlineMesh: THREE.Mesh;
  material: THREE.MeshPhysicalMaterial;
  undersideMaterial: THREE.MeshStandardMaterial;
  currentPattern: TileData['patternId'];
  currentColor: TileData['colorId'];
  snapFlash: number; // 0..1 animation intensity after connecting
}

// Pre-allocated math helpers for zero GC in animation loop
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _rayHit = new THREE.Vector3();
const _pointerNdc = new THREE.Vector2();

export const SensoryMatViewport: React.FC<SensoryMatViewportProps> = ({
  tiles,
  selectedTileId,
  mode,
  interactionTool,
  explodeAmount,
  animateLayers,
  autoRotate,
  soundEnabled,
  cameraPresetRequest,
  onSelectTile,
  onUpdateTile,
  onNotifySnap,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Keep latest props in refs so WebGL lifecycle mounts once without tearing down
  const propsRef = useRef({
    tiles,
    selectedTileId,
    mode,
    interactionTool,
    explodeAmount,
    animateLayers,
    autoRotate,
    soundEnabled,
    onSelectTile,
    onUpdateTile,
    onNotifySnap,
  });

  propsRef.current = {
    tiles,
    selectedTileId,
    mode,
    interactionTool,
    explodeAmount,
    animateLayers,
    autoRotate,
    soundEnabled,
    onSelectTile,
    onUpdateTile,
    onNotifySnap,
  };

  const cameraGoalRef = useRef<{
    active: boolean;
    position: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    position: new THREE.Vector3(6.2, 4.9, 6.2),
    target: new THREE.Vector3(0, 1.25, 0),
  });

  // Trigger camera preset transition whenever seq increments
  useEffect(() => {
    if (!cameraPresetRequest) return;
    const { preset } = cameraPresetRequest;
    const currentTiles = propsRef.current.tiles;
    const activeLayers = new Set(currentTiles.map((t) => t.layerIndex));
    const maxLayer = activeLayers.size > 0 ? Math.max(...activeLayers) : 0;
    const minLayer = activeLayers.size > 0 ? Math.min(...activeLayers) : 0;
    const layerSpacing = getLayerPitch(propsRef.current.explodeAmount);
    const centerY = propsRef.current.mode === 'assembly' ? 0.1 : ((minLayer + maxLayer) * 0.5) * layerSpacing;

    const goal = cameraGoalRef.current;
    goal.target.set(0, centerY, 0);

    switch (preset) {
      case 'iso':
        goal.position.set(6.1, centerY + 3.55, 6.1);
        break;
      case 'top':
        goal.position.set(0.01, centerY + 9.2, 0.01);
        break;
      case 'front':
        goal.position.set(0, centerY + 0.4, 9.2);
        break;
      case 'side':
        goal.position.set(9.2, centerY + 0.4, 0);
        break;
      case 'bottom':
        goal.position.set(2.8, centerY - 6.8, 2.8);
        break;
    }
    goal.active = true;
  }, [cameraPresetRequest]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Detect software WebGL (Headless / SwiftShader / llvmpipe / WARP)
    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf4f1ea);
    scene.fog = new THREE.FogExp2(0xf4f1ea, 0.016);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(6.1, 4.85, 6.1);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';

    container.appendChild(renderer.domElement);

    // Procedural Studio IBL Environment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // 3-Point Warm/Cool Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xeef4ff, 0xd8cbb8, 0.78);
    hemiLight.position.set(0, 12, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff6e8, 1.55);
    keyLight.position.set(6.5, 11.5, 5.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 30;
    const d = 6.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdcebff, 0.52);
    fillLight.position.set(-7, 4.5, 4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.65);
    rimLight.position.set(-3, 7, -7.5);
    scene.add(rimLight);

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.25, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.minDistance = 3.2;
    controls.maxDistance = 24;
    controls.minPolarAngle = 0.04;
    controls.maxPolarAngle = Math.PI - 0.04;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    const handleControlStart = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', handleControlStart);

    // Soft studio contact shadow plane grounded beneath the mat stack
    const shadowTex = createContactShadowTexture();
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 9.2), shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, -0.68, 0);
    scene.add(shadowPlane);

    // Subtle Assembly floor grid guide (visible in Assembly mode)
    const assemblyGuideGroup = new THREE.Group();
    const gridHelper = new THREE.GridHelper(12, 12, 0xc8c2b4, 0xdfd9cc);
    gridHelper.position.y = -0.175;
    assemblyGuideGroup.add(gridHelper);
    assemblyGuideGroup.visible = false;
    scene.add(assemblyGuideGroup);

    // Snap target ghost preview mesh
    const snapGhostMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const snapGhostMesh = new THREE.Mesh(getTileBaseGeometry(), snapGhostMat);
    snapGhostMesh.visible = false;
    scene.add(snapGhostMesh);

    // Snap lock confirmation ring
    const snapRingMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const snapRingMesh = new THREE.Mesh(getSelectionOutlineGeometry(), snapRingMat);
    snapRingMesh.visible = false;
    scene.add(snapRingMesh);

    // Procedural micro-grain roughness/bump texture shared by all tiles
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const plasticGrainTex = createPlasticGrainTexture(maxAnisotropy);

    // Root group for all tiles
    const tilesRoot = new THREE.Group();
    scene.add(tilesRoot);

    const tileVisuals = new Map<string, TileVisual>();

    // Interaction state for dragging & raycasting
    const raycaster = new THREE.Raycaster();
    let hoveredTileId: string | null = null;
    const dragState = {
      active: false,
      tileId: null as string | null,
      pointerId: -1,
      planeY: 0,
      offsetX: 0,
      offsetZ: 0,
      startX: 0,
      startZ: 0,
      originSlotX: null as number | null,
      originSlotZ: null as number | null,
      wasConnected: false,
      currentX: 0,
      currentZ: 0,
      candidateSnap: null as { gridX: number; gridZ: number; posX: number; posZ: number } | null,
      movedPixels: 0,
      downClientX: 0,
      downClientY: 0,
    };

    const getTileTargetY = (tile: TileData, currentExplode: number) => {
      if (propsRef.current.mode === 'assembly') {
        return 0;
      }
      const spacing = getLayerPitch(currentExplode);
      return tile.layerIndex * spacing;
    };

    const createTileVisual = (tile: TileData): TileVisual => {
      const colorInfo = COLOR_MAP[tile.colorId];
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(colorInfo.hex),
        roughness: 0.36,
        metalness: 0.02,
        clearcoat: 0.16,
        clearcoatRoughness: 0.42,
        bumpMap: plasticGrainTex,
        bumpScale: 0.004,
        roughnessMap: plasticGrainTex,
      });

      const undersideMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(colorInfo.accentHex),
        roughness: 0.56,
        metalness: 0.02,
      });

      const group = new THREE.Group();
      group.userData.tileId = tile.id;

      const baseMesh = new THREE.Mesh(getTileBaseGeometry(), mat);
      baseMesh.castShadow = !isSoftwareGl;
      baseMesh.receiveShadow = !isSoftwareGl;
      baseMesh.userData.tileId = tile.id;

      const topMesh = new THREE.Mesh(getSensorySurfaceGeometry(tile.patternId), mat);
      topMesh.castShadow = !isSoftwareGl;
      topMesh.receiveShadow = !isSoftwareGl;
      topMesh.userData.tileId = tile.id;

      const bottomMesh = new THREE.Mesh(getUndersideRibsGeometry(), undersideMat);
      bottomMesh.castShadow = false;
      bottomMesh.receiveShadow = !isSoftwareGl;
      bottomMesh.userData.tileId = tile.id;

      const outlineMat = new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      const outlineMesh = new THREE.Mesh(getSelectionOutlineGeometry(), outlineMat);
      outlineMesh.position.y = -TILE_HEIGHT / 2 - 0.015;
      outlineMesh.visible = false;

      group.add(baseMesh, topMesh, bottomMesh, outlineMesh);

      // Start at initial position and pop-in slightly if newly added
      group.position.set(tile.posX, getTileTargetY(tile, propsRef.current.explodeAmount), tile.posZ);
      group.scale.setScalar(0.85);

      tilesRoot.add(group);

      return {
        group,
        baseMesh,
        topMesh,
        bottomMesh,
        outlineMesh,
        material: mat,
        undersideMaterial: undersideMat,
        currentPattern: tile.patternId,
        currentColor: tile.colorId,
        snapFlash: 0,
      };
    };

    const syncTilesFromProps = () => {
      const currentTiles = propsRef.current.tiles;
      const aliveIds = new Set(currentTiles.map((t) => t.id));

      // Remove deleted tiles
      for (const [id, vis] of tileVisuals.entries()) {
        if (!aliveIds.has(id)) {
          tilesRoot.remove(vis.group);
          vis.material.dispose();
          vis.undersideMaterial.dispose();
          (vis.outlineMesh.material as THREE.Material).dispose();
          tileVisuals.delete(id);
        }
      }

      // Add or update existing tiles
      for (const tile of currentTiles) {
        let vis = tileVisuals.get(tile.id);
        if (!vis) {
          vis = createTileVisual(tile);
          tileVisuals.set(tile.id, vis);
        } else {
          // Update color if changed
          if (vis.currentColor !== tile.colorId) {
            const c = COLOR_MAP[tile.colorId];
            vis.material.color.set(c.hex);
            vis.undersideMaterial.color.set(c.accentHex);
            vis.currentColor = tile.colorId;
          }
          // Update sensory pattern geometry if changed
          if (vis.currentPattern !== tile.patternId) {
            vis.topMesh.geometry = getSensorySurfaceGeometry(tile.patternId);
            vis.currentPattern = tile.patternId;
          }
        }
      }
    };

    syncTilesFromProps();

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Helper: update raycaster from pointer event
    const updateRayFromEvent = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointerNdc, camera);
    };

    const pickTileAtPointer = (clientX: number, clientY: number): string | null => {
      updateRayFromEvent(clientX, clientY);
      const targets: THREE.Object3D[] = [];
      tileVisuals.forEach((v) => {
        targets.push(v.baseMesh, v.topMesh);
      });
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        return (hits[0].object.userData.tileId as string) || null;
      }
      return null;
    };

    const findBestSnapSlot = (
      draggedTile: TileData,
      posX: number,
      posZ: number,
    ): { gridX: number; gridZ: number; posX: number; posZ: number } | null => {
      const { gridX, gridZ } = worldXZToNearestGrid(posX, posZ);
      const slotPos = gridToWorldXZ(gridX, gridZ);
      const dist = Math.hypot(posX - slotPos.posX, posZ - slotPos.posZ);
      if (dist > SNAP_DISTANCE) return null;

      // Check if slot is occupied by another tile on the same layer
      const sameLayerTiles = propsRef.current.tiles.filter(
        (t) => t.id !== draggedTile.id && t.layerIndex === draggedTile.layerIndex,
      );
      const occupied = sameLayerTiles.some((t) => t.gridX === gridX && t.gridZ === gridZ);
      if (occupied) return null;

      // In Assembly or Showcase, require either being adjacent to another connected tile
      // OR landing within the core 2x2 starter zone [-1..0, -1..0]
      const hasAdjacentNeighbor = sameLayerTiles.some(
        (t) =>
          t.gridX !== null &&
          t.gridZ !== null &&
          Math.abs(t.gridX - gridX) + Math.abs(t.gridZ - gridZ) === 1,
      );
      const inCoreGrid = gridX >= -1 && gridX <= 0 && gridZ >= -1 && gridZ <= 0;

      if (hasAdjacentNeighbor || inCoreGrid || sameLayerTiles.length === 0) {
        return { gridX, gridZ, posX: slotPos.posX, posZ: slotPos.posZ };
      }

      return null;
    };

    let lastHoverCheck = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      const hitId = pickTileAtPointer(e.clientX, e.clientY);
      const { mode: curMode, interactionTool: curTool, tiles: curTiles } = propsRef.current;

      const canMoveTile = curMode === 'assembly' || curTool === 'move' || e.shiftKey;

      dragState.downClientX = e.clientX;
      dragState.downClientY = e.clientY;
      dragState.movedPixels = 0;

      if (hitId && canMoveTile) {
        const tile = curTiles.find((t) => t.id === hitId);
        const vis = tileVisuals.get(hitId);
        if (tile && vis) {
          e.stopPropagation();
          controls.enabled = false;
          cameraGoalRef.current.active = false;

          propsRef.current.onSelectTile(hitId);

          dragState.active = true;
          dragState.tileId = hitId;
          dragState.pointerId = e.pointerId;
          dragState.planeY = vis.group.position.y;
          dragState.startX = tile.posX;
          dragState.startZ = tile.posZ;
          dragState.currentX = tile.posX;
          dragState.currentZ = tile.posZ;
          dragState.originSlotX = tile.gridX;
          dragState.originSlotZ = tile.gridZ;
          dragState.wasConnected = tile.connected;
          dragState.candidateSnap = null;

          _plane.set(new THREE.Vector3(0, 1, 0), -dragState.planeY);
          updateRayFromEvent(e.clientX, e.clientY);
          if (raycaster.ray.intersectPlane(_plane, _rayHit)) {
            dragState.offsetX = tile.posX - _rayHit.x;
            dragState.offsetZ = tile.posZ - _rayHit.z;
          } else {
            dragState.offsetX = 0;
            dragState.offsetZ = 0;
          }

          renderer.domElement.setPointerCapture?.(e.pointerId);
          renderer.domElement.style.cursor = 'grabbing';
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (dragState.active && dragState.tileId && e.pointerId === dragState.pointerId) {
        dragState.movedPixels = Math.hypot(
          e.clientX - dragState.downClientX,
          e.clientY - dragState.downClientY,
        );

        _plane.set(new THREE.Vector3(0, 1, 0), -dragState.planeY);
        updateRayFromEvent(e.clientX, e.clientY);
        if (raycaster.ray.intersectPlane(_plane, _rayHit)) {
          const nextX = THREE.MathUtils.clamp(_rayHit.x + dragState.offsetX, -6.5, 6.5);
          const nextZ = THREE.MathUtils.clamp(_rayHit.z + dragState.offsetZ, -6.5, 6.5);

          const tile = propsRef.current.tiles.find((t) => t.id === dragState.tileId);
          if (tile) {
            // Check breakaway threshold if tile started connected
            if (dragState.wasConnected) {
              const distFromOrigin = Math.hypot(nextX - dragState.startX, nextZ - dragState.startZ);
              if (distFromOrigin > BREAKAWAY_DISTANCE) {
                dragState.wasConnected = false;
                playTactileDetachSound(propsRef.current.soundEnabled);
                propsRef.current.onUpdateTile(tile.id, {
                  connected: false,
                  gridX: null,
                  gridZ: null,
                });
              }
            }

            dragState.currentX = nextX;
            dragState.currentZ = nextZ;

            const snap = findBestSnapSlot(tile, nextX, nextZ);
            dragState.candidateSnap = snap;

            if (snap) {
              snapGhostMesh.visible = true;
              snapGhostMesh.position.set(snap.posX, dragState.planeY, snap.posZ);
            } else {
              snapGhostMesh.visible = false;
            }
          }
        }
        return;
      }

      // Throttled hover raycast (only on mouse)
      if (e.pointerType === 'mouse') {
        const now = performance.now();
        if (now - lastHoverCheck < 45) return;
        lastHoverCheck = now;

        const hitId = pickTileAtPointer(e.clientX, e.clientY);
        hoveredTileId = hitId;
        const canMove =
          propsRef.current.mode === 'assembly' || propsRef.current.interactionTool === 'move';
        renderer.domElement.style.cursor = hitId ? (canMove ? 'grab' : 'pointer') : 'default';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (dragState.active && dragState.tileId && e.pointerId === dragState.pointerId) {
        const tileId = dragState.tileId;
        const snap = dragState.candidateSnap;

        if (snap) {
          propsRef.current.onUpdateTile(tileId, {
            posX: snap.posX,
            posZ: snap.posZ,
            gridX: snap.gridX,
            gridZ: snap.gridZ,
            connected: true,
          });
          const vis = tileVisuals.get(tileId);
          if (vis) vis.snapFlash = 1.0;

          snapRingMesh.position.set(snap.posX, dragState.planeY + 0.04, snap.posZ);
          snapRingMesh.scale.setScalar(0.95);
          snapRingMat.opacity = 0.85;
          snapRingMesh.visible = true;

          playTactileSnapSound(propsRef.current.soundEnabled);
          propsRef.current.onNotifySnap(tileId);
        } else if (dragState.movedPixels > 4) {
          propsRef.current.onUpdateTile(tileId, {
            posX: dragState.currentX,
            posZ: dragState.currentZ,
            gridX: null,
            gridZ: null,
            connected: false,
          });
        }

        dragState.active = false;
        dragState.tileId = null;
        dragState.candidateSnap = null;
        snapGhostMesh.visible = false;
        controls.enabled = true;
        renderer.domElement.releasePointerCapture?.(e.pointerId);
        renderer.domElement.style.cursor = 'default';
        return;
      }

      // Regular click/tap selection when not dragging
      const distMoved = Math.hypot(
        e.clientX - dragState.downClientX,
        e.clientY - dragState.downClientY,
      );
      if (distMoved < 6) {
        const hitId = pickTileAtPointer(e.clientX, e.clientY);
        propsRef.current.onSelectTile(hitId);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    // Resize observer
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // WebGL Context Lost / Restored safety
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    // Animation loop
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();
    let animPhase = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;

      const delta = Math.min(clock.getDelta(), 0.05);
      const {
        tiles: curTiles,
        selectedTileId: curSelected,
        mode: curMode,
        explodeAmount: curExplode,
        animateLayers: curAnimateLayers,
        autoRotate: curAutoRotate,
      } = propsRef.current;

      syncTilesFromProps();

      assemblyGuideGroup.visible = curMode === 'assembly';

      // Compute effective explode factor (oscillates smoothly when Animate Layers is on)
      let effectiveExplode = curExplode;
      if (curAnimateLayers && curMode === 'showcase') {
        animPhase += delta * 1.35;
        effectiveExplode = 0.48 + Math.sin(animPhase) * 0.44;
      }

      // Update OrbitControls auto-rotate (disabled on software WebGL)
      controls.autoRotate = curAutoRotate && !isSoftwareGl && !dragState.active;
      controls.autoRotateSpeed = 1.35;

      // Smooth damped camera preset transitions
      const goal = cameraGoalRef.current;
      if (goal.active) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, goal.position.x, 6.5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, goal.position.y, 6.5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, goal.position.z, 6.5, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, goal.target.x, 6.5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, goal.target.y, 6.5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, goal.target.z, 6.5, delta);

        if (
          camera.position.distanceTo(goal.position) < 0.025 &&
          controls.target.distanceTo(goal.target) < 0.025
        ) {
          goal.active = false;
        }
      }

      controls.update();

      // Animate every tile smoothly toward its target position, elevation, and selection state
      for (const tile of curTiles) {
        const vis = tileVisuals.get(tile.id);
        if (!vis) continue;

        const isDraggingThis = dragState.active && dragState.tileId === tile.id;
        const isSelected = tile.id === curSelected;
        const isHovered = tile.id === hoveredTileId && !isSelected;

        let targetX = tile.posX;
        let targetZ = tile.posZ;
        let targetY = getTileTargetY(tile, effectiveExplode);

        if (isDraggingThis) {
          targetX = dragState.currentX;
          targetZ = dragState.currentZ;
          targetY += 0.14; // Subtle tactile lift while dragging
        } else if (isSelected && curMode === 'assembly') {
          targetY += 0.05;
        }

        const speed = isDraggingThis ? 24 : 11;
        vis.group.position.x = THREE.MathUtils.damp(vis.group.position.x, targetX, speed, delta);
        vis.group.position.y = THREE.MathUtils.damp(vis.group.position.y, targetY, 9.5, delta);
        vis.group.position.z = THREE.MathUtils.damp(vis.group.position.z, targetZ, speed, delta);

        // Smooth pop-in scale
        const targetScale = isDraggingThis ? 1.02 : 1.0;
        const nextScale = THREE.MathUtils.damp(vis.group.scale.x, targetScale, 12, delta);
        vis.group.scale.setScalar(nextScale);

        // Selection & snap emissive feedback
        vis.outlineMesh.visible = isSelected;
        if (vis.snapFlash > 0) {
          vis.snapFlash = Math.max(0, vis.snapFlash - delta * 2.6);
        }

        const emissiveStrength = vis.snapFlash * 0.25 + (isSelected ? 0.08 : isHovered ? 0.04 : 0);
        if (vis.snapFlash > 0.01) {
          vis.material.emissive.setHex(0x10b981);
        } else {
          vis.material.emissive.setHex(0xffffff);
        }
        vis.material.emissiveIntensity = emissiveStrength;
      }

      // Snap confirmation ring pulse
      if (snapRingMesh.visible) {
        snapRingMat.opacity = Math.max(0, snapRingMat.opacity - delta * 2.2);
        const s = snapRingMesh.scale.x + delta * 0.45;
        snapRingMesh.scale.setScalar(s);
        if (snapRingMat.opacity <= 0.01) {
          snapRingMesh.visible = false;
        }
      }

      // Contact shadow adjusts slightly depending on mode
      shadowPlane.position.y = curMode === 'assembly' ? -0.22 : -0.68;
      shadowPlaneMat.opacity = curMode === 'assembly' ? 0.45 : 0.72;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      controls.removeEventListener('start', handleControlStart);
      controls.dispose();

      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', handleResize);

      tileVisuals.forEach((vis) => {
        vis.material.dispose();
        vis.undersideMaterial.dispose();
        (vis.outlineMesh.material as THREE.Material).dispose();
      });
      tileVisuals.clear();

      shadowPlane.geometry.dispose();
      shadowPlaneMat.dispose();
      shadowTex.dispose();
      plasticGrainTex.dispose();
      snapGhostMat.dispose();
      snapRingMat.dispose();
      envTarget.dispose();

      disposeCachedGeometries();
      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={containerRef} className="w-full h-full relative" />;
};

function getLayerPitch(explodeAmount: number): number {
  // 0.0 -> compact stacked (0.48), 0.5 -> reference exploded stack (0.64), 1.0 -> wide view (1.18)
  if (explodeAmount <= 0.5) {
    return THREE.MathUtils.lerp(0.47, 0.65, explodeAmount * 2);
  }
  return THREE.MathUtils.lerp(0.65, 1.18, (explodeAmount - 0.5) * 2);
}
