import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SensoryPatternId, TILE_HEIGHT } from '../types/mat';

const BEVEL_SIZE = 0.022;
const BEVEL_THICKNESS = 0.026;
const BASE_HALF = 1.0 - BEVEL_SIZE; // 0.978 -> beveled outer flat wall at 1.000
const TAB_OUT_SHAPE = 0.12; // -> beveled tip at 1.120
const NOTCH_IN_SHAPE = 0.128; // -> beveled back wall at 0.872 (0.008 clearance vs 0.880 neighbor tip)

// 4 segment centers along each 2.0-unit edge
const SEG_CENTERS = [-0.73, -0.245, 0.245, 0.73];
const TAB_HALF_W = 0.18; // -> beveled width 0.404
const NOTCH_HALF_W = 0.232; // -> beveled opening 0.420 (0.008 clearance per side)
const CHAMFER = 0.026;

type EdgeFeature = 'tab' | 'notch';

/**
 * Helper to trace one edge of the interlocking tile shape in CCW order.
 */
function traceEdge(
  shape: THREE.Shape,
  axis: 'x' | 'y',
  fixedCoord: number,
  dir: 1 | -1, // 1 = increasing along axis, -1 = decreasing along axis
  outSign: 1 | -1, // normal pointing outward from tile center
  features: [EdgeFeature, EdgeFeature, EdgeFeature, EdgeFeature],
) {
  const orderedIndices = dir === 1 ? [0, 1, 2, 3] : [3, 2, 1, 0];

  const emitPoint = (along: number, normalOffset: number) => {
    const coord = fixedCoord + outSign * normalOffset;
    if (axis === 'x') {
      shape.lineTo(along, coord);
    } else {
      shape.lineTo(coord, along);
    }
  };

  for (const idx of orderedIndices) {
    const c = SEG_CENTERS[idx];
    const f = features[idx];
    const hw = f === 'tab' ? TAB_HALF_W : NOTCH_HALF_W;
    const offset = f === 'tab' ? TAB_OUT_SHAPE : -NOTCH_IN_SHAPE;

    const pStart = c - dir * hw;
    const pInnerStart = c - dir * (hw - CHAMFER);
    const pInnerEnd = c + dir * (hw - CHAMFER);
    const pEnd = c + dir * hw;

    emitPoint(pStart, 0);
    emitPoint(pInnerStart, offset);
    emitPoint(pInnerEnd, offset);
    emitPoint(pEnd, 0);
  }
}

function createTileBaseShape(): THREE.Shape {
  const shape = new THREE.Shape();

  // Corner start: bottom-left in 2D shape (-BASE_HALF, -BASE_HALF) -> (-x, +z in 3D)
  shape.moveTo(-BASE_HALF, -BASE_HALF);

  // 1. South edge (sy = -BASE_HALF, moving -x -> +x, outward is -sy):
  // [notch, tab, notch, tab] -> puts a TAB near frontmost corner (+x, +z)
  traceEdge(shape, 'x', -BASE_HALF, 1, -1, ['notch', 'tab', 'notch', 'tab']);
  shape.lineTo(BASE_HALF, -BASE_HALF);

  // 2. East edge (sx = +BASE_HALF, moving -sy -> +sy, outward is +sx):
  // [tab, notch, tab, notch] -> puts a TAB near frontmost corner (+x, +z)
  traceEdge(shape, 'y', BASE_HALF, 1, 1, ['tab', 'notch', 'tab', 'notch']);
  shape.lineTo(BASE_HALF, BASE_HALF);

  // 3. North edge (sy = +BASE_HALF, moving +x -> -x, outward is +sy):
  // Exact complement of South at same X: [tab, notch, tab, notch]
  traceEdge(shape, 'x', BASE_HALF, -1, 1, ['tab', 'notch', 'tab', 'notch']);
  shape.lineTo(-BASE_HALF, BASE_HALF);

  // 4. West edge (sx = -BASE_HALF, moving +sy -> -sy, outward is -sx):
  // Exact complement of East at same Y: [notch, tab, notch, tab]
  traceEdge(shape, 'y', -BASE_HALF, -1, -1, ['notch', 'tab', 'notch', 'tab']);
  shape.lineTo(-BASE_HALF, -BASE_HALF);

  shape.closePath();
  return shape;
}

