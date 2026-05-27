import { Vector3, CatmullRomCurve3 } from "three";
import { getNearestSafeZone } from "./riskZones";
import { findAdvancedPath } from "./advancedPathPlanner";

import { useDroneControls } from "../store/useDroneControls";
import { useDroneState } from "../store/useDroneState";
import { useMissionStore } from "../store/useMissionStore";

export function triggerEmergencyLanding(currentPos: Vector3) {
  const safeZone = getNearestSafeZone(currentPos.x, currentPos.z);
  if (!safeZone) {
    console.error("No safe zone found for emergency landing.");
    return;
  }

  // Set y to drone's current height, but landing pad is at 1.5
  const start = currentPos;
  const end = new Vector3(safeZone.x, 1.5, safeZone.z);

  const { weights, algorithm } = useMissionStore.getState();

  // In emergency, we just go to ground, no valid path planning required
  const meta = findAdvancedPath(start, end, 4, [], weights, algorithm);
  if (!meta || 'error' in meta) {
    console.error("Emergency path could not be found.", meta ? (meta as any).error : "");
    return;
  }

  const { setRawPath2D, setRawPath3D, setSmoothPath3D, setPlaying, setProgress } = useDroneControls.getState();
  const { setEmergencyMode, setPathMetrics } = useDroneState.getState();

  setEmergencyMode(true);
  if (!('error' in meta)) {
    setPathMetrics(meta.metrics.status, meta.metrics.nodesExplored, meta.metrics.algorithm, meta.metrics.failReason);
  }
  
  setRawPath2D(meta.raw2D.map((p: [number, number, number]) => [p[0], 0, p[2]]));
  setRawPath3D(meta.raw3D);
  
  const pts = meta.raw3D.map((p: [number, number, number]) => new Vector3(p[0], p[1], p[2]));
  pts.unshift(currentPos);
  
  const curve = new CatmullRomCurve3(pts, false, "catmullrom", 0.45);
  const smooth = curve.getPoints(200);
  
  setSmoothPath3D(smooth.map((v) => [v.x, v.y, v.z]));
  setProgress(0);
  setPlaying(true);
}
