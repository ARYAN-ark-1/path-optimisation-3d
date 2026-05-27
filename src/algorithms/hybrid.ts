import { type Vec3, type PlannerOptions, type PathResult } from "./types";
import { WorldModel } from "./worldModel";
import { runRoadAirCorridorPlanner } from "./roadAirCorridorPlanner";
import { runAStar3D } from "./astar3d";
import { runQLearning } from "./qLearning";
import { runGenetic } from "./genetic";

export async function runHybrid(
  start: Vec3,
  goal: Vec3,
  world: WorldModel,
  options: PlannerOptions
): Promise<PathResult> {
  const t0 = performance.now();
  
  // 1. Get Teacher Path (Road Corridor)
  const roadResult = runRoadAirCorridorPlanner(start, goal, world, options);
  
  // 2. Get A* Path
  const astarResult = runAStar3D(start, goal, world, options);
  
  // 3. Get Guided Q-Learning Path
  const qResult = await runQLearning(start, goal, world, options);
  
  // 4. Get GA Optimized Path
  const gaResult = runGenetic(start, goal, world, options);
  
  // Collect all successful candidates
  const candidates: PathResult[] = [];
  if (roadResult.success) candidates.push(roadResult);
  if (astarResult.success) candidates.push(astarResult);
  if (qResult.success) candidates.push(qResult);
  if (gaResult.success) candidates.push(gaResult);
  
  if (candidates.length === 0) {
    return {
      algorithm: "hybrid",
      success: false,
      path: [],
      distance: 0, eta: 0, energy: 0, risk: 0, safety: 0, turns: 0, straightness: 0,
      computationTime: performance.now() - t0,
      fallbackUsed: false,
      message: "All internal planners failed in Hybrid mode"
    };
  }
  
  // Sort candidates based on mission objective
  if (options.mission === "Delivery") {
    // Delivery cares about energy and risk
    candidates.sort((a, b) => (a.energy + a.risk * 5) - (b.energy + b.risk * 5));
  } else {
    // Medical cares about ETA and straightness
    candidates.sort((a, b) => (a.eta - b.straightness * 50) - (b.eta - a.straightness * 50));
  }
  
  const best = candidates[0];
  
  return {
    ...best,
    algorithm: "hybrid",
    computationTime: performance.now() - t0,
    message: `Hybrid selected ${best.algorithm} path`
  };
}