let cachedBaseGeometry: THREE.BufferGeometry | null = null;
let cachedUndersideGeometry: THREE.BufferGeometry | null = null;
let cachedOutlineGeometry: THREE.BufferGeometry | null = null;
const cachedPatternGeometries = new Map<SensoryPatternId, THREE.BufferGeometry>();

export function getTileBaseGeometry(): THREE.BufferGeometry {
  if (cachedBaseGeometry) return cachedBaseGeometry;

  const shape = createTileBaseShape();
  const extrudeDepth = TILE_HEIGHT - BEVEL_THICKNESS * 2;

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: BEVEL_THICKNESS,
    bevelSize: BEVEL_SIZE,
    bevelSegments: 4,
    curveSegments: 8,
  });

  // Rotate so shape X -> world X, shape Y -> world -Z, extrude Z -> world +Y
  geo.rotateX(-Math.PI / 2);
  // Center vertically so tile slab spans [-TILE_HEIGHT/2, +TILE_HEIGHT/2]
  geo.translate(0, -extrudeDepth / 2, 0);
  geo.computeVertexNormals();

  cachedBaseGeometry = geo;
  return geo;
}

/**
 * Molded underside structural grid ribs & corner anti-slip grip pads.
 * Clearly visible when rotating underneath or selecting the Bottom camera preset.
 */
export function getUndersideRibsGeometry(): THREE.BufferGeometry {
  if (cachedUndersideGeometry) return cachedUndersideGeometry;

  const parts: THREE.BufferGeometry[] = [];
  const bottomY = -TILE_HEIGHT / 2;

  // Molded underside perimeter collar
  const frameOuter = 0.78;
  const frameInner = 0.71;
  const frameShape = new THREE.Shape();
  frameShape.moveTo(-frameOuter, -frameOuter);
  frameShape.lineTo(frameOuter, -frameOuter);
  frameShape.lineTo(frameOuter, frameOuter);
  frameShape.lineTo(-frameOuter, frameOuter);
  frameShape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-frameInner, -frameInner);
  hole.lineTo(-frameInner, frameInner);
  hole.lineTo(frameInner, frameInner);
  hole.lineTo(frameInner, -frameInner);
  hole.closePath();
  frameShape.holes.push(hole);

  const frameGeo = new THREE.ExtrudeGeometry(frameShape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  frameGeo.rotateX(Math.PI / 2);
  frameGeo.translate(0, bottomY + 0.012, 0);
  parts.push(frameGeo);

  // Cross-grid reinforcement ribs inside underside
  const ribOffsets = [-0.46, 0, 0.46];
  for (const offset of ribOffsets) {
    const ribX = new THREE.BoxGeometry(1.44, 0.028, 0.035);
    ribX.translate(0, bottomY - 0.008, offset);
    parts.push(ribX);

    const ribZ = new THREE.BoxGeometry(0.035, 0.028, 1.44);
    ribZ.translate(offset, bottomY - 0.008, 0);
    parts.push(ribZ);
  }

  // 4 circular anti-slip corner grip rings + center mold sprue pad
  const padCoords: Array<[number, number, number]> = [
    [-0.56, -0.56, 0.11],
    [0.56, -0.56, 0.11],
    [-0.56, 0.56, 0.11],
    [0.56, 0.56, 0.11],
    [0, 0, 0.14],
  ];

  for (const [px, pz, r] of padCoords) {
    const ring = new THREE.CylinderGeometry(r, r * 1.05, 0.03, 20);
    ring.translate(px, bottomY - 0.01, pz);
    parts.push(ring);
  }

  // Normalize attributes before merging
  const normalized = parts.map((p) => {
    const nonIdx = p.index ? p.toNonIndexed() : p;
    nonIdx.deleteAttribute('uv');
    p.dispose();
    return nonIdx;
  });

  const merged = mergeGeometries(normalized, false);
  normalized.forEach((g) => g.dispose());
  merged.computeVertexNormals();

  cachedUndersideGeometry = merged;
  return merged;
}

