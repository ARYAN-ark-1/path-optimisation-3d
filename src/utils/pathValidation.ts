/**
 * pathValidation.ts
 * 
 * Extracted and enhanced path validation pipeline.
 * All path safety checks are centralized here.
 */

import { Box3, Vector3, CatmullRomCurve3 } from "three";
import { type CostWeights } from "../store/useMissionStore";
import { getRiskPenalty } from "./riskZones";

const MAX_DRONE_ALTITUDE = 90;

/**
 * Validates a single segment between two points.
 * Samples every 1 unit and checks for obstacle collision.
 */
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

/**
 * Validates the entire path segment-by-segment.
 * Must check:
 * - No building collision
 * - No no-fly zone
 * - Enough clearance
 * - Valid segment sampling every 1 unit
 */
export function validatePath(path: Vector3[], expandedBoxes: Box3[], weights?: CostWeights): boolean {
  for (let i = 0; i < path.length - 1; i++) {
    if (!validatePathSegment(path[i], path[i + 1], expandedBoxes)) return false;
  }
  // Optional: check no-fly zones
  if (weights) {
    for (const p of path) {
      if (getRiskPenalty(p.x, p.z, weights).isBlocked) return false;
    }
  }
  return true;
}

/**
 * Attempts to repair a path by injecting higher-altitude hop waypoints
 * over detected collision segments.
 */
export function repairPath(path: Vector3[], expandedBoxes: Box3[]): Vector3[] | null {
  const repaired: Vector3[] = [];
  repaired.push(path[0]);
  
  for (let i = 0; i < path.length - 1; i++) {
    const p1 = path[i];
    const p2 = path[i + 1];
    
    if (validatePathSegment(p1, p2, expandedBoxes)) {
      repaired.push(p2);
    } else {
      // Try injecting a higher altitude waypoint to hop over the obstacle
      const mid = new Vector3().addVectors(p1, p2).multiplyScalar(0.5);
      // Find highest obstacle in that segment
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
 * Applies CatmullRom smoothing with a collision safety check.
 * If the smoothed path collides, returns the original path.
 */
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

/**
 * Full safety pipeline:
 * rawPath → validatePath → smoothPathSafely → validatePath → repairPath → fallback
 * 
 * Returns { finalPath, smoothingUsed, fallbackUsed, validationStatus }
 */
export function safetyPipeline(
  rawPath: Vector3[],
  expandedBoxes: Box3[],
  weights?: CostWeights,
): {
  finalPath: Vector3[];
  smoothingUsed: string;
  fallbackUsed: boolean;
  validationStatus: string;
} {
  // Step 1: Validate raw path
  let currentPath = rawPath;
  let fallbackUsed = false;
  let smoothingUsed = "None";
  let validationStatus = "Passed";

  if (!validatePath(currentPath, expandedBoxes)) {
    // Try repair
    const repaired = repairPath(currentPath, expandedBoxes);
    if (repaired && validatePath(repaired, expandedBoxes)) {
      currentPath = repaired;
      validationStatus = "Repaired";
    } else {
      validationStatus = "Failed (pre-smooth)";
    }
  }

  // Step 2: Smooth
  const smoothed = smoothPathSafely(currentPath, expandedBoxes, weights);
  if (smoothed !== currentPath) {
    smoothingUsed = "CatmullRom";

    // Step 3: Validate smoothed path
    if (validatePath(smoothed, expandedBoxes)) {
      currentPath = smoothed;
    } else {
      // Smoothing introduced collision — try to repair smoothed path
      const repairedSmooth = repairPath(smoothed, expandedBoxes);
      if (repairedSmooth && validatePath(repairedSmooth, expandedBoxes)) {
        currentPath = repairedSmooth;
        smoothingUsed = "CatmullRom + Repair";
      } else {
        // Smoothing failed, use raw/repaired path
        smoothingUsed = "Fallback Raw Path";
      }
    }
  }

  return { finalPath: currentPath, smoothingUsed, fallbackUsed, validationStatus };
}
