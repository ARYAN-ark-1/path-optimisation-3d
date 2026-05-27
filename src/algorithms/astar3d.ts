import { type Vec3, type PlannerOptions, type PathResult } from "./types";
import { WorldModel, mapBounds } from "./worldModel";
import { PriorityQueue } from "./priorityQueue";
import { distance, eta, energy, risk, safety, turns, straightness } from "./metrics";

const DELIVERY_LAYERS = [5, 8, 12, 18, 25, 35, 50];
const MEDICAL_LAYERS = [30, 50, 70, 90];

// Actions: 8 horizontal + up/down layer
const ACTIONS = [
  { dx: 1, dz: 0, dl: 0 },
  { dx: -1, dz: 0, dl: 0 },
  { dx: 0, dz: 1, dl: 0 },
  { dx: 0, dz: -1, dl: 0 },
  { dx: 1, dz: 1, dl: 0 },
  { dx: -1, dz: -1, dl: 0 },
  { dx: 1, dz: -1, dl: 0 },
  { dx: -1, dz: 1, dl: 0 },
  { dx: 0, dz: 0, dl: 1 },
  { dx: 0, dz: 0, dl: -1 },
];

export function runAStar3D(
  start: Vec3,
  goal: Vec3,
  world: WorldModel,
  options: PlannerOptions
): PathResult {
  const t0 = performance.now();
  const layers = options.mission === "Delivery" ? DELIVERY_LAYERS : MEDICAL_LAYERS;
  
  // Snap start/goal to nearest layer
  let startL = 0;
  for (let i = 0; i < layers.length; i++) {
    if (layers[i] >= start.y) { startL = i; break; }
  }
  let goalL = 0;
  for (let i = 0; i < layers.length; i++) {
    if (layers[i] >= goal.y) { goalL = i; break; }
  }

  // Use tighter grid size for better finding
  const gs = 6;
  
  const startCX = Math.floor(start.x / gs) * gs;
  const startCZ = Math.floor(start.z / gs) * gs;
  const goalCX = Math.floor(goal.x / gs) * gs;
  const goalCZ = Math.floor(goal.z / gs) * gs;

  const pq = new PriorityQueue<string>();
  const gScore = new Map<string, number>();
  const cameFrom = new Map<string, string>();
  
  const startKey = `${startCX},${startCZ},${startL}`;
  gScore.set(startKey, 0);
  pq.enqueue(startKey, 0);

  let explored = 0;
  const maxExplored = 20000;
  let finalKey: string | null = null;

  while (!pq.isEmpty() && explored < maxExplored) {
    explored++;
    const current = pq.dequeue()!;
    const [cx, cz, cl] = current.split(",").map(Number);

    if (Math.abs(cx - goalCX) <= gs && Math.abs(cz - goalCZ) <= gs) {
      finalKey = current;
      break;
    }

    const currentG = gScore.get(current)!;

    for (const act of ACTIONS) {
      const nx = cx + act.dx * gs;
      const nz = cz + act.dz * gs;
      const nl = cl + act.dl;

      if (nl < 0 || nl >= layers.length) continue;
      
      // Use map bounds from WorldModel
      if (nx < mapBounds.minX || nx > mapBounds.maxX || nz < mapBounds.minZ || nz > mapBounds.maxZ) continue;

      const alt = layers[nl];
      const p = { x: nx, y: alt, z: nz };
      const currentP = { x: cx, y: layers[cl], z: cz };
      
      // Validate Segment, not just node
      if (!world.isSegmentSafe(currentP, p, options)) {
        continue; // Unsafe to fly here
      }

      const moveDist = Math.sqrt((act.dx * gs)**2 + (act.dz * gs)**2 + (act.dl > 0 ? (layers[nl] - layers[cl])**2 : 0));
      const riskAtN = world.riskAt(p);
      let stepCost = 0;

      if (options.mission === "Delivery") {
        // High penalty for changing altitude from base (12)
        stepCost = 1.0 * moveDist 
                 + 4.0 * Math.abs(alt - 12) 
                 + 3.0 * riskAtN;
      } else {
        // Medical
        let turnPenalty = 0;
        if (cameFrom.has(current)) {
          const parent = cameFrom.get(current)!;
          const [px, pz] = parent.split(",").map(Number);
          const ux = cx - px, uz = cz - pz;
          const vx = nx - cx, vz = nz - cz;
          const lenU = Math.sqrt(ux*ux + uz*uz);
          const lenV = Math.sqrt(vx*vx + vz*vz);
          if (lenU > 0 && lenV > 0) {
            const dot = (ux*vx + uz*vz) / (lenU*lenV);
            if (dot < 0.9) turnPenalty = 1;
          }
        }
        stepCost = 1.0 * moveDist 
                 + 8.0 * turnPenalty 
                 + 2.0 * riskAtN;
      }

      const nextKey = `${nx},${nz},${nl}`;
      const tentativeG = currentG + stepCost;

      if (!gScore.has(nextKey) || tentativeG < gScore.get(nextKey)!) {
        cameFrom.set(nextKey, current);
        gScore.set(nextKey, tentativeG);

        const distToGoal = Math.sqrt((nx - goal.x)**2 + (alt - goal.y)**2 + (nz - goal.z)**2);
        const h = options.mission === "Delivery" ? distToGoal : distToGoal * 0.9;
        
        pq.enqueue(nextKey, tentativeG + h);
      }
    }
  }

  const t1 = performance.now();

  if (!finalKey) {
    return {
      algorithm: "astar3d",
      success: false,
      path: [],
      distance: 0, eta: 0, energy: 0, risk: 0, safety: 0, turns: 0, straightness: 0,
      computationTime: t1 - t0,
      fallbackUsed: false,
      message: "Failed to find path"
    };
  }

  // Reconstruct path
  const path: Vec3[] = [];
  let curr: string | undefined = finalKey;
  while (curr) {
    const [cx, cz, cl] = curr.split(",").map(Number);
    path.push({ x: cx, y: layers[cl], z: cz });
    curr = cameFrom.get(curr);
  }
  path.reverse();

  // Add precise start and end
  path[0] = { ...start, y: layers[startL] }; 
  path[path.length - 1] = { ...goal, y: layers[goalL] };

  // Remove redundant inline waypoints
  const cleanPath = path.filter((p, i, arr) => 
    i === 0 || i === arr.length - 1 || 
    (Math.abs(p.x - arr[i-1].x) > 1 || Math.abs(p.z - arr[i-1].z) > 1 || Math.abs(p.y - arr[i-1].y) > 1)
  );

  return {
    algorithm: "astar3d",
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
    debug: { explored }
  };
}
