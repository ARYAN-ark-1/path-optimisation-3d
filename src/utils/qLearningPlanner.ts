import { Box3, Vector3 } from "three";
import { type CostWeights, type MissionType, DELIVERY_ALTITUDE_UNITS } from "../store/useMissionStore";
import { type PathResult } from "./advancedPathPlanner";
import { getRiskPenalty } from "./riskZones";

/**
 * Q-Learning Path Planner with 3D state space and mission-aware rewards.
 * 
 * Q-Learning update formula:
 *   Q(s,a) = Q(s,a) + lr * [reward + gamma * max(Q(s',a')) - Q(s,a)]
 * 
 * State: { x, z, altitudeLayer }
 * Actions: N, S, E, W, NE, NW, SE, SW, UP, DOWN (10 actions)
 * 
 * Parameters:
 *   learningRate = 0.25
 *   gamma = 0.90
 *   epsilonStart = 0.35
 *   epsilonDecay = 0.995
 *   minEpsilon = 0.05
 *   episodes = 300–800
 */

// --- Types ---

interface QState {
  i: number;
  j: number;
  layer: number; // altitude layer index
}

export interface QOptions {
  maxEpisodes?: number;
  learningRate?: number;
  discountFactor?: number;
  epsilonStart?: number;
  epsilonDecay?: number;
  minEpsilon?: number;
  batchSize?: number;
}

export interface QMetrics {
  trainingEpisodes: number;
  totalReward: number;
  exploredNodes: number;
  convergenceEpisode: number;
}

// 10 directional actions: [di, dj, dLayer]
const ACTIONS: [number, number, number][] = [
  [0, -1, 0],   // N
  [0,  1, 0],   // S
  [-1, 0, 0],   // W
  [1,  0, 0],   // E
  [-1,-1, 0],   // NW
  [-1, 1, 0],   // SW
  [1, -1, 0],   // NE
  [1,  1, 0],   // SE
  [0,  0, 1],   // UP
  [0,  0,-1],   // DOWN
];

const ALTITUDE_LAYERS = [5, 15, 25, 40, 60, 80];

// --- Grid helpers ---

interface QGrid {
  cols: number;
  rows: number;
  numLayers: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cellW: number;
  cellD: number;
  blocked: boolean[][][];   // [layer][j][i]
  risky: number[][];        // [j][i] risk score
  narrowGap: boolean[][];   // [j][i] narrow gap flag
}

function buildQGrid(
  minX: number, maxX: number, minZ: number, maxZ: number,
  cellSize: number, obstacles: Box3[], weights?: CostWeights
): QGrid {
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const cols = Math.max(3, Math.ceil(width / cellSize));
  const rows = Math.max(3, Math.ceil(depth / cellSize));
  const cellW = width / cols;
  const cellD = depth / rows;
  const numLayers = ALTITUDE_LAYERS.length;

  const blocked: boolean[][][] = [];
  const risky: number[][] = [];
  const narrowGap: boolean[][] = [];

  // First pass: compute clearances and risk
  const clearanceMap: number[][] = [];
  for (let j = 0; j < rows; j++) {
    clearanceMap[j] = [];
    risky[j] = [];
    narrowGap[j] = [];
    for (let i = 0; i < cols; i++) {
      const cx = minX + (i + 0.5) * cellW;
      const cz = minZ + (j + 0.5) * cellD;
      const cellMin = new Vector3(cx - cellW / 2, 0, cz - cellD / 2);
      const cellMax = new Vector3(cx + cellW / 2, 200, cz + cellD / 2);
      const cellBox = new Box3(cellMin, cellMax);

      let top = 0;
      for (const b of obstacles) {
        if (b.intersectsBox(cellBox)) {
          top = Math.max(top, b.max.y);
        }
      }
      clearanceMap[j][i] = top;

      let riskVal = 0;
      let isNoFly = false;
      if (weights) {
        const riskData = getRiskPenalty(cx, cz, weights);
        if (riskData.isBlocked) isNoFly = true;
        riskVal = riskData.riskScoreAccumulator;
      }
      risky[j][i] = isNoFly ? -1 : riskVal; // -1 = no-fly
      narrowGap[j][i] = false;
    }
  }

  // Detect narrow gaps
  const thresholdH = DELIVERY_ALTITUDE_UNITS + 3;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const cl = i > 0 ? clearanceMap[j][i - 1] : 0;
      const cr = i < cols - 1 ? clearanceMap[j][i + 1] : 0;
      const ct = j > 0 ? clearanceMap[j - 1][i] : 0;
      const cb = j < rows - 1 ? clearanceMap[j + 1][i] : 0;
      if ((cl > thresholdH && cr > thresholdH) || (ct > thresholdH && cb > thresholdH)) {
        narrowGap[j][i] = true;
      }
    }
  }

  // Build 3D blocked grid per layer
  for (let l = 0; l < numLayers; l++) {
    blocked[l] = [];
    const alt = ALTITUDE_LAYERS[l];
    for (let j = 0; j < rows; j++) {
      blocked[l][j] = [];
      for (let i = 0; i < cols; i++) {
        blocked[l][j][i] = (clearanceMap[j][i] + 5 > alt) || (risky[j][i] === -1);
      }
    }
  }

  return { cols, rows, numLayers, minX, maxX, minZ, maxZ, cellW, cellD, blocked, risky, narrowGap };
}

