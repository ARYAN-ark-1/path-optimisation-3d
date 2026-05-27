import { type Vec3, type PlannerOptions, type PathResult, type AlgorithmName } from "./types";
import { WorldModel } from "./worldModel";
import { runAStar3D } from "./astar3d";
import { runEnergyAStar } from "./energyAstar";
import { runQLearning } from "./qLearning";
import { runGenetic } from "./genetic";
import { runHybrid } from "./hybrid";
import { runRoadAirCorridorPlanner } from "./roadAirCorridorPlanner";
import { pathDifference } from "./metrics";

export const pathCache = new Map<string, PathResult>();

export function clearPathCache() {
  pathCache.clear();
}

function getCacheKey(
  name: AlgorithmName | "roadAirCorridor",
  start: Vec3,
  end: Vec3,
  options: PlannerOptions
): string {
  return `${name}_${options.mission}_${Math.round(start.x)},${Math.round(start.z)}_${Math.round(end.x)},${Math.round(end.z)}_${options.gridSize}`;
}

// Applies vertical takeoff and landing to any cruise path
function applyUniversalPipeline(result: PathResult, start: Vec3, end: Vec3): PathResult {
  if (!result.success || result.path.length === 0) return result;

  // The algorithm might have returned a path already containing the ground points (e.g. roadAirCorridor)
  if (result.path[0].y < 3 && result.path[result.path.length - 1].y < 3) {
    return result; // Already has ground points
  }

  const firstCruise = result.path[0];
  const lastCruise = result.path[result.path.length - 1];

  const startAir = { x: start.x, y: firstCruise.y, z: start.z };
  const endAir = { x: end.x, y: lastCruise.y, z: end.z };

  const finalPath = [
    start,
    startAir,
    ...result.path,
    endAir,
    end
  ];

  return {
    ...result,
    path: finalPath,
    rawPath: finalPath
  };
}

export async function runAlgorithm(
  name: AlgorithmName | "roadAirCorridor",
  start: Vec3,
  end: Vec3,
  world: WorldModel,
  options: PlannerOptions
): Promise<PathResult> {
  const key = getCacheKey(name, start, end, options);
  if (pathCache.has(key)) {
    const cached = pathCache.get(key)!;
    return { ...cached }; // Return a copy
  }

  // Pre-calculate cruise start/end for algorithms that only plan in the air
  const cruiseAlt = options.mission === "Medical" ? 60 : 12;
  const startAir = { x: start.x, y: cruiseAlt, z: start.z };
  const endAir = { x: end.x, y: cruiseAlt, z: end.z };

  let result: PathResult;
  switch (name) {
    case "astar3d": result = runAStar3D(startAir, endAir, world, options); break;
    case "energyAstar": result = runEnergyAStar(startAir, endAir, world, options); break;
    case "qLearning": result = await runQLearning(startAir, endAir, world, options); break;
    case "genetic": result = runGenetic(startAir, endAir, world, options); break;
    case "hybrid": result = await runHybrid(startAir, endAir, world, options); break;
    case "roadAirCorridor": result = runRoadAirCorridorPlanner(start, end, world, options); break;
    default: throw new Error(`Unknown algorithm: ${name}`);
  }

  result = applyUniversalPipeline(result, start, end);

  pathCache.set(key, result);
  return { ...result };
}

export async function compareAlgorithms(
  start: Vec3,
  end: Vec3,
  world: WorldModel,
  options: PlannerOptions
): Promise<PathResult[]> {
  const algos: AlgorithmName[] = ["astar3d", "energyAstar", "qLearning", "genetic", "hybrid"];
  const results = [];
  
  for (const name of algos) {
    results.push(await runAlgorithm(name, start, end, world, options));
  }

  let baseline = results.find(r => r.success);

  if (baseline) {
    for (const r of results) {
      if (r.success) {
        if (r === baseline) {
          r.pathDifference = 0;
          r.message = "baseline";
        } else {
          r.pathDifference = pathDifference(baseline.path, r.path);
        }
      }
    }
  }

  return results;
}

export async function runAlgorithmForFlight(
  name: AlgorithmName,
  start: Vec3,
  end: Vec3,
  world: WorldModel,
  options: PlannerOptions
): Promise<PathResult> {
  let result = await runAlgorithm(name, start, end, world, options);

  if (!result.success) {
    // 1st Fallback: A*
    const fallbackAstar = await runAlgorithm("astar3d", start, end, world, options);
    if (fallbackAstar.success) {
      fallbackAstar.fallbackUsed = true;
      fallbackAstar.message = `Fallback to A* used due to: ${result.message}`;
      return fallbackAstar;
    }

    // 2nd Fallback: Road Air Corridor (GUARANTEED)
    const fallbackRoad = await runAlgorithm("roadAirCorridor", start, end, world, options);
    if (fallbackRoad.success) {
      fallbackRoad.fallbackUsed = true;
      fallbackRoad.message = `Fallback to Road Corridor used due to: ${result.message}`;
      return fallbackRoad;
    }
  }

  return result;
}
