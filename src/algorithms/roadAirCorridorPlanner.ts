import { type Vec3, type PlannerOptions, type PathResult } from "./types";
import { WorldModel, BLOCK_SIZE, MAP_SIZE } from "./worldModel";
import { distance, eta, energy, risk, safety, turns, straightness } from "./metrics";

function getNearestRoadCenter(p: Vec3): Vec3 {
  let nearest = { x: p.x, y: p.y, z: p.z };
  let minDist = Infinity;

  // Blocks are size BLOCK_SIZE
  const halfMap = MAP_SIZE / 2;
  const numBlocks = Math.floor(MAP_SIZE / BLOCK_SIZE);

  // Check horizontal roads (z is fixed)
  for (let i = 0; i <= numBlocks; i++) {
    const z = -halfMap + i * BLOCK_SIZE;
    const dist = Math.abs(p.z - z);
    if (dist < minDist) {
      minDist = dist;
      nearest = { x: p.x, y: p.y, z };
    }
  }

  // Check vertical roads (x is fixed)
  for (let i = 0; i <= numBlocks; i++) {
    const x = -halfMap + i * BLOCK_SIZE;
    const dist = Math.abs(p.x - x);
    if (dist < minDist) {
      minDist = dist;
      nearest = { x, y: p.y, z: p.z };
    }
  }

  return nearest;
}

export function runRoadAirCorridorPlanner(
  start: Vec3,
  goal: Vec3,
  world: WorldModel,
  options: PlannerOptions
): PathResult {
  const t0 = performance.now();

  const cruiseAlt = options.mission === "Medical" ? 60 : 12;

  // Snap start and goal to cruise altitude
  const sAir = { x: start.x, y: cruiseAlt, z: start.z };
  const gAir = { x: goal.x, y: cruiseAlt, z: goal.z };

  // Nearest road centers
  const sRoad = getNearestRoadCenter(sAir);
  const gRoad = getNearestRoadCenter(gAir);

  // Common intersection on road grid (L-shape routing)
  const intersection = { x: sRoad.x, y: cruiseAlt, z: gRoad.z };



  // If path segments are unsafe, step up
  let finalPath: Vec3[] = [start, sAir];
  
  const waypoints = [sRoad, intersection, gRoad, gAir];
  let currentAlt = cruiseAlt;

  for (const wp of waypoints) {
    let nextWp = { x: wp.x, y: currentAlt, z: wp.z };
    
    // Check if segment is safe, if not, bump altitude and try again
    let prevWp = finalPath[finalPath.length - 1];
    
    // Safety check up to 90 units
    while (!world.isSegmentSafe(prevWp, nextWp, options) && currentAlt <= 90) {
      currentAlt += 10;
      prevWp = { x: prevWp.x, y: currentAlt, z: prevWp.z };
      nextWp = { x: wp.x, y: currentAlt, z: wp.z };
      
      // We stepped up vertically
      finalPath.push(prevWp);
    }

    if (currentAlt > 90) {
      // Failed to find clearance even at max altitude
      return {
        algorithm: "roadAirCorridor",
        success: false,
        path: [],
        distance: 0, eta: 0, energy: 0, risk: 0, safety: 0, turns: 0, straightness: 0,
        computationTime: performance.now() - t0,
        fallbackUsed: false,
        message: "Blocked by extremely high no-fly zone or building"
      };
    }

    finalPath.push(nextWp);
  }

  // Final landing
  finalPath.push(goal);

  // Remove duplicates
  const cleanPath = finalPath.filter((p, i, arr) => 
    i === 0 || (Math.hypot(p.x - arr[i-1].x, p.y - arr[i-1].y, p.z - arr[i-1].z) > 0.1)
  );

  const t1 = performance.now();

  return {
    algorithm: "roadAirCorridor",
    success: true,
    path: cleanPath,
    rawPath: cleanPath,
    distance: distance(cleanPath),
    eta: eta(cleanPath, options.speed),
    energy: energy(cleanPath),
    risk: risk(cleanPath, world),
    safety: safety(cleanPath, world),
    turns: turns(cleanPath),
    straightness: straightness(cleanPath),
    computationTime: t1 - t0,
    fallbackUsed: false,
  };
}
