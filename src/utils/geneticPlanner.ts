import { Box3, Vector3 } from "three";
import { type CostWeights, type MissionType, DELIVERY_ALTITUDE_UNITS, MEDICAL_MAX_SPEED } from "../store/useMissionStore";
import { type PathResult } from "./advancedPathPlanner";
import { getRiskPenalty } from "./riskZones";
import { distanceCost, turnCost, energyCost, altitudeDeviation, collisionPenalty, narrowGapPenalty, etaCost } from "./pathObjectives";
import { computePathMetrics } from "./pathMetrics";

/**
 * Genetic Algorithm path optimizer with mission-aware fitness.
 * 
 * Chromosome: [waypoint1, waypoint2, ..., waypointN] (3–6 intermediate waypoints)
 * Population: 40–80 chromosomes
 * Generations: 60–120
 * Mutation rate: 0.15
 * Elitism: top 10%
 * Crossover: single-point or blend
 * 
 * Fitness = 1 / (1 + objectiveCost)
 * 
 * Delivery GA objective:
 *   cost = 1.2D + 2.0E + 3.0R + 2.5N + 10.0C + 1.5·altDeviation
 * 
 * Medical GA objective:
 *   cost = 3.0·ETA + 2.5·T + 2.0·D + 2.0·R + 10.0·C
 */

// --- Types ---

type Chromosome = Vector3[];

export interface GAOptions {
  populationSize?: number;
  maxGenerations?: number;
  mutationRate?: number;
  elitismRatio?: number;
  batchSize?: number;
}

// --- Helpers ---

