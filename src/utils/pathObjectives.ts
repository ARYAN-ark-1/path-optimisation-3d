/**
 * pathObjectives.ts
 * 
 * All objective / cost functions for the SkyRoute AI planner.
 * Each function implements an explicit formula documented in comments.
 */

import { Vector3, Box3 } from "three";
import { type CostWeights, DELIVERY_ALTITUDE_UNITS, MEDICAL_MAX_SPEED } from "../store/useMissionStore";
import { getRiskPenalty } from "./riskZones";

// ─── Energy cost coefficients ─────────────────────────────────────────────────
const ENERGY_ALPHA = 1.0;   // distance weight
const ENERGY_BETA  = 2.5;   // altitude change weight
const ENERGY_GAMMA = 1.2;   // turn weight
const ENERGY_DELTA = 0.5;   // hover weight (per waypoint)

// ─── Primitive cost functions ─────────────────────────────────────────────────

/**
 * D = Σ ||pᵢ₊₁ - pᵢ||
 * Total Euclidean path length.
 */
export function distanceCost(path: Vector3[]): number {
  let d = 0;
  for (let i = 1; i < path.length; i++) {
    d += path[i].distanceTo(path[i - 1]);
  }
  return d;
}

/**
 * A = Σ |yᵢ₊₁ - yᵢ|
 * Total absolute altitude change.
 */
export function altitudeCost(path: Vector3[]): number {
  let a = 0;
  for (let i = 1; i < path.length; i++) {
    a += Math.abs(path[i].y - path[i - 1].y);
  }
  return a;
}

/**
 * T = Σ angle(vᵢ, vᵢ₊₁)
 * where vᵢ = normalize(pᵢ - pᵢ₋₁)
 * Total turn angle in radians.
 */
export function turnCost(path: Vector3[]): number {
  if (path.length < 3) return 0;
  let t = 0;
  const v1 = new Vector3();
  const v2 = new Vector3();
  for (let i = 1; i < path.length - 1; i++) {
    v1.subVectors(path[i], path[i - 1]);
    v2.subVectors(path[i + 1], path[i]);
    if (v1.lengthSq() > 0.0001 && v2.lengthSq() > 0.0001) {
      t += v1.normalize().angleTo(v2.normalize());
    }
  }
  return t;
}

/**
 * Returns the number of turns > 30° (for display metrics).
 */
export function turnCount(path: Vector3[]): number {
  if (path.length < 3) return 0;
  let count = 0;
  const v1 = new Vector3();
  const v2 = new Vector3();
  for (let i = 1; i < path.length - 1; i++) {
    v1.subVectors(path[i], path[i - 1]);
    v2.subVectors(path[i + 1], path[i]);
    // Project to XZ plane for turn counting
    v1.y = 0; v2.y = 0;
    if (v1.lengthSq() > 0.0001 && v2.lengthSq() > 0.0001) {
      if (v1.normalize().angleTo(v2.normalize()) > Math.PI / 6) {
        count++;
      }
    }
  }
  return count;
}

/**
 * R = Σ riskAt(pᵢ)
 * Total accumulated risk along path.
 */
export function riskCost(path: Vector3[], weights: CostWeights): number {
  let r = 0;
  for (const p of path) {
    const data = getRiskPenalty(p.x, p.z, weights);
    r += data.riskScoreAccumulator;
  }
  return r;
}

/**
 * E = α·D + β·A + γ·T + δ·hover
 * Composite energy cost.
 * α=1.0, β=2.5, γ=1.2, δ=0.5
 */
export function energyCost(path: Vector3[]): number {
  const D = distanceCost(path);
  const A = altitudeCost(path);
  const T = turnCost(path);
  const hover = path.length * ENERGY_DELTA;
  return ENERGY_ALPHA * D + ENERGY_BETA * A + ENERGY_GAMMA * T + hover;
}

/**
 * S = directDistance(start,end) / totalPathDistance
 * Range: 0 to 1. Higher is better.
 */
export function straightnessScore(path: Vector3[]): number {
  if (path.length < 2) return 1;
  const direct = path[0].distanceTo(path[path.length - 1]);
  const total = distanceCost(path);
  return total > 0.001 ? Math.min(1, direct / total) : 1;
}

/**
 * ETA = totalDistance / speed
 */
export function etaCost(path: Vector3[], speed: number): number {
  return speed > 0 ? distanceCost(path) / speed : Infinity;
}

// ─── Collision / gap penalties ────────────────────────────────────────────────

/**
 * Counts how many sample points along path segments are inside obstacles.
 */
