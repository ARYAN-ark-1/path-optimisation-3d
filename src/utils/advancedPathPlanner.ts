import { Box3, Vector3, CatmullRomCurve3 } from "three";
import { type CostWeights, type AlgorithmType, type MissionType, DELIVERY_ALTITUDE_UNITS, MEDICAL_ALTITUDE_LIMIT, MEDICAL_TURN_PENALTY, MEDICAL_MAX_SPEED } from "../store/useMissionStore";
import { getRiskPenalty } from "./riskZones";
import { WorldModel, mapBounds } from "../algorithms/worldModel";

export type PathResult = {
  raw2D: [number, number, number][];
  raw3D: [number, number, number][];
  metrics: {
    actualDistance: number;
    actualRisk: number;
    timeMs: number;
    nodesExplored: number;
    status: string;
    algorithm: string;
    failReason?: string;
    validationStatus?: string;
    fallbackUsed?: boolean;
  };
} | { error: string };

const MAX_DRONE_ALTITUDE = 90;
const ALTITUDE_LAYERS = [10, 20, 35, 50, 70, 90];
const DELIVERY_ALTITUDE_LAYERS = [DELIVERY_ALTITUDE_UNITS]; // ~15 ft, single low layer
const DELIVERY_EXTENDED_LAYERS = [DELIVERY_ALTITUDE_UNITS, 15, 25]; // used if low altitude has obstacles

type GridMeta = {
  cols: number;
  rows: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cellW: number;
  cellD: number;
  cellCenter: (i: number, j: number) => Vector3;
  clearanceAt: (i: number, j: number) => number;
};

function buildGrid(minX: number, maxX: number, minZ: number, maxZ: number, cellSize: number, obstacles: Box3[]): GridMeta {
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const cols = Math.max(3, Math.ceil(width / cellSize));
  const rows = Math.max(3, Math.ceil(depth / cellSize));
  const cellW = width / cols;
  const cellD = depth / rows;

  const clearance: number[][] = Array.from({ length: rows }).map(() => Array.from({ length: cols }).map(() => 0));

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const cx = minX + (i + 0.5) * cellW;
      const cz = minZ + (j + 0.5) * cellD;
      const cellMin = new Vector3(cx - cellW / 2, 0, cz - cellD / 2);
      const cellMax = new Vector3(cx + cellW / 2, 200, cz + cellD / 2);
      const cellBox = new Box3(cellMin, cellMax);
      let top = 0;
      for (const b of obstacles) {
        if (b.intersectsBox(cellBox) || b.containsPoint(cellMin) || b.containsPoint(cellMax)) {
          top = Math.max(top, b.max.y);
        }
      }
      clearance[j][i] = top;
    }
  }

  return {
    cols, rows, minX, maxX, minZ, maxZ, cellW, cellD,
    cellCenter: (i: number, j: number) => new Vector3(minX + (i + 0.5) * cellW, 0, minZ + (j + 0.5) * cellD),
    clearanceAt: (i: number, j: number) => {
      if (i < 0 || j < 0 || i >= cols || j >= rows) return Infinity;
      return clearance[j][i];
    },
  };
}

function worldToGrid(pos: Vector3, meta: GridMeta) {
  const relX = pos.x - meta.minX;
  const relZ = pos.z - meta.minZ;
  const i = Math.floor(relX / meta.cellW);
  const j = Math.floor(relZ / meta.cellD);
  if (i < 0 || j < 0 || i >= meta.cols || j >= meta.rows) return null;
  return { i, j };
}

function k(i: number, j: number, l: number) {
  return `${i},${j},${l}`;
}

