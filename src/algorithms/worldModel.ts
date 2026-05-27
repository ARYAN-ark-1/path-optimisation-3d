import { Box3, Vector3 } from "three";
import { type Vec3, type PlannerOptions } from "./types";
import { getRiskPenalty } from "../utils/riskZones";
import { type CostWeights } from "../store/useMissionStore";

export const DRONE_RADIUS = 2;
export const SAFETY_MARGIN = 4;
export const VERTICAL_CLEARANCE = 4;
export const SEGMENT_SAMPLE_STEP = 2;

export const MAP_SIZE = 300;
export const ROAD_WIDTH = 14;
export const BLOCK_SIZE = 50;

export interface BuildingData {
  id: string;
  center: Vec3;
  size: Vec3;
  height: number;
  box: Box3;
  expandedBox: Box3;
  color: string;
}

export interface RoadData {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface SafeZoneData {
  x: number;
  z: number;
  radius: number;
  type: "hospital" | "delivery" | "park";
}

// Global static world arrays
export const buildings: BuildingData[] = [];
export const roads: RoadData[] = [];
export const safeZones: SafeZoneData[] = [];
export const mapBounds = { minX: -MAP_SIZE / 2, maxX: MAP_SIZE / 2, minZ: -MAP_SIZE / 2, maxZ: MAP_SIZE / 2 };

// Deterministic RNG
function rng(seed: number) {
  return () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
}

// Generate the city ONCE
export function generateWorld() {
  buildings.length = 0;
  roads.length = 0;
  safeZones.length = 0;

  const rand = rng(4242);
  const halfMap = MAP_SIZE / 2;
  const numBlocks = Math.floor(MAP_SIZE / BLOCK_SIZE);
  const startOffset = -halfMap + BLOCK_SIZE / 2;

  // Generate Roads
  for (let i = 0; i <= numBlocks; i++) {
    const pos = -halfMap + i * BLOCK_SIZE;
    // Horizontal roads
    roads.push({ x: 0, z: pos, width: MAP_SIZE + 20, depth: ROAD_WIDTH });
    // Vertical roads
    roads.push({ x: pos, z: 0, width: ROAD_WIDTH, depth: MAP_SIZE + 20 });
  }

  // Generate Blocks
  for (let r = 0; r < numBlocks; r++) {
    for (let c = 0; c < numBlocks; c++) {
      const cx = startOffset + c * BLOCK_SIZE;
      const cz = startOffset + r * BLOCK_SIZE;
      
      const randVal = rand();
      
      if (randVal < 0.1) {
        // Hospital / Major Landing Pad (10%)
        safeZones.push({ x: cx, z: cz, radius: 10, type: "hospital" });
      } else if (randVal < 0.25) {
        // Park / Open Plaza (15%)
        safeZones.push({ x: cx, z: cz, radius: 15, type: "park" });
      } else if (randVal < 0.35) {
        // Delivery Hub
        safeZones.push({ x: cx, z: cz, radius: 8, type: "delivery" });
      } else {
        // Buildings (65%)
        const numB = 1 + Math.floor(rand() * 2); // 1 to 2 buildings max per block
        for (let b = 0; b < numB; b++) {
          const w = (BLOCK_SIZE - ROAD_WIDTH - 8) * (0.5 + rand() * 0.5);
          const d = (BLOCK_SIZE - ROAD_WIDTH - 8) * (0.5 + rand() * 0.5);
          
          let h = 8 + rand() * 10; // Low
          if (rand() > 0.6) h = 20 + rand() * 20; // Medium
          if (rand() > 0.9) h = 45 + rand() * 25; // High

          const bx = cx + (rand() - 0.5) * 10;
          const bz = cz + (rand() - 0.5) * 10;

          const shades = ["#6b6b6b", "#5b6368", "#7b6f65", "#4a4a4a"];
          const color = shades[Math.floor(rand() * shades.length)];

          const min = new Vector3(bx - w / 2, 0, bz - d / 2);
          const max = new Vector3(bx + w / 2, h, bz + d / 2);
          const box = new Box3(min, max);

          const expandedMin = new Vector3(
            min.x - (DRONE_RADIUS + SAFETY_MARGIN),
            0,
            min.z - (DRONE_RADIUS + SAFETY_MARGIN)
          );
          const expandedMax = new Vector3(
            max.x + (DRONE_RADIUS + SAFETY_MARGIN),
            max.y + VERTICAL_CLEARANCE,
            max.z + (DRONE_RADIUS + SAFETY_MARGIN)
          );
          const expandedBox = new Box3(expandedMin, expandedMax);

          buildings.push({
            id: `b_${r}_${c}_${b}`,
            center: { x: bx, y: h / 2, z: bz },
            size: { x: w, y: h, z: d },
            height: h,
            box,
            expandedBox,
            color
          });
        }
      }
    }
  }
}

// Generate the world on load
generateWorld();

export class WorldModel {
  private weights: CostWeights;