function randomBetween(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function buildFullPath(start: Vector3, waypoints: Chromosome, end: Vector3): Vector3[] {
  return [start.clone(), ...waypoints.map(w => w.clone()), end.clone()];
}

// --- Mission-specific fitness ---

/**
 * Evaluates fitness of a chromosome.
 * Returns objective cost (lower = better).
 */
function evaluateFitness(
  start: Vector3, waypoints: Chromosome, end: Vector3,
  obstacles: Box3[], weights: CostWeights | undefined, mission: MissionType
): number {
  const fullPath = buildFullPath(start, waypoints, end);

  const D = distanceCost(fullPath);
  const C = collisionPenalty(fullPath, obstacles);
  const T = turnCost(fullPath);

  // Risk cost (accumulated risk score)
  let riskScore = 0;
  let noFlyPenalty = 0;
  for (const wp of fullPath) {
    if (weights) {
      const riskData = getRiskPenalty(wp.x, wp.z, weights);
      if (riskData.isBlocked) noFlyPenalty += 500;
      riskScore += riskData.riskScoreAccumulator;
    }
  }
  const R = riskScore;

  if (mission === "Delivery") {
    // Delivery: cost = 1.2D + 2.0E + 3.0R + 2.5N + 10.0C + 1.5·altDeviation
    const E = energyCost(fullPath);
    const N = narrowGapPenalty(fullPath, obstacles);
    const altDev = altitudeDeviation(fullPath, DELIVERY_ALTITUDE_UNITS);
    return 1.2 * D + 2.0 * E + 3.0 * R + 2.5 * N + 10.0 * C + 1.5 * altDev + noFlyPenalty;
  } else {
    // Medical: cost = 3.0·ETA + 2.5·T + 2.0·D + 2.0·R + 10.0·C
    const SPEED = 12 * MEDICAL_MAX_SPEED;
    const ETA = etaCost(fullPath, SPEED);
    return 3.0 * ETA + 2.5 * T + 2.0 * D + 2.0 * R + 10.0 * C + noFlyPenalty;
  }
}

// --- GA Operations ---

function createRandomChromosome(
  start: Vector3, end: Vector3, _obstacles: Box3[], numWaypoints: number, mission: MissionType
): Chromosome {
  const waypoints: Chromosome = [];
  for (let i = 0; i < numWaypoints; i++) {
    const t = (i + 1) / (numWaypoints + 1);
    const base = new Vector3().lerpVectors(start, end, t);

    if (mission === "Delivery") {
      // Delivery: bias altitude near DELIVERY_ALTITUDE_UNITS, moderate lateral perturbation
      const perturbX = randomBetween(-25, 25);
      const perturbZ = randomBetween(-25, 25);
      const altitude = randomBetween(
        Math.max(3, DELIVERY_ALTITUDE_UNITS - 3),
        DELIVERY_ALTITUDE_UNITS + 10
      );
      waypoints.push(new Vector3(base.x + perturbX, altitude, base.z + perturbZ));
    } else {
      // Medical: bias waypoints toward straight line, higher altitude OK
      const perturbX = randomBetween(-15, 15);
      const perturbZ = randomBetween(-15, 15);
      const altitude = randomBetween(20, 70);
      waypoints.push(new Vector3(base.x + perturbX, altitude, base.z + perturbZ));
    }
  }
  return waypoints;
}

function tournamentSelect(population: { chromosome: Chromosome; fitness: number }[], tournamentSize: number): Chromosome {
  let best: { chromosome: Chromosome; fitness: number } | null = null;
  for (let i = 0; i < tournamentSize; i++) {
    const idx = Math.floor(Math.random() * population.length);
    if (!best || population[idx].fitness < best.fitness) {
      best = population[idx];
    }
  }
  return best!.chromosome.map(w => w.clone());
}

function crossover(parent1: Chromosome, parent2: Chromosome): [Chromosome, Chromosome] {
  const len = Math.min(parent1.length, parent2.length);
  if (len <= 1) return [parent1.map(w => w.clone()), parent2.map(w => w.clone())];

  // Single-point crossover
  const point = 1 + Math.floor(Math.random() * (len - 1));
  const child1 = [
    ...parent1.slice(0, point).map(w => w.clone()),
    ...parent2.slice(point).map(w => w.clone())
  ];
  const child2 = [
    ...parent2.slice(0, point).map(w => w.clone()),
    ...parent1.slice(point).map(w => w.clone())
  ];

  // Blend crossover: with 30% probability, blend adjacent waypoints
  if (Math.random() < 0.3 && len > 1) {
    const blendIdx = Math.floor(Math.random() * len);
    if (blendIdx < child1.length && blendIdx < parent2.length) {
      child1[blendIdx].lerp(parent2[blendIdx], 0.5);
    }
  }

  return [child1, child2];
}

function mutate(
  chromosome: Chromosome, rate: number,
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  mission: MissionType
): Chromosome {
  return chromosome.map(wp => {
    if (Math.random() < rate) {
      if (mission === "Delivery") {
        // Delivery mutation: bias altitude near DELIVERY_ALTITUDE_UNITS
        const dx = (Math.random() - 0.5) * 18;
        const dz = (Math.random() - 0.5) * 18;
        // Altitude biased toward delivery altitude
        const targetAlt = DELIVERY_ALTITUDE_UNITS + (Math.random() - 0.5) * 8;
        return new Vector3(
          clamp(wp.x + dx, bounds.minX, bounds.maxX),
          clamp(targetAlt, 3, 40),
          clamp(wp.z + dz, bounds.minZ, bounds.maxZ)
        );
      } else {
        // Medical mutation: bias waypoints toward straight line to goal
        const dx = (Math.random() - 0.5) * 12;
        const dz = (Math.random() - 0.5) * 12;
        const dy = (Math.random() - 0.5) * 15;
        return new Vector3(
          clamp(wp.x + dx, bounds.minX, bounds.maxX),
          clamp(wp.y + dy, 10, 80),
          clamp(wp.z + dz, bounds.minZ, bounds.maxZ)
        );
      }
    }
    return wp.clone();
  });
}

// --- Public API ---

export async function findGeneticPath(
  start: Vector3,
  end: Vector3,
  obstacles: Box3[],
  weights?: CostWeights,
  options?: GAOptions,
  seedChromosome?: Chromosome,
  mission: MissionType = "Delivery"
): Promise<PathResult> {
  const t0 = performance.now();

  const popSize = options?.populationSize ?? 60;
  const maxGen = options?.maxGenerations ?? 80;
  const mutRate = options?.mutationRate ?? 0.15;
  const eliteRatio = options?.elitismRatio ?? 0.1;
  const eliteCount = Math.max(2, Math.floor(popSize * eliteRatio));
  const batchSize = options?.batchSize ?? 10;
  
  // 3–6 waypoints based on distance
  const numWaypoints = Math.max(3, Math.min(6, Math.ceil(start.distanceTo(end) / 30)));

  // Compute bounds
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
  const bounds = { minX, maxX, minZ, maxZ };

  // Initialize population
  let population: { chromosome: Chromosome; fitness: number }[] = [];

  for (let i = 0; i < popSize; i++) {
    let chromo: Chromosome;
    if (seedChromosome && i < Math.floor(popSize * 0.4)) {
      // Seed 40% of population from provided chromosome (e.g., from Q-Learning)
      chromo = seedChromosome.map(w => {
        const dx = (Math.random() - 0.5) * (i === 0 ? 0 : 12);
        const dz = (Math.random() - 0.5) * (i === 0 ? 0 : 12);
        const dy = (Math.random() - 0.5) * (i === 0 ? 0 : 8);
        return new Vector3(
          clamp(w.x + dx, bounds.minX, bounds.maxX),
          clamp(w.y + dy, 3, 90),
          clamp(w.z + dz, bounds.minZ, bounds.maxZ)
        );
      });
    } else {
      chromo = createRandomChromosome(start, end, obstacles, numWaypoints, mission);
    }
    const fitness = evaluateFitness(start, chromo, end, obstacles, weights, mission);
    population.push({ chromosome: chromo, fitness });
  }

  let bestFitness = Infinity;
  let bestChromosome: Chromosome = population[0].chromosome;

  // Async chunked evolution
  return new Promise((resolve) => {
    let gen = 0;

    function runGenerations(startGen: number, endGen: number) {
      for (let g = startGen; g < endGen && g < maxGen; g++) {
        gen = g;
        // Sort by fitness (lower cost = better)
        population.sort((a, b) => a.fitness - b.fitness);

        // Track best
        if (population[0].fitness < bestFitness) {
          bestFitness = population[0].fitness;
          bestChromosome = population[0].chromosome.map(w => w.clone());
        }

        // New generation
        const newPop: { chromosome: Chromosome; fitness: number }[] = [];

        // Elitism: keep top 10%
        for (let i = 0; i < Math.min(eliteCount, population.length); i++) {
          newPop.push({
            chromosome: population[i].chromosome.map(w => w.clone()),
            fitness: population[i].fitness
          });
        }

        // Breed rest
        while (newPop.length < popSize) {
          const p1 = tournamentSelect(population, 3);
          const p2 = tournamentSelect(population, 3);
          const [c1, c2] = crossover(p1, p2);
          const m1 = mutate(c1, mutRate, bounds, mission);
          const m2 = mutate(c2, mutRate, bounds, mission);
          newPop.push({ chromosome: m1, fitness: evaluateFitness(start, m1, end, obstacles, weights, mission) });
          if (newPop.length < popSize) {
            newPop.push({ chromosome: m2, fitness: evaluateFitness(start, m2, end, obstacles, weights, mission) });
          }
        }

        population = newPop;
      }
    }

    function nextBatch() {
      const endGen = Math.min(gen + batchSize, maxGen);
      runGenerations(gen, endGen);
      gen = endGen;

      if (gen >= maxGen) {
        // Done — build final path
        const finalPath = buildFullPath(start, bestChromosome, end);
        const raw3D = finalPath.map(v => [v.x, v.y, v.z] as [number, number, number]);
        const raw2D = raw3D.map(p => [p[0], 0, p[2]] as [number, number, number]);

        const t1 = performance.now();
        const pathMetrics = computePathMetrics(finalPath);

        resolve({
          raw2D,
          raw3D,
          metrics: {
            actualDistance: pathMetrics.distance,
            actualRisk: bestFitness * 0.01,
            timeMs: t1 - t0,
            nodesExplored: popSize * maxGen,
            status: "Found",
            algorithm: "Genetic Algorithm",
            fallbackUsed: false,
          }
        });
      } else {
        setTimeout(nextBatch, 0);
      }
    }

    setTimeout(nextBatch, 0);
  });
}