// 4x4 grid centers inside the safe top surface [-0.85, +0.85]
const BUMP_CENTERS = [-0.71, -0.237, 0.237, 0.71];

function buildConicalSpikeUnit(): THREE.BufferGeometry {
  // Smooth rounded bullet/acorn conical spike matching the Purple top layer in reference
  const pts: THREE.Vector2[] = [];
  const height = 0.275;
  const baseR = 0.155;
  const steps = 16;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (t < 0.72) {
      const k = t / 0.72;
      const r = THREE.MathUtils.lerp(baseR, 0.046, Math.pow(k, 0.85));
      const y = k * (height * 0.82);
      pts.push(new THREE.Vector2(r, y));
    } else {
      const k = (t - 0.72) / 0.28;
      const angle = k * (Math.PI / 2);
      const r = Math.cos(angle) * 0.046;
      const y = height * 0.82 + Math.sin(angle) * (height * 0.18);
      pts.push(new THREE.Vector2(Math.max(0.0001, r), y));
    }
  }
  pts.push(new THREE.Vector2(0, height));

  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

function buildPebbleDomeUnit(): THREE.BufferGeometry {
  // Smooth rounded hemisphere pebble matching Blue layer
  const pts: THREE.Vector2[] = [];
  const radius = 0.18;
  const height = 0.165;
  const steps = 14;

  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * (Math.PI / 2);
    const r = Math.cos(angle) * radius;
    const y = Math.sin(angle) * height;
    pts.push(new THREE.Vector2(Math.max(0.0001, r), y));
  }
  pts.push(new THREE.Vector2(0, height));

  const geo = new THREE.LatheGeometry(pts, 22);
  geo.computeVertexNormals();
  return geo;
}

function buildRidgeBarUnit(): THREE.BufferGeometry {
  // Rounded rectangular pill protrusion matching Green layer
  const hw = 0.165;
  const hd = 0.072;
  const r = hd;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.absarc(hw - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(-hw + r, hd);
  shape.absarc(-hw + r, 0, r, Math.PI / 2, (Math.PI * 3) / 2, false);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.095,
    bevelEnabled: true,
    bevelThickness: 0.036,
    bevelSize: 0.025,
    bevelSegments: 4,
    curveSegments: 10,
  });

  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.02, 0);
  geo.computeVertexNormals();
  return geo;
}

function buildMassagePodUnit(): THREE.BufferGeometry {
  // Geometric rounded-square cushion + central spherical massage bump (Yellow/Orange layer)
  const s = 0.135;
  const cr = 0.045;
  const shape = new THREE.Shape();
  shape.moveTo(-s + cr, -s);
  shape.lineTo(s - cr, -s);
  shape.quadraticCurveTo(s, -s, s, -s + cr);
  shape.lineTo(s, s - cr);
  shape.quadraticCurveTo(s, s, s - cr, s);
  shape.lineTo(-s + cr, s);
  shape.quadraticCurveTo(-s, s, -s, s - cr);
  shape.lineTo(-s, -s + cr);
  shape.quadraticCurveTo(-s, -s, -s + cr, -s);

  const base = new THREE.ExtrudeGeometry(shape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 3,
    curveSegments: 6,
  });
  base.rotateX(-Math.PI / 2);
  base.translate(0, 0.01, 0);

  const dome = new THREE.SphereGeometry(0.115, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  dome.scale(1, 1.05, 1);
  dome.translate(0, 0.06, 0);

  const bNon = base.index ? base.toNonIndexed() : base;
  const dNon = dome.index ? dome.toNonIndexed() : dome;
  bNon.deleteAttribute('uv');
  dNon.deleteAttribute('uv');
  base.dispose();
  dome.dispose();

  const merged = mergeGeometries([bNon, dNon], false);
  bNon.dispose();
  dNon.dispose();
  merged.computeVertexNormals();
  return merged;
}