  constructor(weights: CostWeights) {
    this.weights = weights;
  }

  isCollision3D(p: Vec3, useExpanded: boolean = true): boolean {
    const pt = new Vector3(p.x, p.y, p.z);
    for (const b of buildings) {
      if (useExpanded) {
        if (b.expandedBox.containsPoint(pt)) return true;
      } else {
        if (b.box.containsPoint(pt)) return true;
      }
    }
    return false;
  }

  isInsideBuildingFootprint(x: number, z: number): boolean {
    for (const b of buildings) {
      if (x > b.expandedBox.min.x && x < b.expandedBox.max.x && z > b.expandedBox.min.z && z < b.expandedBox.max.z) {
        return true;
      }
    }
    return false;
  }

  getBuildingHeightAt(x: number, z: number): number {
    let maxH = 0;
    for (const b of buildings) {
      if (x > b.box.min.x && x < b.box.max.x && z > b.box.min.z && z < b.box.max.z) {
        maxH = Math.max(maxH, b.height);
      }
    }
    return maxH;
  }

  isNoFly(p: Vec3): boolean {
    return getRiskPenalty(p.x, p.z, this.weights).isBlocked;
  }

  riskAt(p: Vec3): number {
    if (this.isNoFly(p)) return 1000;
    return getRiskPenalty(p.x, p.z, this.weights).riskScoreAccumulator;
  }

  isValidGroundPoint(x: number, z: number): boolean {
    if (x < mapBounds.minX || x > mapBounds.maxX || z < mapBounds.minZ || z > mapBounds.maxZ) return false;
    if (this.isInsideBuildingFootprint(x, z)) return false;
    if (this.isNoFly({ x, y: 0, z })) return false;
    return true;
  }

  isValidAirPoint(p: Vec3, options: PlannerOptions): boolean {
    if (p.y > options.maxAltitude || p.y < 3) return false;
    if (p.x < mapBounds.minX || p.x > mapBounds.maxX || p.z < mapBounds.minZ || p.z > mapBounds.maxZ) return false;
    return !this.isCollision3D(p, true) && !this.isNoFly(p);
  }

  sampleSegment(a: Vec3, b: Vec3, step: number = SEGMENT_SAMPLE_STEP): Vec3[] {
    const vA = new Vector3(a.x, a.y, a.z);
    const vB = new Vector3(b.x, b.y, b.z);
    const dist = vA.distanceTo(vB);
    const steps = Math.max(2, Math.ceil(dist / step));
    const points: Vec3[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      points.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
    return points;
  }

  isSegmentSafe(a: Vec3, b: Vec3, options: PlannerOptions): boolean {
    const points = this.sampleSegment(a, b, SEGMENT_SAMPLE_STEP);
    for (const p of points) {
      if (!this.isValidAirPoint(p, options)) return false;
    }
    return true;
  }
}
