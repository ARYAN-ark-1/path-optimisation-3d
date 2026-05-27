import { forwardRef, useEffect, useRef } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Group, Vector3, CatmullRomCurve3, Quaternion } from "three";
import { useDroneControls } from "../store/useDroneControls";
import { useDroneState } from "../store/useDroneState";
import { useMissionStore, DELIVERY_ALTITUDE_UNITS, MEDICAL_MAX_SPEED } from "../store/useMissionStore";
import { calculateBatteryDrain } from "../utils/energy";
import { triggerEmergencyLanding } from "../utils/emergencyLanding";


interface DroneProps {
  scale?: number;
}

const Drone = forwardRef<Group, DroneProps>(({ scale = 1 }, ref) => {

  const { scene } = useGLTF("/models/Drone.glb") as any;

  const {
    isPlaying,
    progress,
    setProgress,
    setPlaying,
    smoothPath3D,
    resetTrigger,
  } = useDroneControls();

  const drainBattery = useDroneState((s) => s.drainBattery);
  const addEnergyUsed = useDroneState((s) => s.addEnergyUsed);

  const curveRef = useRef<CatmullRomCurve3 | null>(null);
  useEffect(() => {
    if (smoothPath3D && smoothPath3D.length > 1) {
      const pts = smoothPath3D.map((p: [number, number, number]) => new Vector3(p[0], p[1], p[2]));
      curveRef.current = new CatmullRomCurve3(pts, false, "catmullrom", 0.45);
    } else curveRef.current = null;
  }, [smoothPath3D]);

  useEffect(() => {
    if (ref && (ref as any).current) {
      const obj = (ref as any).current as Group;
      if (smoothPath3D && smoothPath3D.length > 0) {
        const s = smoothPath3D[0];
        obj.position.set(s[0], s[1], s[2]);
      } else {
        obj.position.set(0, 1.5, 0);
      }
      setPlaying(false);
      setProgress(0);
    }
  }, [resetTrigger]);

  const takenOffRef = useRef(false);
  const landingRef = useRef(false);
  const prevPos = useRef(new Vector3());
  const nextPos = new Vector3();
  const q = new Quaternion();

  useFrame((_, delta) => {
    if (!ref || !(ref as any).current) return;
    const drone = (ref as any).current as Group;
    const curve = curveRef.current;
    if (!curve || smoothPath3D.length === 0) {
      return;
    }

    const { mission } = useMissionStore.getState();
    const isDelivery = mission === "Delivery";
    const isMedical = mission === "Medical";

    if (!isPlaying && progress === 0) {
      const start = smoothPath3D[0];
      // Delivery: stay at ground level before takeoff
      const hoverY = isDelivery ? Math.max(0.5, start[1] - 2) : Math.max(3, start[1] - 6);
      drone.position.lerp(new Vector3(start[0], hoverY, start[2]), 0.15);
      takenOffRef.current = false;
      landingRef.current = false;
      return;
    }

    if (isPlaying && !takenOffRef.current) {
      const firstAlt = smoothPath3D[0][1];
      // Delivery: takeoff to DELIVERY_ALTITUDE (5 units)
      // Medical: takeoff to first waypoint altitude quickly
      const desiredY = isDelivery ? Math.max(DELIVERY_ALTITUDE_UNITS, firstAlt) : Math.max(firstAlt, 6);
      const takeoffSpeed = isMedical ? 5 : isDelivery ? 2 : 3;
      drone.position.y = drone.position.y + (desiredY - drone.position.y) * Math.min(1, takeoffSpeed * delta);
      if (Math.abs(drone.position.y - desiredY) < 0.6) {
        takenOffRef.current = true;
      }
      return;
    }

    // Flight speed: medical is faster
    const baseSpeed = 0.045;
    const speedMultiplier = isMedical ? MEDICAL_MAX_SPEED : isDelivery ? 0.8 : 1.0;

    let next = progress;
    if (isPlaying) {
      next = progress + delta * baseSpeed * speedMultiplier;
      if (next >= 1) {
        landingRef.current = true;
        setPlaying(false);
        setProgress(1);
        const { setPlannerStatus } = useDroneControls.getState();
        setPlannerStatus("completed");
        return;
      }
    }

    curve.getPointAt(next, nextPos);

    // Landing phase
    if (landingRef.current || next > 0.85) {
      const t = Math.min(1, (next - 0.85) / 0.15);
      const endY = smoothPath3D[smoothPath3D.length - 1][1];
      // Delivery: land to ground (0.5), Medical: land to waypoint altitude
      const groundY = isDelivery ? 0.5 : 1.5;
      nextPos.y = endY * (1 - t) + groundY * t;
    }



    const velocity = nextPos.clone().sub(prevPos.current).divideScalar(Math.max(delta, 1e-6));
    
    if (isPlaying && takenOffRef.current) {
      const speed = velocity.length();
      const altChange = nextPos.y - prevPos.current.y;
      const { batteryDrain, energyUsed } = calculateBatteryDrain(speed, altChange, delta);
      
      drainBattery(batteryDrain);
      addEnergyUsed(energyUsed);
      
      const currentState = useDroneState.getState();
      if (currentState.battery < 10 && !currentState.isEmergencyMode) {
        triggerEmergencyLanding(nextPos);
        return;
      }
    }

    const forward = curve.getTangentAt(Math.max(0, Math.min(1, next))).normalize();

    const targetQuat = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), forward);

    const pitch = Math.max(-0.4, Math.min(0.4, -velocity.z * 0.02 - velocity.length() * 0.01));
    const roll = Math.max(-0.5, Math.min(0.5, -velocity.x * 0.02));

    q.copy(targetQuat);
    q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch));
    q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll));

    drone.quaternion.slerp(q, Math.min(1, 6 * delta));

    setProgress(next);
    drone.position.copy(nextPos);
    prevPos.current.copy(nextPos);
  });

  return <primitive ref={ref as any} object={scene} scale={scale} />;
});

useGLTF.preload("/models/Drone.glb");
export default Drone;
