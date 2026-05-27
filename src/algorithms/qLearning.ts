import { type Vec3, type PlannerOptions, type PathResult } from "./types";
import { WorldModel, mapBounds } from "./worldModel";
import { runRoadAirCorridorPlanner } from "./roadAirCorridorPlanner";
import { distance, eta, energy, risk, safety, turns, straightness } from "./metrics";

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

export async function runQLearning(
  start: Vec3,
  goal: Vec3,
  world: WorldModel,
  options: PlannerOptions
): Promise<PathResult> {
  const t0 = performance.now();
  
  // 1. Get teacher path
  const teacherResult = runRoadAirCorridorPlanner(start, goal, world, options);
  if (!teacherResult.success) {
    return {
      algorithm: "qLearning",
      success: false,
      path: [],
      distance: 0, eta: 0, energy: 0, risk: 0, safety: 0, turns: 0, straightness: 0,
      computationTime: performance.now() - t0,
      fallbackUsed: false,
      message: "Teacher path failed. Q-learning aborted."
    };
  }
  
  const teacherPath = teacherResult.path;

  // Q-Learning params
  const episodes = 400; // Less episodes needed due to corridor guidance
  const alpha = 0.1;
  const gamma = 0.9;
  let epsilon = 0.8;
  const epsilonDecay = 0.99;
  
  const gs = 6; // gridSize
  const qTable = new Map<string, number[]>();
  
  function getStateKey(x: number, y: number, z: number) {
    return `${Math.round(x/gs)*gs},${Math.round(y)},${Math.round(z/gs)*gs}`;
  }
  
  function getQVals(key: string) {
    if (!qTable.has(key)) qTable.set(key, new Array(ACTIONS.length).fill(0));
    return qTable.get(key)!;
  }
  
  // Corridor logic: Is a point close to the teacher path?
  function isInCorridor(p: Vec3): boolean {
    for (const t of teacherPath) {
      if (Math.hypot(p.x - t.x, p.z - t.z) < 25 && Math.abs(p.y - t.y) < 20) return true;
    }
    return false;
  }

  let bestSuccessfulPath: Vec3[] | null = null;
  let bestReward = -Infinity;

  let currentEpisode = 0;
  
  return new Promise((resolve) => {
    function trainChunk() {
      const chunkEnd = Math.min(currentEpisode + 30, episodes);
      
      for (; currentEpisode < chunkEnd; currentEpisode++) {
        // Stop early if exceeding 2.5s to avoid freezing
        if (performance.now() - t0 > 2500) break;
        
        let curr = { ...start };
        let currKey = getStateKey(curr.x, curr.y, curr.z);
        const maxSteps = 150;
        let epReward = 0;
        let epPath: Vec3[] = [curr];
        
        for (let step = 0; step < maxSteps; step++) {
          const qVals = getQVals(currKey);
          let actionIdx = 0;
          
          if (Math.random() < epsilon) {
            actionIdx = Math.floor(Math.random() * ACTIONS.length);
          } else {
            actionIdx = qVals.indexOf(Math.max(...qVals));
          }
          
          const act = ACTIONS[actionIdx];
          const next = {
            x: curr.x + act.dx * gs,
            y: curr.y + act.dl * 5,
            z: curr.z + act.dz * gs
          };
          
          // Constrain exploration to map bounds and corridor
          let reward = 0;
          let done = false;
          
          if (next.x < mapBounds.minX || next.x > mapBounds.maxX || next.z < mapBounds.minZ || next.z > mapBounds.maxZ || !isInCorridor(next)) {
            reward = -100;
            done = true;
          } else if (!world.isSegmentSafe(curr, next, options)) {
            reward = -200;
            done = true; // Hit obstacle
          } else {
            // Safe step
            epPath.push(next);
            const distToGoal = Math.hypot(next.x - goal.x, next.y - goal.y, next.z - goal.z);
            reward = -1 - (world.riskAt(next) * 0.1);
            
            if (distToGoal < gs * 1.5) {
              reward = 1000;
              epPath.push(goal);
              done = true;
            }
          }
          
          epReward += reward;
          
          const nextKey = getStateKey(next.x, next.y, next.z);
          const nextQ = getQVals(nextKey);
          const maxNextQ = Math.max(...nextQ);
          
          qVals[actionIdx] = qVals[actionIdx] + alpha * (reward + gamma * maxNextQ - qVals[actionIdx]);
          
          if (done) {
            if (reward === 1000 && epReward > bestReward) {
              bestReward = epReward;
              bestSuccessfulPath = [...epPath];
            }
            break;
          }
          
          curr = next;
          currKey = nextKey;
        }
        epsilon *= epsilonDecay;
      }
      
      if (currentEpisode < episodes && performance.now() - t0 <= 2500) {
        requestAnimationFrame(trainChunk);
      } else {
        finish();
      }
    }
    
    function finish() {
      const t1 = performance.now();
      
      if (!bestSuccessfulPath) {
        // Fallback to teacher path if Q-Learning failed to find anything better
        return resolve({
          algorithm: "qLearning",
          success: true,
          path: teacherPath,
          rawPath: teacherPath,
          distance: distance(teacherPath),
          eta: eta(teacherPath, options.speed),
          energy: energy(teacherPath),
          risk: risk(teacherPath, world),
          safety: safety(teacherPath, world),
          turns: turns(teacherPath),
          straightness: straightness(teacherPath),
          computationTime: t1 - t0,
          fallbackUsed: true,
          message: "Q-Learning failed to converge. Returned Teacher path."
        });
      }
      
      const cleanPath = bestSuccessfulPath.filter((p, i, arr) => 
        i === 0 || i === arr.length - 1 || 
        (Math.abs(p.x - arr[i-1].x) > 1 || Math.abs(p.z - arr[i-1].z) > 1 || Math.abs(p.y - arr[i-1].y) > 1)
      );
      
      resolve({
        algorithm: "qLearning",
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
      });
    }
    
    trainChunk();
  });
}
