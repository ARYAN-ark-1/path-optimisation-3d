import { type Vec3 } from "./types";
import { WorldModel } from "./worldModel";

export function distance(path: Vec3[]): number {
  if (path.length < 2) return 0;
  let d = 0;
  for (let i = 1; i < path.length; i++) {
    const dx = path[i].x - path[i - 1].x;
    const dy = path[i].y - path[i - 1].y;
    const dz = path[i].z - path[i - 1].z;
    d += Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  return d;
}

export function turns(path: Vec3[]): number {
  if (path.length < 3) return 0;
  let count = 0;
  for (let i = 1; i < path.length - 1; i++) {
    const ux = path[i].x - path[i - 1].x;
    const uy = path[i].y - path[i - 1].y;
    const uz = path[i].z - path[i - 1].z;
    const vx = path[i + 1].x - path[i].x;
    const vy = path[i + 1].y - path[i].y;
    const vz = path[i + 1].z - path[i].z;

    const lenU = Math.sqrt(ux * ux + uy * uy + uz * uz);
    const lenV = Math.sqrt(vx * vx + vy * vy + vz * vz);

    if (lenU > 0.001 && lenV > 0.001) {
      const dot = (ux * vx + uy * vy + uz * vz) / (lenU * lenV);
      const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
      if (angle > (20 * Math.PI) / 180) { // > 20 degrees
        count++;
      }
    }
  }
  return count;
}

export function turnCost(path: Vec3[]): number {
  if (path.length < 3) return 0;
  let t = 0;
  for (let i = 1; i < path.length - 1; i++) {
    const ux = path[i].x - path[i - 1].x;
    const uy = path[i].y - path[i - 1].y;
    const uz = path[i].z - path[i - 1].z;
    const vx = path[i + 1].x - path[i].x;
    const vy = path[i + 1].y - path[i].y;
    const vz = path[i + 1].z - path[i].z;

    const lenU = Math.sqrt(ux * ux + uy * uy + uz * uz);
    const lenV = Math.sqrt(vx * vx + vy * vy + vz * vz);

    if (lenU > 0.001 && lenV > 0.001) {
      const dot = (ux * vx + uy * vy + uz * vz) / (lenU * lenV);
      t += Math.acos(Math.max(-1, Math.min(1, dot)));
    }
  }
  return t;
}

export function straightness(path: Vec3[]): number {
  if (path.length < 2) return 100;
  const d = distance(path);
  if (d === 0) return 100;
  const start = path[0];
  const end = path[path.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const directDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  return Math.round((directDist / d) * 100);
}

export function energy(path: Vec3[]): number {
  if (path.length < 2) return 0;
  const D = distance(path);
  let A = 0;
  for (let i = 1; i < path.length; i++) {
    A += Math.abs(path[i].y - path[i - 1].y);
  }
  const T = turnCost(path);
  const H = path.length; // 1 unit of hover penalty per waypoint

  return 8 * D + 35 * A + 20 * T + 50 * H;
}

export function eta(path: Vec3[], speed: number): number {
  if (speed <= 0) return Infinity;
  return distance(path) / speed;
}

export function risk(path: Vec3[], world: WorldModel): number {
  if (path.length === 0) return 0;
  let r = 0;
  for (const p of path) {
    r += world.riskAt(p);
  }
  return r / path.length;
}

export function safety(path: Vec3[], world: WorldModel): number {
  const R = risk(path, world);
  let collisionPenalty = 0;
  
  for (let i = 0; i < path.length - 1; i++) {
    const samples = world.sampleSegment(path[i], path[i + 1], 1);
    for (const s of samples) {
      if (world.isCollision3D(s)) collisionPenalty += 10;
    }
  }

  const s = 100 - R - collisionPenalty;
  return Math.max(0, Math.min(100, Math.round(s)));
}

function resample(path: Vec3[], count: number): Vec3[] {
  if (path.length === 0) return [];
  if (path.length === 1) return Array(count).fill({ ...path[0] });

  const cumDist = [0];
  for (let i = 1; i < path.length; i++) {
    const dx = path[i].x - path[i - 1].x;
    const dy = path[i].y - path[i - 1].y;
    const dz = path[i].z - path[i - 1].z;
    cumDist.push(cumDist[i - 1] + Math.sqrt(dx * dx + dy * dy + dz * dz));
  }
  const totalDist = cumDist[cumDist.length - 1];
  if (totalDist === 0) return Array(count).fill({ ...path[0] });

  const result: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const target = (i / (count - 1)) * totalDist;
    let seg = 0;
    for (let j = 1; j < cumDist.length; j++) {
      if (cumDist[j] >= target) {
        seg = j - 1;
        break;
      }
      if (j === cumDist.length - 1) seg = j - 1;
    }
    const segLen = cumDist[seg + 1] - cumDist[seg];
    const t = segLen === 0 ? 0 : (target - cumDist[seg]) / segLen;
    result.push({
      x: path[seg].x + (path[seg + 1].x - path[seg].x) * t,
      y: path[seg].y + (path[seg + 1].y - path[seg].y) * t,
      z: path[seg].z + (path[seg + 1].z - path[seg].z) * t,
    });
  }
  return result;
}

export function pathDifference(pathA: Vec3[], pathB: Vec3[]): number {
  if (pathA.length < 2 || pathB.length < 2) return 0;
  const aRes = resample(pathA, 50);
  const bRes = resample(pathB, 50);

  let totalDiff = 0;
  for (let i = 0; i < 50; i++) {
    const dx = aRes[i].x - bRes[i].x;
    const dy = aRes[i].y - bRes[i].y;
    const dz = aRes[i].z - bRes[i].z;
    totalDiff += Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  const avgDiff = totalDiff / 50;
  // Normalize against ~50 units map difference
  const percentage = Math.min(100, Math.round((avgDiff / 50) * 100));
  return percentage;
}
