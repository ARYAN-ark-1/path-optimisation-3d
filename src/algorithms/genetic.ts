import { type Vec3, type PlannerOptions, type PathResult } from "./types";
import { WorldModel, mapBounds } from "./worldModel";
import { runRoadAirCorridorPlanner } from "./roadAirCorridorPlanner";
import { runAStar3D } from "./astar3d";
import { runEnergyAStar } from "./energyAstar";
import { distance, eta, energy, risk, safety, turns, straightness } from "./metrics";

function compressPath(path: Vec3[], targetLength: number): Vec3[] {
  if (path.length <= targetLength) return [...path];
  const compressed: Vec3[] = [path[0]];
  const step = (path.length - 1) / (targetLength - 1);
  for (let i = 1; i < targetLength - 1; i++) {
    compressed.push(path[Math.floor(i * step)]);
  }
  compressed.push(path[path.length - 1]);
  return compressed;
}

function evaluateFitness(path: Vec3[], world: WorldModel, options: PlannerOptions): number {
  let penalty = 0;
  for (let i = 0; i < path.length - 1; i++) {
    if (!world.isSegmentSafe(path[i], path[i+1], options)) {
      penalty += 10000;
    }
  }
  
  const d = distance(path);
  const r = risk(path, world);
  const t = turns(path);
  
  // Lower fitness is better
  return d * 1.0 + r * 5.0 + t * 10.0 + penalty;
}

function repairSegment(a: Vec3, b: Vec3, world: WorldModel, options: PlannerOptions): Vec3[] {
  if (world.isSegmentSafe(a, b, options)) return [a, b];
  
  // Midpoint detour: push the midpoint horizontally or vertically
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  const detours = [
    { ...mid, y: mid.y + 15 }, // Over
    { ...mid, x: mid.x + 15 }, // Right
    { ...mid, x: mid.x - 15 }, // Left
    { ...mid, z: mid.z + 15 }, // Forward
    { ...mid, z: mid.z - 15 }, // Backward
  ];
  
  for (const det of detours) {
    if (world.isValidAirPoint(det, options) && world.isSegmentSafe(a, det, options) && world.isSegmentSafe(det, b, options)) {
      return [a, det, b];
    }
  }
  
  return [a, b]; // Failed to repair
}

function repairPath(path: Vec3[], world: WorldModel, options: PlannerOptions): Vec3[] {
  const repaired: Vec3[] = [path[0]];
  for (let i = 0; i < path.length - 1; i++) {
    const segment = repairSegment(repaired[repaired.length - 1], path[i+1], world, options);
    // Add all but first (already in repaired)
    for (let j = 1; j < segment.length; j++) {
      repaired.push(segment[j]);
    }
  }
  return repaired;
}

export function runGenetic(
  start: Vec3,
  goal: Vec3,
  world: WorldModel,
  options: PlannerOptions
): PathResult {
  const t0 = performance.now();
  
  // Seed the population with baseline planners
  const population: Vec3[][] = [];
  const numWaypoints = 6; // Start + 4 intermediate + Goal
  const popSize = 20;
  
  const roadResult = runRoadAirCorridorPlanner(start, goal, world, options);
  if (roadResult.success) population.push(compressPath(roadResult.path, numWaypoints));
  
  const astarResult = runAStar3D(start, goal, world, options);
  if (astarResult.success) population.push(compressPath(astarResult.path, numWaypoints));
  
  const energyResult = runEnergyAStar(start, goal, world, options);
  if (energyResult.success) population.push(compressPath(energyResult.path, numWaypoints));
  
  // Fill rest of population with mutated baselines
  while (population.length < popSize) {
    const base = population[Math.floor(Math.random() * population.length)];
    const mutant = [...base];
    // Mutate one intermediate waypoint
    const mutIdx = 1 + Math.floor(Math.random() * (numWaypoints - 2));
    mutant[mutIdx] = {
      x: Math.max(mapBounds.minX, Math.min(mapBounds.maxX, mutant[mutIdx].x + (Math.random() - 0.5) * 40)),
      y: Math.max(10, Math.min(options.maxAltitude, mutant[mutIdx].y + (Math.random() - 0.5) * 20)),
      z: Math.max(mapBounds.minZ, Math.min(mapBounds.maxZ, mutant[mutIdx].z + (Math.random() - 0.5) * 40))
    };
    population.push(repairPath(mutant, world, options));
  }


  
  const generations = 30;
  for (let g = 0; g < generations; g++) {

    
    // Crossover and mutate to create new gen
    const nextGen = [population[0], population[1]]; // Elitism
    
    while (nextGen.length < popSize) {
      const p1 = population[Math.floor(Math.random() * 5)]; // Top 5 parents
      const p2 = population[Math.floor(Math.random() * 5)];
      
      const child: Vec3[] = [];
      for (let i = 0; i < numWaypoints; i++) {
        if (i === 0) child.push(start);
        else if (i === numWaypoints - 1) child.push(goal);
        else child.push(Math.random() > 0.5 ? p1[i] : p2[i]);
      }
      
      // Mutate
      if (Math.random() < 0.3) {
        const mutIdx = 1 + Math.floor(Math.random() * (numWaypoints - 2));
        child[mutIdx] = {
          x: Math.max(mapBounds.minX, Math.min(mapBounds.maxX, child[mutIdx].x + (Math.random() - 0.5) * 20)),
          y: Math.max(10, Math.min(options.maxAltitude, child[mutIdx].y + (Math.random() - 0.5) * 10)),
          z: Math.max(mapBounds.minZ, Math.min(mapBounds.maxZ, child[mutIdx].z + (Math.random() - 0.5) * 20))
        };
      }
      
      nextGen.push(repairPath(child, world, options));
    }
    
    population.length = 0;
    population.push(...nextGen);
  }
  
  // Final Evaluation
  population.sort((a, b) => evaluateFitness(a, world, options) - evaluateFitness(b, world, options));
  const finalBest = population[0];
  const finalFit = evaluateFitness(finalBest, world, options);

  const t1 = performance.now();

  if (finalFit >= 10000) { // Still has collision penalty
    return {
      algorithm: "genetic",
      success: false,
      path: [],
      distance: 0, eta: 0, energy: 0, risk: 0, safety: 0, turns: 0, straightness: 0,
      computationTime: t1 - t0,
      fallbackUsed: false,
      message: "Genetic Algorithm failed to find a collision-free path"
    };
  }

  // Smooth final path by adding interpolated points for the drone
  const smoothPath: Vec3[] = [finalBest[0]];
  for (let i = 0; i < finalBest.length - 1; i++) {
    const samples = world.sampleSegment(finalBest[i], finalBest[i+1], 10);
    for (let j = 1; j < samples.length; j++) smoothPath.push(samples[j]);
  }

  return {
    algorithm: "genetic",
    success: true,
    path: smoothPath,
    rawPath: finalBest, // The raw waypoints
    distance: distance(smoothPath),
    eta: eta(smoothPath, options.speed),
    energy: energy(smoothPath),
    risk: risk(smoothPath, world),
    safety: safety(smoothPath, world),
    turns: turns(smoothPath),
    straightness: straightness(smoothPath),
    computationTime: t1 - t0,
    fallbackUsed: false,
  };
}