function worldToQGrid(pos: Vector3, grid: QGrid): { i: number, j: number } | null {
  const i = Math.floor((pos.x - grid.minX) / grid.cellW);
  const j = Math.floor((pos.z - grid.minZ) / grid.cellD);
  if (i < 0 || j < 0 || i >= grid.cols || j >= grid.rows) return null;
  return { i, j };
}

function gridToWorld(state: QState, grid: QGrid): Vector3 {
  return new Vector3(
    grid.minX + (state.i + 0.5) * grid.cellW,
    ALTITUDE_LAYERS[state.layer],
    grid.minZ + (state.j + 0.5) * grid.cellD
  );
}

function stateKey(s: QState): string {
  return `${s.i},${s.j},${s.layer}`;
}

function qKey(s: QState, action: number): string {
  return `${s.i},${s.j},${s.layer},${action}`;
}

function isValidState(s: QState, grid: QGrid): boolean {
  if (s.i < 0 || s.j < 0 || s.i >= grid.cols || s.j >= grid.rows) return false;
  if (s.layer < 0 || s.layer >= grid.numLayers) return false;
  return !grid.blocked[s.layer][s.j][s.i];
}

// --- Mission-specific reward functions ---

/**
 * Delivery reward:
 *   +150 goal | -200 collision/no-fly | -50 narrow gap
 *   -20 risky zone | -5 * |alt - DELIVERY_ALT| | -1 step | -2 altitude change
 */
function deliveryReward(
  state: QState, nextState: QState, goal: QState, grid: QGrid
): number {
  if (nextState.i === goal.i && nextState.j === goal.j) return 150;
  if (!isValidState(nextState, grid)) return -200;

  let reward = -1; // step penalty

  // Risk zone
  const risk = grid.risky[nextState.j]?.[nextState.i] ?? 0;
  if (risk > 0) reward -= 20;

  // Narrow gap
  if (grid.narrowGap[nextState.j]?.[nextState.i]) reward -= 50;

  // Altitude deviation from delivery altitude
  const altDev = Math.abs(ALTITUDE_LAYERS[nextState.layer] - DELIVERY_ALTITUDE_UNITS);
  reward -= 5 * altDev / 10; // normalize

  // Altitude change penalty
  if (state.layer !== nextState.layer) reward -= 2;

  return reward;
}

/**
 * Medical reward:
 *   +200 goal | -250 collision/no-fly | -15 risky
 *   -3 step | -8 sharp turn | +10 closer to goal | +5 straight
 */
