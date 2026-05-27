import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { DirectionalLight } from "three";
import { useWorldStore } from "../store/useWorldStore";

/**
 * Place this inside the Canvas. It controls a directional 'sun' and ambient intensity.
 * It does not render UI; use the store for toggles.
 */
export default function DayNightCycle() {
  const sunRef = useRef<DirectionalLight | null>(null);
  const { timeOfDay, running, setTime } = useWorldStore();

  useFrame((_, delta) => {
    if (running) {
      const t = (timeOfDay + delta * 0.01) % 1; // speed of day/night
      setTime(t);
    }
    // compute sun position (simple orbit)
    const angle = (useWorldStore.getState().timeOfDay - 0.25) * Math.PI * 2; // shift so noon is at top
    const radius = 200;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (sunRef.current) {
      (sunRef.current as any).position.set(x, Math.max(20, y), -20);
      (sunRef.current as any).intensity = Math.max(0.12, Math.sin(angle) * 1.6);
      (sunRef.current as any).color.setHSL(0.08, 0.6, Math.max(0.4, Math.sin(angle) * 0.5 + 0.5));
    }
    // also adjust ambient globally via scene (can't set ambient from outside easily) -- handled in ThreeScene by reading timeOfDay
  });

  return (
    <directionalLight
      ref={sunRef as any}
      castShadow
      shadow-mapSize-width={2048}
      shadow-mapSize-height={2048}
      shadow-camera-left={-200}
      shadow-camera-right={200}
      shadow-camera-top={200}
      shadow-camera-bottom={-200}
      position={[100, 200, 100]}
      intensity={0.9}
    />
  );
}
