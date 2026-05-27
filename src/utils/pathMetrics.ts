import { Vector3, Box3 } from "three";
import { type CostWeights } from "../store/useMissionStore";
import { getRiskPenalty } from "./riskZones";

/**
 * Shared path metrics calculator used by all algorithms and comparison features.
 */

export interface PathMetricsResult {
  distance: number;
  turnCount: number;
  straightness: number; // 0-100, 100 = perfectly straight
  maxAltitude: number;
  avgAltitude: number;
  estimatedEnergy: number;
  eta: number; // seconds, based on average drone speed
}

const AVERAGE_DRONE_SPEED = 12; // units per second (baseline)

export function computePathMetrics(path: Vector3[], speedMultiplier = 1.0): PathMetricsResult {
  if (path.length < 2) {
    return { distance: 0, turnCount: 0, straightness: 100, maxAltitude: 0, avgAltitude: 0, estimatedEnergy: 0, eta: 0 };
  }

  let distance = 0;
  let turnCount = 0;
  let maxAltitude = 0;
  let altitudeSum = 0;
  let energyEstimate = 0;

  for (let i = 0; i < path.length; i++) {
    const alt = path[i].y;
    altitudeSum += alt;
    if (alt > maxAltitude) maxAltitude = alt;

    if (i > 0) {
      const segDist = path[i].distanceTo(path[i - 1]);
      distance += segDist;

      // Energy: base movement + altitude change cost
      const altChange = Math.abs(path[i].y - path[i - 1].y);
      energyEstimate += segDist * 10 + altChange * 50; // Joules approximation
    }

    // Turn detection: angle between consecutive segments > 30°
    if (i >= 2) {
      const v1 = new Vector3().subVectors(path[i - 1], path[i - 2]);
      const v2 = new Vector3().subVectors(path[i], path[i - 1]);
      v1.y = 0; v2.y = 0; // project to XZ plane for turn counting
      if (v1.length() > 0.01 && v2.length() > 0.01) {
        const angle = v1.angleTo(v2);
        if (angle > Math.PI / 6) { // > 30 degrees
          turnCount++;
        }
      }
    }
  }

  const avgAltitude = altitudeSum / path.length;

  // Straightness: ratio of direct distance to actual distance (0-100)
  const directDist = path[0].distanceTo(path[path.length - 1]);
  const straightness = distance > 0 ? Math.round(Math.min(100, (directDist / distance) * 100)) : 100;

  // ETA based on distance and speed
  const effectiveSpeed = AVERAGE_DRONE_SPEED * speedMultiplier;
  const eta = effectiveSpeed > 0 ? distance / effectiveSpeed : 0;

  return { distance, turnCount, straightness, maxAltitude, avgAltitude, estimatedEnergy: energyEstimate, eta };
}

export function computeSafetyScore(path: Vector3[], obstacles: Box3[], weights?: CostWeights): number {
  if (path.length < 2) return 100;

  let totalPoints = 0;
  let safePoints = 0;
  const step = Math.max(1, Math.floor(path.length / 100)); // sample up to 100 points

  for (let i = 0; i < path.length; i += step) {
    totalPoints++;
    const p = path[i];

    // Check distance from obstacles
    let minClearance = Infinity;
    for (const b of obstacles) {
      const clamped = new Vector3(
        Math.max(b.min.x, Math.min(b.max.x, p.x)),
        Math.max(b.min.y, Math.min(b.max.y, p.y)),
        Math.max(b.min.z, Math.min(b.max.z, p.z))
      );
      const dist = p.distanceTo(clamped);
      if (dist < minClearance) minClearance = dist;
    }

    // Check risk zones
    let riskPenalty = 0;
    if (weights) {
      const riskData = getRiskPenalty(p.x, p.z, weights);
      if (riskData.isBlocked) {
        // Point is in no-fly zone — very unsafe
        continue; // don't count as safe
      }
      riskPenalty = riskData.riskScoreAccumulator;
    }

    // A point is "safe" if it has good clearance and low risk
    if (minClearance > 3 && riskPenalty < 10) {
      safePoints++;
    } else if (minClearance > 1) {
      safePoints += 0.5; // partial safety
    }
  }

  return totalPoints > 0 ? Math.round((safePoints / totalPoints) * 100) : 100;
}

/**
 * Computes the angle (radians) of the turn at waypoint index i.
 */
export function turnAngleAt(path: Vector3[], i: number): number {
  if (i < 1 || i >= path.length - 1) return 0;
  const v1 = new Vector3().subVectors(path[i], path[i - 1]).normalize();
  const v2 = new Vector3().subVectors(path[i + 1], path[i]).normalize();
  return v1.angleTo(v2);
}

/**
 * Compares the similarity between two paths.
 * 
 * Formula:
 *   similarity = 1 - (averageDistance / maxExpectedDistance)
 * 
 * Both paths are normalized to the same number of sample points,
 * then the average distance between corresponding points is computed.
 * 
 * Returns: 0–100 (0 = totally different, 100 = identical)
 */
export function comparePathSimilarity(
  pathA: Vector3[],
  pathB: Vector3[],
  sampleCount = 50
): number {
  if (pathA.length < 2 || pathB.length < 2) return 0;

  // Resample both paths to `sampleCount` evenly-spaced points
  const sampledA = resamplePath(pathA, sampleCount);
  const sampledB = resamplePath(pathB, sampleCount);

  // Compute average distance between corresponding points
  let totalDist = 0;
  for (let i = 0; i < sampleCount; i++) {
    totalDist += sampledA[i].distanceTo(sampledB[i]);
  }
  const avgDist = totalDist / sampleCount;

  // Normalize: max expected distance is the diagonal of the map (~250 units)
  // Paths that differ by more than 50 units on average are considered very different
  const maxRef = 50;
  const similarity = Math.max(0, 1 - avgDist / maxRef);
  return Math.round(similarity * 100);
}

/**
 * Resamples a path to exactly `count` evenly-spaced points.
 */
function resamplePath(path: Vector3[], count: number): Vector3[] {
  if (path.length === 0) return [];
  if (path.length === 1) return Array(count).fill(path[0].clone());

  // Compute cumulative distances
  const cumDist: number[] = [0];
  for (let i = 1; i < path.length; i++) {
    cumDist.push(cumDist[i - 1] + path[i].distanceTo(path[i - 1]));
  }
  const totalLen = cumDist[cumDist.length - 1];
  if (totalLen < 0.001) return Array(count).fill(path[0].clone());

  const result: Vector3[] = [];
  for (let s = 0; s < count; s++) {
    const targetDist = (s / (count - 1)) * totalLen;
    // Find the segment
    let segIdx = 0;
    for (let j = 1; j < cumDist.length; j++) {
      if (cumDist[j] >= targetDist) { segIdx = j - 1; break; }
      if (j === cumDist.length - 1) segIdx = j - 1;
    }
    const segLen = cumDist[segIdx + 1] - cumDist[segIdx];
    const t = segLen > 0 ? (targetDist - cumDist[segIdx]) / segLen : 0;
    result.push(new Vector3().lerpVectors(path[segIdx], path[segIdx + 1], Math.min(1, Math.max(0, t))));
  }
  return result;
}
