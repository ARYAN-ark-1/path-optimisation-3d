import { Box3, Vector3 } from "three";
import { type CostWeights, type MissionType } from "../store/useMissionStore";
import { type PathResult } from "./advancedPathPlanner";
import { findQLearningPath } from "./qLearningPlanner";
import { findGeneticPath } from "./geneticPlanner";
import { computePathMetrics } from "./pathMetrics";
import { distanceCost, energyCost, turnCost, riskCost, etaCost, collisionPenalty, narrowGapPenalty, altitudeDeviation } from "./pathObjectives";
import { DELIVERY_ALTITUDE_UNITS, MEDICAL_MAX_SPEED } from "../store/useMissionStore";

/**
 * Hybrid Q-Learning + Genetic Algorithm planner.
 * 
 * Steps:
 * 1. Run Q-Learning to get an exploratory safe path.
 * 2. Compress Q-Learning path into key waypoints (3–6).
 * 3. Use those as seed chromosomes in GA.
 * 4. GA optimizes with hybrid-specific objectives.
 * 
 * Hybrid objectives:
 * 
 * Delivery:
 *   J = 1.0D + 2.5E + 3.5R + 2.0N + 8.0C + altPenalty
 * 
 * Medical:
 *   J = 4.0ETA + 3.0T + 1.5D + 2.0R + 8.0C
 */

export async function findHybridPath(
  start: Vector3,
  end: Vector3,
  obstacles: Box3[],
  weights?: CostWeights,
  options?: { qEpisodes?: number; gaGenerations?: number; gaPopulation?: number },
  mission: MissionType = "Delivery"
): Promise<PathResult> {
  const t0 = performance.now();

  // Step 1: Run Q-Learning with reduced episodes for initial route
  const qResult = await findQLearningPath(start, end, obstacles, weights, {
    maxEpisodes: options?.qEpisodes ?? 250,
    batchSize: 50,
  }, mission);

  if ("error" in qResult) {
    // Q-Learning failed — fall back to pure GA
    const gaResult = await findGeneticPath(start, end, obstacles, weights, {
      maxGenerations: options?.gaGenerations ?? 80,
      populationSize: options?.gaPopulation ?? 60,
      batchSize: 10,
    }, undefined, mission);
    if ("error" in gaResult) return gaResult;

    const t1 = performance.now();
    return {
      ...gaResult,
      metrics: {
        ...gaResult.metrics,
        timeMs: t1 - t0,
        algorithm: "Hybrid Q-Learning + Genetic Algorithm",
        status: "Found (GA Fallback)",
        fallbackUsed: true,
      }
    };
  }

  const qNodesExplored = qResult.metrics.nodesExplored;

  // Step 2: Compress Q-Learning path into key waypoints (3–6)
  const seedWaypoints: Vector3[] = [];
  const qPath = qResult.raw3D;
  if (qPath.length > 2) {
    // Sample 3–6 intermediate waypoints from Q-path
    const targetWaypoints = Math.max(3, Math.min(6, Math.ceil(qPath.length / 8)));
    const step = Math.max(1, Math.floor((qPath.length - 2) / targetWaypoints));
    for (let i = 1; i < qPath.length - 1; i += step) {
      seedWaypoints.push(new Vector3(qPath[i][0], qPath[i][1], qPath[i][2]));
      if (seedWaypoints.length >= targetWaypoints) break;
    }
  }

  // Step 3: Run GA with seeded chromosome and more generations for smoothing
  const gaResult = await findGeneticPath(start, end, obstacles, weights, {
    maxGenerations: options?.gaGenerations ?? 100,
    populationSize: options?.gaPopulation ?? 60,
    mutationRate: 0.12, // slightly lower mutation for refinement
    batchSize: 10,
  }, seedWaypoints.length > 0 ? seedWaypoints : undefined, mission);

  if ("error" in gaResult) {
    // GA failed — return Q-Learning result
    const t1 = performance.now();
    return {
      ...qResult,
      metrics: {
        ...qResult.metrics,
        timeMs: t1 - t0,
        algorithm: "Hybrid Q-Learning + Genetic Algorithm",
        status: "Found (Q-Learning Only)",
        fallbackUsed: false,
      }
    };
  }

  const t1 = performance.now();

  // Step 4: Score both paths with hybrid-specific objectives and pick the better one
  const qPathVectors = qResult.raw3D.map(p => new Vector3(p[0], p[1], p[2]));
  const gaPathVectors = gaResult.raw3D.map(p => new Vector3(p[0], p[1], p[2]));

  const qScore = hybridScore(qPathVectors, obstacles, weights, mission);
  const gScore = hybridScore(gaPathVectors, obstacles, weights, mission);

  const usePath = gScore <= qScore ? gaResult : qResult;
  const bestPathVectors = gScore <= qScore ? gaPathVectors : qPathVectors;
  const bestMetrics = computePathMetrics(bestPathVectors);

  return {
    raw2D: usePath.raw2D,
    raw3D: usePath.raw3D,
    metrics: {
      actualDistance: bestMetrics.distance,
      actualRisk: usePath.metrics.actualRisk,
      timeMs: t1 - t0,
      nodesExplored: qNodesExplored + (usePath.metrics.nodesExplored),
      status: "Found",
      algorithm: "Hybrid Q-Learning + Genetic Algorithm",
      fallbackUsed: false,
    }
  };
}

/**
 * Hybrid-specific scoring function.
 * Uses different weights than pure delivery/medical objectives
 * to balance exploration (Q) + optimization (GA).
 */
function hybridScore(path: Vector3[], obstacles: Box3[], weights: CostWeights | undefined, mission: MissionType): number {
  const D = distanceCost(path);
  const C = collisionPenalty(path, obstacles);
  const R = weights ? riskCost(path, weights) : 0;

  if (mission === "Delivery") {
    // J_hybrid_delivery = 1.0D + 2.5E + 3.5R + 2.0N + 8.0C + altPenalty
    const E = energyCost(path);
    const N = narrowGapPenalty(path, obstacles);
    const altPen = altitudeDeviation(path, DELIVERY_ALTITUDE_UNITS);
    return 1.0 * D + 2.5 * E + 3.5 * R + 2.0 * N + 8.0 * C + altPen;
  } else {
    // J_hybrid_medical = 4.0ETA + 3.0T + 1.5D + 2.0R + 8.0C
    const SPEED = 12 * MEDICAL_MAX_SPEED;
    const ETA = etaCost(path, SPEED);
    const T = turnCost(path);
    return 4.0 * ETA + 3.0 * T + 1.5 * D + 2.0 * R + 8.0 * C;
  }
}