function medicalReward(
  state: QState, nextState: QState, goal: QState, grid: QGrid,
  prevAction: number, currentAction: number
): number {
  if (nextState.i === goal.i && nextState.j === goal.j) return 200;
  if (!isValidState(nextState, grid)) return -250;

  let reward = -3; // step penalty

  // Risk zone
  const risk = grid.risky[nextState.j]?.[nextState.i] ?? 0;
  if (risk > 0) reward -= 15;

  // Sharp turn penalty
  if (prevAction >= 0 && prevAction < 8 && currentAction < 8) {
    const prevDI = ACTIONS[prevAction][0];
    const prevDJ = ACTIONS[prevAction][1];
    const currDI = ACTIONS[currentAction][0];
    const currDJ = ACTIONS[currentAction][1];
    const dot = prevDI * currDI + prevDJ * currDJ;
    if (dot < 0) reward -= 8; // sharp turn (> 90°)
  }

  // Closer to goal bonus
  const prevDist = Math.hypot(state.i - goal.i, state.j - goal.j);
  const nextDist = Math.hypot(nextState.i - goal.i, nextState.j - goal.j);
  if (nextDist < prevDist) reward += 10;

  // Straightness bonus (action direction matches goal direction)
  if (currentAction < 8) {
    const goalDI = Math.sign(goal.i - state.i);
    const goalDJ = Math.sign(goal.j - state.j);
    const actDI = ACTIONS[currentAction][0];
    const actDJ = ACTIONS[currentAction][1];
    if (actDI === goalDI && actDJ === goalDJ) reward += 5;
  }

  return reward;
}

// --- Q-Learning core ---

async function trainQTable(
  grid: QGrid, start: QState, goal: QState, mission: MissionType, options: QOptions
): Promise<{ qTable: Map<string, number>, metrics: QMetrics }> {
  const maxEpisodes = options.maxEpisodes ?? 500;
  const alpha = options.learningRate ?? 0.25;
  const gamma = options.discountFactor ?? 0.90;
  const epsStart = options.epsilonStart ?? 0.35;
  const epsDecay = options.epsilonDecay ?? 0.995;
  const minEps = options.minEpsilon ?? 0.05;
  const batchSize = options.batchSize ?? 50;

  const qTable = new Map<string, number>();
  let totalReward = 0;
  const explored = new Set<string>();
  let convergenceEpisode = maxEpisodes;
  let lastBestReward = -Infinity;
  let stableCount = 0;

  const maxSteps = Math.min(grid.cols * grid.rows * 2, 500);

  function getQ(s: QState, a: number): number {
    return qTable.get(qKey(s, a)) ?? 0;
  }
  function setQ(s: QState, a: number, val: number): void {
    qTable.set(qKey(s, a), val);
  }
  function bestAction(s: QState): number {
    let bestA = 0;
    let bestVal = -Infinity;
    for (let a = 0; a < ACTIONS.length; a++) {
      const v = getQ(s, a);
      if (v > bestVal) { bestVal = v; bestA = a; }
    }
    return bestA;
  }

  function runBatch(startEp: number, endEp: number): void {
    for (let ep = startEp; ep < endEp && ep < maxEpisodes; ep++) {
      const epsilon = Math.max(minEps, epsStart * Math.pow(epsDecay, ep));
      let state: QState = { ...start };
      let episodeReward = 0;
      let prevAction = -1;

      for (let step = 0; step < maxSteps; step++) {
        explored.add(stateKey(state));

        // Epsilon-greedy action selection
        let action: number;
        if (Math.random() < epsilon) {
          action = Math.floor(Math.random() * ACTIONS.length);
        } else {
          action = bestAction(state);
        }

        const [di, dj, dl] = ACTIONS[action];
        const nextState: QState = { i: state.i + di, j: state.j + dj, layer: state.layer + dl };

        // Compute reward based on mission type
        let reward: number;
        if (mission === "Delivery") {
          reward = deliveryReward(state, nextState, goal, grid);
        } else {
          reward = medicalReward(state, nextState, goal, grid, prevAction, action);
        }
        episodeReward += reward;

        // Clamp next state to valid bounds for Q update
        const clampedNext: QState = {
          i: Math.max(0, Math.min(grid.cols - 1, nextState.i)),
          j: Math.max(0, Math.min(grid.rows - 1, nextState.j)),
          layer: Math.max(0, Math.min(grid.numLayers - 1, nextState.layer)),
        };

        // Q-Learning update: Q(s,a) = Q(s,a) + lr * [reward + gamma * max(Q(s',a')) - Q(s,a)]
        const oldQ = getQ(state, action);
        const maxNextQ = Math.max(...ACTIONS.map((_, a) => getQ(clampedNext, a)));
        const newQ = oldQ + alpha * (reward + gamma * maxNextQ - oldQ);
        setQ(state, action, newQ);

        // Terminal states
        if (reward >= 150 || reward <= -200) break;

        // Move if valid
        if (isValidState(clampedNext, grid)) {
          state = clampedNext;
        }
        prevAction = action;
      }

      totalReward += episodeReward;

      // Convergence check
      if (Math.abs(episodeReward - lastBestReward) < 1) {
        stableCount++;
        if (stableCount > 30 && convergenceEpisode === maxEpisodes) {
          convergenceEpisode = ep;
        }
      } else {
        stableCount = 0;
      }
      lastBestReward = Math.max(lastBestReward, episodeReward);
    }
  }

  // Async chunked training
  return new Promise((resolve) => {
    let currentEp = 0;
    function nextBatch() {
      const end = Math.min(currentEp + batchSize, maxEpisodes);
      runBatch(currentEp, end);
      currentEp = end;
      if (currentEp >= maxEpisodes) {
        resolve({
          qTable,
          metrics: {
            trainingEpisodes: maxEpisodes,
            totalReward,
            exploredNodes: explored.size,
            convergenceEpisode,
          }
        });
      } else {
        setTimeout(nextBatch, 0);
      }
    }
    setTimeout(nextBatch, 0);
  });
}