export function collisionPenalty(path: Vector3[], obstacles: Box3[]): number {
  let count = 0;
  const temp = new Vector3();
  for (let i = 0; i < path.length - 1; i++) {
    const dist = path[i].distanceTo(path[i + 1]);
    const steps = Math.max(2, Math.ceil(dist));
    for (let s = 0; s <= steps; s++) {
      temp.lerpVectors(path[i], path[i + 1], s / steps);
      for (const b of obstacles) {
        if (b.containsPoint(temp)) { count++; break; }
      }
    }
  }
  return count;
}

/**
 * Narrow gap penalty: counts waypoints between tall buildings on opposite sides.
 */
export function narrowGapPenalty(path: Vector3[], obstacles: Box3[]): number {
  let penalty = 0;
  const thresholdH = DELIVERY_ALTITUDE_UNITS + 3;
  for (const p of path) {
    let leftTall = false, rightTall = false, frontTall = false, backTall = false;
    for (const b of obstacles) {
      if (b.max.y < thresholdH) continue;
      if (p.x > b.min.x && p.x < b.max.x) {
        if (p.z > b.max.z && p.z - b.max.z < 8) frontTall = true;
        if (p.z < b.min.z && b.min.z - p.z < 8) backTall = true;
      }
      if (p.z > b.min.z && p.z < b.max.z) {
        if (p.x > b.max.x && p.x - b.max.x < 8) leftTall = true;
        if (p.x < b.min.x && b.min.x - p.x < 8) rightTall = true;
      }
    }
    if ((leftTall && rightTall) || (frontTall && backTall)) penalty++;
  }
  return penalty;
}

/**
 * Altitude deviation from target altitude.
 */
export function altitudeDeviation(path: Vector3[], targetAlt: number): number {
  let dev = 0;
  for (const p of path) {
    dev += Math.abs(p.y - targetAlt);
  }
  return dev;
}

// ─── Safety score ─────────────────────────────────────────────────────────────

/**
 * Safety = 100 - normalizedRisk - collisionPenalty - narrowGapPenalty
 * Clamped to 0–100.
 */
export function safetyScoreFull(path: Vector3[], obstacles: Box3[], weights: CostWeights): number {
  const R = riskCost(path, weights);
  const C = collisionPenalty(path, obstacles);
  const N = narrowGapPenalty(path, obstacles);
  const maxRisk = path.length * 5; // normalize
  const normalizedRisk = maxRisk > 0 ? (R / maxRisk) * 30 : 0;
  const score = 100 - normalizedRisk - C * 10 - N * 5;
  return Math.max(0, Math.min(100, Math.round(score)));
}

// ─── Mission-specific objective functions ─────────────────────────────────────

/**
 * Delivery objective:
 * J_delivery = 1.2D + 2.0E + 3.0R + 2.5N + 4.0C + 1.5|altitude - 5|
 * 
 * Behavior:
 * - Prefer low altitude around 5 units (~15 ft)
 * - Avoid buildings and narrow gaps
 * - Climb only if absolutely necessary
 */
export function deliveryObjective(path: Vector3[], obstacles: Box3[], weights: CostWeights): number {
  const D = distanceCost(path);
  const E = energyCost(path);
  const R = riskCost(path, weights);
  const N = narrowGapPenalty(path, obstacles);
  const C = collisionPenalty(path, obstacles);
  const altDev = altitudeDeviation(path, DELIVERY_ALTITUDE_UNITS);

  return 1.2 * D + 2.0 * E + 3.0 * R + 2.5 * N + 4.0 * C + 1.5 * altDev;
}

/**
 * Medical objective:
 * J_medical = 3.0·ETA + 2.5·T + 2.0·D + 2.0·R + 5.0·C
 * 
 * Behavior:
 * - Maximum speed
 * - Fewer turns, straighter paths
 * - Higher altitude allowed
 * - Optimize ETA first, then safety
 */
export function medicalObjective(path: Vector3[], obstacles: Box3[], weights: CostWeights): number {
  const SPEED = 12 * MEDICAL_MAX_SPEED; // effective speed
  const ETA = etaCost(path, SPEED);
  const T = turnCost(path);
  const D = distanceCost(path);
  const R = riskCost(path, weights);
  const C = collisionPenalty(path, obstacles);

  return 3.0 * ETA + 2.5 * T + 2.0 * D + 2.0 * R + 5.0 * C;
}

/**
 * Select the right objective function for the mission type.
 */
export function missionObjective(
  path: Vector3[], obstacles: Box3[], weights: CostWeights, mission: "Delivery" | "Medical"
): number {
  return mission === "Delivery"
    ? deliveryObjective(path, obstacles, weights)
    : medicalObjective(path, obstacles, weights);
}