function buildAcupressureWaveUnit(): THREE.BufferGeometry {
  // Concentric soft cushion ring + raised center nub (Pink layer)
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.185, 0.0),
    new THREE.Vector2(0.18, 0.05),
    new THREE.Vector2(0.15, 0.11),
    new THREE.Vector2(0.115, 0.115),
    new THREE.Vector2(0.085, 0.075),
    new THREE.Vector2(0.06, 0.125),
    new THREE.Vector2(0.03, 0.16),
    new THREE.Vector2(0.0001, 0.17),
  ];

  const geo = new THREE.LatheGeometry(pts, 22);
  geo.computeVertexNormals();
  return geo;
}

export function getSensorySurfaceGeometry(patternId: SensoryPatternId): THREE.BufferGeometry {
  const existing = cachedPatternGeometries.get(patternId);
  if (existing) return existing;

  let template: THREE.BufferGeometry;
  switch (patternId) {
    case 'spikes':
      template = buildConicalSpikeUnit();
      break;
    case 'pebbles':
      template = buildPebbleDomeUnit();
      break;
    case 'ridges':
      template = buildRidgeBarUnit();
      break;
    case 'pods':
      template = buildMassagePodUnit();
      break;
    case 'waves':
      template = buildAcupressureWaveUnit();
      break;
  }

  const templateNonIdx = template.index ? template.toNonIndexed() : template;
  templateNonIdx.deleteAttribute('uv');
  if (templateNonIdx !== template) template.dispose();

  const instances: THREE.BufferGeometry[] = [];
  const topY = TILE_HEIGHT / 2 - 0.008; // Embed slightly into beveled top surface

  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const clone = templateNonIdx.clone();
      if (patternId === 'ridges' && (r + c) % 2 === 1) {
        clone.rotateY(Math.PI / 2);
      }
      clone.translate(BUMP_CENTERS[c], topY, BUMP_CENTERS[r]);
      instances.push(clone);
    }
  }

  templateNonIdx.dispose();

  const merged = mergeGeometries(instances, false);
  instances.forEach((g) => g.dispose());
  merged.computeVertexNormals();

  cachedPatternGeometries.set(patternId, merged);
  return merged;
}

/**
 * Clean outer selection ring slightly larger than the tile perimeter.
 */
export function getSelectionOutlineGeometry(): THREE.BufferGeometry {
  if (cachedOutlineGeometry) return cachedOutlineGeometry;

  const s = 1.15;
  const t = 0.045;
  const outer = new THREE.Shape();
  outer.moveTo(-s, -s);
  outer.lineTo(s, -s);
  outer.lineTo(s, s);
  outer.lineTo(-s, s);
  outer.closePath();

  const inner = new THREE.Path();
  inner.moveTo(-(s - t), -(s - t));
  inner.lineTo(-(s - t), s - t);
  inner.lineTo(s - t, s - t);
  inner.lineTo(s - t, -(s - t));
  inner.closePath();
  outer.holes.push(inner);

  const geo = new THREE.ShapeGeometry(outer);
  geo.rotateX(-Math.PI / 2);
  cachedOutlineGeometry = geo;
  return geo;
}

export function disposeCachedGeometries(): void {
  cachedBaseGeometry?.dispose();
  cachedBaseGeometry = null;
  cachedUndersideGeometry?.dispose();
  cachedUndersideGeometry = null;
  cachedOutlineGeometry?.dispose();
  cachedOutlineGeometry = null;
  cachedPatternGeometries.forEach((g) => g.dispose());
  cachedPatternGeometries.clear();
}