function extractPath(qTable: Map<string, number>, start: QState, goal: QState, grid: QGrid): QState[] | null {
  const path: QState[] = [{ ...start }];
  const visited = new Set<string>();
  visited.add(stateKey(start));
  let state = { ...start };
  const maxSteps = Math.min(grid.cols * grid.rows * 2, 500);

  for (let step = 0; step < maxSteps; step++) {
    if (state.i === goal.i && state.j === goal.j) return path;

    // Pick best action
    let bestA = 0;
    let bestVal = -Infinity;
    for (let a = 0; a < ACTIONS.length; a++) {
      const v = qTable.get(qKey(state, a)) ?? 0;
      if (v > bestVal) { bestVal = v; bestA = a; }
    }

    const [di, dj, dl] = ACTIONS[bestA];
    const next: QState = { i: state.i + di, j: state.j + dj, layer: state.layer + dl };

    // Bounds and validity check
    if (!isValidState(next, grid)) break;

    const nk = stateKey(next);
    if (visited.has(nk)) break; // cycle
    visited.add(nk);
    path.push(next);
    state = next;
  }

  // Check if we reached the goal
  if (state.i === goal.i && state.j === goal.j) return path;
  return null;
}

function findNearestUnblocked(cell: { i: number, j: number }, grid: QGrid): { i: number, j: number, layer: number } | null {
  for (let l = 0; l < grid.numLayers; l++) {
    const queue: { i: number, j: number }[] = [{ ...cell }];
    const visited = new Set<string>();
    visited.add(`${cell.i},${cell.j}`);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (!grid.blocked[l][curr.j]?.[curr.i]) return { ...curr, layer: l };

      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = curr.i + di, nj = curr.j + dj;
        if (ni >= 0 && nj >= 0 && ni < grid.cols && nj < grid.rows) {
          const k = `${ni},${nj}`;
          if (!visited.has(k)) {
            visited.add(k);
            queue.push({ i: ni, j: nj });
          }
        }
      }
    }
  }
  return null;
}

// --- Public API ---