function findNearestValidCell(i: number, j: number, meta: GridMeta, weights?: CostWeights): { i: number, j: number } | null {
  const queue = [{ i, j, dist: 0 }];
  const visited = new Set<string>();
  visited.add(`${i},${j}`);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.dist > 20) return null; // limit search radius
    
    const center = meta.cellCenter(curr.i, curr.j);
    let blockedByRisk = false;
    if (weights) {
       blockedByRisk = getRiskPenalty(center.x, center.z, weights).isBlocked;
    }
    const blockedByBuilding = meta.clearanceAt(curr.i, curr.j) >= MAX_DRONE_ALTITUDE;

    if (!blockedByRisk && !blockedByBuilding) {
      return { i: curr.i, j: curr.j };
    }

    const neighbors = [
      [curr.i+1, curr.j], [curr.i-1, curr.j], [curr.i, curr.j+1], [curr.i, curr.j-1]
    ];

    for (const [ni, nj] of neighbors) {
      if (ni >= 0 && nj >= 0 && ni < meta.cols && nj < meta.rows) {
        const key = `${ni},${nj}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push({ i: ni, j: nj, dist: curr.dist + 1 });
        }
      }
    }
  }
  return null;
}

export function validatePathSegment(p1: Vector3, p2: Vector3, expandedBoxes: Box3[]): boolean {
  const dist = p1.distanceTo(p2);
  const steps = Math.max(2, Math.ceil(dist)); // sample every 1 unit
  const temp = new Vector3();
  for (let i = 0; i <= steps; i++) {
    temp.lerpVectors(p1, p2, i / steps);
    for (const b of expandedBoxes) {
      if (b.containsPoint(temp)) return false;
    }
  }
  return true;
}

export function validatePath(path: Vector3[], expandedBoxes: Box3[]): boolean {
  for (let i = 0; i < path.length - 1; i++) {
    if (!validatePathSegment(path[i], path[i+1], expandedBoxes)) return false;
  }
  return true;
}

export function repairPath(path: Vector3[], expandedBoxes: Box3[]): Vector3[] | null {
  const repaired: Vector3[] = [];
  repaired.push(path[0]);
  
  for (let i = 0; i < path.length - 1; i++) {
    const p1 = path[i];
    const p2 = path[i+1];
    
    if (validatePathSegment(p1, p2, expandedBoxes)) {
      repaired.push(p2);
    } else {
      // Try injecting a higher altitude waypoint to hop over the obstacle
      const mid = new Vector3().addVectors(p1, p2).multiplyScalar(0.5);
      // find highest obstacle in that segment
      let maxH = Math.max(p1.y, p2.y);
      for (const b of expandedBoxes) {
        if (b.containsPoint(new Vector3(mid.x, b.max.y - 1, mid.z))) {
          maxH = Math.max(maxH, b.max.y);
        }
      }
      
      const hop = new Vector3(mid.x, Math.min(MAX_DRONE_ALTITUDE, maxH + 5), mid.z);
      if (validatePathSegment(p1, hop, expandedBoxes) && validatePathSegment(hop, p2, expandedBoxes)) {
        repaired.push(hop);
        repaired.push(p2);
      } else {
        return null; // repair failed
      }
    }
  }
  return repaired;
}

/**
 * Check if a cell has narrow gaps between buildings (delivery mode concern).
 * Returns true if buildings are close on opposite sides.
 */
function isNarrowGap(i: number, j: number, meta: GridMeta, _margin: number): boolean {
  // Check if adjacent cells in opposite directions both have tall buildings
  const cl = meta.clearanceAt(i - 1, j);
  const cr = meta.clearanceAt(i + 1, j);
  const ct = meta.clearanceAt(i, j - 1);
  const cb = meta.clearanceAt(i, j + 1);

  const thresholdH = DELIVERY_ALTITUDE_UNITS + 3;
  // Narrow horizontal gap
  if (cl > thresholdH && cr > thresholdH) return true;
  // Narrow vertical gap
  if (ct > thresholdH && cb > thresholdH) return true;
  return false;
}

/**
 * Multi-layer A* with MISSION-SPECIFIC cost functions.
 * 
 * A* formula: f(n) = g(n) + h(n)
 * 
 * Delivery g(n):
 *   g(n) += 1.2 * moveDistance + 2.0 * energyIncrement + 3.0 * riskAt(n)
 *           + 2.5 * narrowGapPenalty(n) + 1.5 * |altitude(n) - DELIVERY_ALTITUDE_UNITS|
 * 
 * Medical g(n):
 *   g(n) += 2.0 * moveDistance + 2.5 * turnPenalty + 3.0 * etaIncrement + 2.0 * riskAt(n)
 * 
 * Heuristic:
 *   h(n) = euclideanDistance(n, goal)
 *   Medical: h(n) = euclideanDistance(n, goal) / MEDICAL_MAX_SPEED
 */
function runMultiLayerAStar(
  startNode: { i: number, j: number }, 
  endNode: { i: number, j: number }, 
  meta: GridMeta, 
  weights: CostWeights | undefined, 
  algorithm: AlgorithmType,
  safetyMargin: number,
  missionType?: MissionType
): { raw3D: [number, number, number][], dist: number, risk: number, explored: number, altitudeWarning?: string } | null {
  
  // Determine altitude layers based on mission
  let altLayers = ALTITUDE_LAYERS;
  let altitudeWarning: string | undefined;
  
  if (missionType === "Delivery") {
    // Start with delivery-only altitude
    altLayers = DELIVERY_ALTITUDE_LAYERS;
  } else if (missionType === "Medical") {
    // Medical can use all layers, prefer higher for directness
    altLayers = ALTITUDE_LAYERS;
  }
  
  const maxAlt = missionType === "Medical" ? MEDICAL_ALTITUDE_LIMIT : MAX_DRONE_ALTITUDE;
  
  const open: string[] = [];
  const g = new Map<string, number>();
  const f = new Map<string, number>();
  const cameFrom = new Map<string, string>();
  
  const pathDist = new Map<string, number>();
  const pathRiskScore = new Map<string, number>();
  
  let explored = 0;

  // Find lowest valid layer for start
  let startLayer = 0;
  while (startLayer < altLayers.length && meta.clearanceAt(startNode.i, startNode.j) + safetyMargin > altLayers[startLayer]) {
    startLayer++;
  }
  
  // If delivery mode and no valid layer at low altitude, try extended layers
  if (startLayer >= altLayers.length && missionType === "Delivery") {
    altLayers = DELIVERY_EXTENDED_LAYERS;
    startLayer = 0;
    while (startLayer < altLayers.length && meta.clearanceAt(startNode.i, startNode.j) + safetyMargin > altLayers[startLayer]) {
      startLayer++;
    }
    if (startLayer < altLayers.length) {
      altitudeWarning = "Altitude increased for obstacle clearance.";
    }
  }
  
  if (startLayer >= altLayers.length) return null;

  // End node targets lowest possible layer, but heuristic will guide it.
  const startKey = k(startNode.i, startNode.j, startLayer);
  g.set(startKey, 0);
  f.set(startKey, Math.hypot(startNode.i - endNode.i, startNode.j - endNode.j)); // 2D heuristic initially
  pathDist.set(startKey, 0);
  pathRiskScore.set(startKey, 0);
  open.push(startKey);

  const closed = new Set<string>();

  while (open.length > 0 && explored < 20000) {
    explored++;
    open.sort((a, b) => (f.get(a) ?? Infinity) - (f.get(b) ?? Infinity));
    const current = open.shift()!;
    const [ci, cj, cl] = current.split(",").map(Number);
    
    if (ci === endNode.i && cj === endNode.j) {
      // Reconstruct path
      const rev: [number, number, number][] = [];
      let cur: string | undefined = current;
      while (cur) {
        const [pi, pj, pl] = cur.split(",").map(Number);
        const center = meta.cellCenter(pi, pj);
        rev.push([center.x, altLayers[pl], center.z]);
        cur = cameFrom.get(cur);
      }
      rev.reverse();
      return { 
        raw3D: rev, 
        dist: pathDist.get(current) ?? 0, 
        risk: pathRiskScore.get(current) ?? 0,
        explored,
        altitudeWarning,
      };
    }

    closed.add(current);
    
    const cAlt = altLayers[cl];
    
    // For delivery: prefer only horizontal moves, limit vertical
    const neighborOffsets = missionType === "Delivery" && altLayers.length === 1
      ? [
          [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], // Horizontal moves
          [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0] // Diagonal moves
        ]
      : [
          [0, 0, 1], [0, 0, -1], // Vertical moves
          [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], // Horizontal moves
          [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0] // Diagonal moves
        ];

    for (const [di, dj, dl] of neighborOffsets) {
      const ni = ci + di, nj = cj + dj, nl = cl + dl;
      if (ni < 0 || nj < 0 || ni >= meta.cols || nj >= meta.rows) continue;
      if (nl < 0 || nl >= altLayers.length) continue;
      
      const nKey = k(ni, nj, nl);
      if (closed.has(nKey)) continue;

      const nAlt = altLayers[nl];
      if (nAlt > maxAlt) continue;
      
      // Collision check
      const clearance = meta.clearanceAt(ni, nj);
      if (clearance + safetyMargin > nAlt) continue; // Building collision
      
      const cellCenter = meta.cellCenter(ni, nj);
      let accumulatedRisk = 0;
      let riskPenalty = 0;
      
      if (weights) {
        const riskData = getRiskPenalty(cellCenter.x, cellCenter.z, weights);
        if (riskData.isBlocked) continue;
        accumulatedRisk = riskData.riskScoreAccumulator;
        riskPenalty = riskData.penalty;
      }

      // ═══════════════════════════════════════════════════════════
      // MISSION-SPECIFIC COST FUNCTIONS
      // ═══════════════════════════════════════════════════════════

      let stepCost: number;
      const moveDistance = Math.hypot(di * meta.cellW, dj * meta.cellD);
      const altDiff = Math.abs(nAlt - cAlt);

      if (missionType === "Delivery") {
        // ── Delivery A* g(n) ──────────────────────────────────────
        // g(n) += 1.2 * moveDistance + 2.0 * energyIncrement
        //       + 3.0 * riskAt(n) + 2.5 * narrowGapPenalty(n)
        //       + 1.5 * |altitude(n) - DELIVERY_ALTITUDE_UNITS|
        const energyIncrement = moveDistance + altDiff * 2.5;
        const ngp = isNarrowGap(ni, nj, meta, safetyMargin) ? 2.5 : 0;
        const altDeviation = Math.abs(nAlt - DELIVERY_ALTITUDE_UNITS);

        stepCost = 1.2 * moveDistance
                 + 2.0 * energyIncrement
                 + 3.0 * riskPenalty
                 + 2.5 * ngp
                 + 1.5 * altDeviation;

      } else if (missionType === "Medical") {
        // ── Medical A* g(n) ───────────────────────────────────────
        // g(n) += 2.0 * moveDistance + 2.5 * turnPenalty
        //       + 3.0 * etaIncrement + 2.0 * riskAt(n)
        let turnPenalty = 0;
        const parent = cameFrom.get(current);
        if (parent) {
          const [pi, pj] = parent.split(",").map(Number);
          if (di !== 0 || dj !== 0) {
            if ((ci - pi) !== di || (cj - pj) !== dj) turnPenalty = MEDICAL_TURN_PENALTY;
          }
        }
        const effectiveSpeed = 12 * MEDICAL_MAX_SPEED;
        const etaIncrement = moveDistance / effectiveSpeed;

        stepCost = 2.0 * moveDistance
                 + 2.5 * turnPenalty
                 + 3.0 * etaIncrement
                 + 2.0 * riskPenalty;

      } else if (algorithm === "energyAstar") {
        // ── Energy-Aware A* (generic) ─────────────────────────────
        let turnPenalty = 0;
        const parent = cameFrom.get(current);
        if (parent) {
           const [pi, pj] = parent.split(",").map(Number);
           if (di !== 0 || dj !== 0) {
             if ((ci - pi) !== di || (cj - pj) !== dj) turnPenalty = weights?.turnCost ?? 0;
           }
        }
        const baseDist = di === 0 && dj === 0 ? 0 : moveDistance * (weights?.distanceCost ?? 1);
        stepCost = baseDist + (altDiff * (weights?.altitudeCost ?? 1)) + turnPenalty + riskPenalty;
      } else {
        // ── Standard A* ───────────────────────────────────────────
        stepCost = moveDistance + altDiff + riskPenalty;
      }

      const tentativeG = (g.get(current) ?? Infinity) + stepCost;
      const tentativeDist = (pathDist.get(current) ?? 0) + Math.hypot(di * meta.cellW, dj * meta.cellD, altDiff);
      const tentativeRisk = (pathRiskScore.get(current) ?? 0) + accumulatedRisk;

      if (tentativeG < (g.get(nKey) ?? Infinity)) {
        cameFrom.set(nKey, current);
        g.set(nKey, tentativeG);
        
        // ── Heuristic ─────────────────────────────────────────────
        const dx = (ni - endNode.i) * meta.cellW;
        const dz = (nj - endNode.j) * meta.cellD;
        const dy = Math.max(0, altLayers[0] - nAlt);
        let h = Math.sqrt(dx*dx + dz*dz + dy*dy);
        
        // Medical heuristic: h(n) = euclideanDistance / MEDICAL_MAX_SPEED
        if (missionType === "Medical") {
          h = h / MEDICAL_MAX_SPEED;
        }
        
        f.set(nKey, tentativeG + h);
        pathDist.set(nKey, tentativeDist);
        pathRiskScore.set(nKey, tentativeRisk);
        if (!open.includes(nKey)) open.push(nKey);
      }
    }
  }

  return null;
}

export function findAdvancedPath(
  start: Vector3,
  end: Vector3,
  cellSize: number,
  obstacles: Box3[],
  weights?: CostWeights,
  algorithm: AlgorithmType = "energyAstar",
  missionType?: MissionType
): PathResult {
  const t0 = performance.now();
  let minX = -100, maxX = 100, minZ = -85, maxZ = 85;
  if (obstacles.length > 0) {
    minX = Infinity; maxX = -Infinity; minZ = Infinity; maxZ = -Infinity;
    for (const b of obstacles) {
      minX = Math.min(minX, b.min.x); maxX = Math.max(maxX, b.max.x);
      minZ = Math.min(minZ, b.min.z); maxZ = Math.max(maxZ, b.max.z);
    }
    const padX = Math.max(20, (maxX - minX) * 0.12);
    const padZ = Math.max(20, (maxZ - minZ) * 0.12);
    minX -= padX; maxX += padX; minZ -= padZ; maxZ += padZ;
  }

  // Use the provided cellSize
  const meta = buildGrid(minX, maxX, minZ, maxZ, cellSize, obstacles);
  
  let s = worldToGrid(start, meta);
  let e = worldToGrid(end, meta);
  
  if (!s || !e) return { error: "Start or End point is outside the city bounds." };

  let status = "Found";
  
  // Validate and auto-correct start/end points
  const sRisk = weights ? getRiskPenalty(start.x, start.z, weights).isBlocked : false;
  const sBlocked = meta.clearanceAt(s.i, s.j) >= MAX_DRONE_ALTITUDE;
  if (sRisk || sBlocked) {
    const fallbackS = findNearestValidCell(s.i, s.j, meta, weights);
    if (!fallbackS) return { error: "Start point is trapped and cannot be adjusted." };
    s = fallbackS;
    status = "Adjusted";
  }

  const eRisk = weights ? getRiskPenalty(end.x, end.z, weights).isBlocked : false;
  const eBlocked = meta.clearanceAt(e.i, e.j) >= MAX_DRONE_ALTITUDE;
  if (eRisk || eBlocked) {
    const fallbackE = findNearestValidCell(e.i, e.j, meta, weights);
    if (!fallbackE) return { error: "End point is trapped and cannot be adjusted." };
    e = fallbackE;
    status = "Adjusted";
  }

  // Fallback cascade
  let result = runMultiLayerAStar(s, e, meta, weights, algorithm, 8, missionType); // Standard safety margin
  let algoUsed = missionType === "Delivery" ? "Layered 3D A* (Delivery)" : missionType === "Medical" ? "Layered 3D A* (Medical)" : "Layered 3D A*";
  let altitudeWarning: string | undefined;

  if (result?.altitudeWarning) {
    altitudeWarning = result.altitudeWarning;
  }

  if (!result && missionType === "Delivery") {
    // Delivery fallback: try with extended altitude layers
    status = "Fallback Used";
    algoUsed = "Layered 3D A* (Delivery Extended)";
    altitudeWarning = "Altitude increased for obstacle clearance.";
    result = runMultiLayerAStar(s, e, meta, weights, algorithm, 2, undefined); // fall back to normal routing
  }

  if (!result) {
    // Fallback 1: Relaxed Safety Margin
    status = "Fallback Used";
    algoUsed = "Layered 3D A* (Relaxed)";
    result = runMultiLayerAStar(s, e, meta, weights, algorithm, 2);
  }

  if (!result) {
    // Fallback 2: Direct High-Altitude Route
    status = "Fallback Used";
    algoUsed = "Direct High-Altitude";
    const sC = meta.cellCenter(s.i, s.j);
    const eC = meta.cellCenter(e.i, e.j);
    const topAlt = ALTITUDE_LAYERS[ALTITUDE_LAYERS.length - 1];
    
    // Check if direct line crosses Red Zones
    if (weights && (getRiskPenalty(sC.x, sC.z, weights).isBlocked || getRiskPenalty(eC.x, eC.z, weights).isBlocked)) {
       return { error: "Path blocked by vast No-Fly zones. Fallbacks exhausted." };
    }

    result = {
      raw3D: [
        [sC.x, ALTITUDE_LAYERS[0], sC.z],
        [sC.x, topAlt, sC.z],
        [eC.x, topAlt, eC.z],
        [eC.x, ALTITUDE_LAYERS[0], eC.z]
      ],
      dist: Math.hypot(sC.x - eC.x, sC.z - eC.z) + (topAlt * 2),
      risk: 50,
      explored: 4
    };
  }

  const t1 = performance.now();
  
  // For delivery mode: prepend vertical takeoff and append vertical landing
  let finalRaw3D = result.raw3D;
  if (missionType === "Delivery") {
    const firstAlt = finalRaw3D[0][1];
    const lastAlt = finalRaw3D[finalRaw3D.length - 1][1];
    // Vertical takeoff from ground
    finalRaw3D = [
      [start.x, 0.5, start.z],
      [start.x, firstAlt, start.z],
      ...finalRaw3D,
      [end.x, lastAlt, end.z],
      [end.x, 0.5, end.z], // Vertical landing
    ];
  }

  const raw2D = finalRaw3D.map(p => [p[0], 0, p[2]] as [number, number, number]);

  return {
    raw2D,
    raw3D: finalRaw3D,
    metrics: {
      actualDistance: result.dist,
      actualRisk: result.risk,
      timeMs: t1 - t0,
      nodesExplored: result.explored,
      status: altitudeWarning ? `${status} ⚠` : status,
      algorithm: algoUsed,
      failReason: altitudeWarning,
      fallbackUsed: status === "Fallback Used",
    }
  };
}

export function smoothPathSafely(path: Vector3[], expandedBoxes: Box3[], weights?: CostWeights): Vector3[] {
  if (path.length < 2) return path;
  const curve = new CatmullRomCurve3(path, false, "catmullrom", 0.45);
  const smooth = curve.getPoints(300);
  
  let isValid = true;
  for (let i = 0; i < smooth.length; i += 2) { 
    const v = smooth[i];
    if (weights && getRiskPenalty(v.x, v.z, weights).isBlocked) { isValid = false; break; }
    for (const b of expandedBoxes) {
      if (b.containsPoint(v)) { isValid = false; break; }
    }
    if (!isValid) break;
  }
  return isValid ? smooth : path;
}

export function getNearestValidGroundPoint(pos: Vector3, weights?: CostWeights): Vector3 {
  const world = new WorldModel(weights || { distanceCost: 1, altitudeCost: 1, turnCost: 1, riskPenalty: 1 });
  if (world.isValidGroundPoint(pos.x, pos.z)) return new Vector3(pos.x, 1.5, pos.z);

  // Spiral search
  let radius = 1;
  let angle = 0;
  while (radius < 50) {
    const nx = pos.x + Math.cos(angle) * radius;
    const nz = pos.z + Math.sin(angle) * radius;
    if (world.isValidGroundPoint(nx, nz)) return new Vector3(nx, 1.5, nz);
    angle += Math.PI / 4;
    if (angle >= Math.PI * 2) {
      angle = 0;
      radius += 2;
    }
  }
  return pos;
}


export function generateRandomValidMission(weights?: CostWeights): { start: Vector3, end: Vector3 } | null {
  const world = new WorldModel(weights || { distanceCost: 1, altitudeCost: 1, turnCost: 1, riskPenalty: 1 });
  
  // collect all valid ground cells by sampling grid points
  const validCells: {x: number, z: number}[] = [];
  for (let x = mapBounds.minX; x <= mapBounds.maxX; x += 10) {
    for (let z = mapBounds.minZ; z <= mapBounds.maxZ; z += 10) {
      if (world.isValidGroundPoint(x, z)) {
        validCells.push({ x, z });
      }
    }
  }
  
  if (validCells.length < 2) return null;
  
  for (let tries = 0; tries < 100; tries++) {
    const s = validCells[Math.floor(Math.random() * validCells.length)];
    const e = validCells[Math.floor(Math.random() * validCells.length)];
    
    const dist = Math.hypot(s.x - e.x, s.z - e.z);
    if (dist > 30) {
      return { start: new Vector3(s.x, 1.5, s.z), end: new Vector3(e.x, 1.5, e.z) };
    }
  }
  
  // fallback
  const s = validCells[0];
  const e = validCells[validCells.length - 1];
  return { start: new Vector3(s.x, 1.5, s.z), end: new Vector3(e.x, 1.5, e.z) };
}
