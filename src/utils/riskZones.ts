import { type CostWeights } from "../store/useMissionStore";

export type ZoneType = "red" | "yellow" | "green";

export interface RiskZone {
  type: ZoneType;
  x: number;
  z: number;
  radius: number;
}

export const riskZones: RiskZone[] = [
  // Red: No-fly zones (e.g. government, restricted)
  { type: "red", x: 30, z: 20, radius: 15 },
  { type: "red", x: -40, z: -30, radius: 12 },
  
  // Yellow: High-risk (e.g. heavy traffic, wind, crowds)
  { type: "yellow", x: -20, z: 40, radius: 20 },
  { type: "yellow", x: 50, z: -40, radius: 18 },
  
  // Green: Safe Landing Zones (Pads)
  { type: "green", x: 85, z: 70, radius: 8 },
  { type: "green", x: -85, z: -70, radius: 8 },
  { type: "green", x: -85, z: 70, radius: 8 },
  { type: "green", x: 85, z: -70, radius: 8 },
];

export function getRiskPenalty(x: number, z: number, weights: CostWeights): { penalty: number, isBlocked: boolean, riskScoreAccumulator: number } {
  let penalty = 0;
  let riskScoreAccumulator = 0;
  for (const zone of riskZones) {
    const distSq = (x - zone.x) * (x - zone.x) + (z - zone.z) * (z - zone.z);
    if (distSq <= zone.radius * zone.radius) {
      if (zone.type === "red") {
        return { penalty: Infinity, isBlocked: true, riskScoreAccumulator: 100 };
      }
      if (zone.type === "yellow") {
        penalty += weights.riskPenalty * 3; // base penalty multiplier
        riskScoreAccumulator += 5; // arbitrary unit for score keeping
      }
    }
  }
  return { penalty, isBlocked: false, riskScoreAccumulator };
}

export function getNearestSafeZone(x: number, z: number): RiskZone | null {
  let nearest: RiskZone | null = null;
  let minDist = Infinity;
  for (const zone of riskZones) {
    if (zone.type === "green") {
      const dist = Math.hypot(x - zone.x, z - zone.z);
      if (dist < minDist) {
        minDist = dist;
        nearest = zone;
      }
    }
  }
  return nearest;
}