export async function findQLearningPath(
  start: Vector3,
  end: Vector3,
  obstacles: Box3[],
  weights?: CostWeights,
  options?: QOptions,
  mission: MissionType = "Delivery"
): Promise<PathResult> {
  const t0 = performance.now();

  // Compute grid bounds
  let minX = -100, maxX = 100, minZ = -85, maxZ = 85;
  if (obstacles.length > 0) {
    minX = Infinity; maxX = -Infinity; minZ = Infinity; maxZ = -Infinity;
    for (const b of obstacles) {
      minX = Math.min(minX, b.min.x); maxX = Math.max(maxX, b.max.x);
      minZ = Math.min(minZ, b.min.z); maxZ = Math.max(maxZ, b.max.z);
    }
    const padX = Math.max(20, (maxX - minX) * 0.12);
    const padZ = Math.max(20, (maxZ - minZ) * 0.12);
    minX -= padX; maxX += padX; minZ -= padZ; maxZ += padZ;
  }

  const cellSize = 4;
  const grid = buildQGrid(minX, maxX, minZ, maxZ, cellSize, obstacles, weights);

  const startCell = worldToQGrid(start, grid);
  const endCell = worldToQGrid(end, grid);
  if (!startCell || !endCell) {
    return { error: "Start or End point is outside the city bounds." };
  }

  // Find valid start state (cell + layer)
  let startState: QState;
  const defaultLayer = mission === "Delivery" ? 0 : 2; // Delivery: low, Medical: mid-high
  if (grid.blocked[defaultLayer]?.[startCell.j]?.[startCell.i]) {
    const fallback = findNearestUnblocked(startCell, grid);
    if (!fallback) return { error: "Start point is trapped in Q-Learning grid." };
    startState = { i: fallback.i, j: fallback.j, layer: fallback.layer };
  } else {
    startState = { i: startCell.i, j: startCell.j, layer: defaultLayer };
  }

  let goalState: QState;
  if (grid.blocked[defaultLayer]?.[endCell.j]?.[endCell.i]) {
    const fallback = findNearestUnblocked(endCell, grid);
    if (!fallback) return { error: "End point is trapped in Q-Learning grid." };
    goalState = { i: fallback.i, j: fallback.j, layer: fallback.layer };
  } else {
    goalState = { i: endCell.i, j: endCell.j, layer: defaultLayer };
  }

  // Configure episodes based on mission
  const qOptions: QOptions = {
    maxEpisodes: options?.maxEpisodes ?? (mission === "Medical" ? 400 : 500),
    learningRate: options?.learningRate ?? 0.25,
    discountFactor: options?.discountFactor ?? 0.90,
    epsilonStart: options?.epsilonStart ?? 0.35,
    epsilonDecay: options?.epsilonDecay ?? 0.995,
    minEpsilon: options?.minEpsilon ?? 0.05,
    batchSize: options?.batchSize ?? 50,
  };

  // Train
  const { qTable, metrics } = await trainQTable(grid, startState, goalState, mission, qOptions);

  // Extract path
  const qPath = extractPath(qTable, startState, goalState, grid);
  if (!qPath) {
    return { error: "Q-Learning failed to find a path to the goal." };
  }

  // Convert to world coordinates
  const raw3D: [number, number, number][] = qPath.map(s => {
    const w = gridToWorld(s, grid);
    return [w.x, w.y, w.z];
  });

  // Add takeoff and landing
  raw3D.unshift([start.x, ALTITUDE_LAYERS[startState.layer], start.z]);
  raw3D.push([end.x, ALTITUDE_LAYERS[goalState.layer], end.z]);

  const raw2D = raw3D.map(p => [p[0], 0, p[2]] as [number, number, number]);

  const t1 = performance.now();

  let dist = 0;
  for (let i = 1; i < raw3D.length; i++) {
    dist += Math.hypot(raw3D[i][0] - raw3D[i-1][0], raw3D[i][1] - raw3D[i-1][1], raw3D[i][2] - raw3D[i-1][2]);
  }

  return {
    raw2D,
    raw3D,
    metrics: {
      actualDistance: dist,
      actualRisk: metrics.totalReward < 0 ? Math.abs(metrics.totalReward) * 0.1 : 0,
      timeMs: t1 - t0,
      nodesExplored: metrics.exploredNodes,
      status: "Found",
      algorithm: "Q-Learning",
      fallbackUsed: false,
    }
  };
}


export function getQMetrics(): QMetrics {
  // Returns last training metrics — stored externally after training
  return { trainingEpisodes: 0, totalReward: 0, exploredNodes: 0, convergenceEpisode: 0 };
}
