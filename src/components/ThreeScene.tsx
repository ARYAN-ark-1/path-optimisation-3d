// src/components/ThreeScene.tsx
import { Suspense, useRef, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Environment, Html, Line } from "@react-three/drei";
import { Vector3 } from "three";

import Drone from "./Drone";
import ProceduralMap from "./ProceduralMap";
import SidebarPanel from "./SidebarPanel";
import DayNightCycle from "./DayNightCycle";
import Cars from "./Cars";
import Pedestrians from "./Pedestrians";

import { useDroneControls } from "../store/useDroneControls";
import { useWorldStore } from "../store/useWorldStore";
import { useDroneState } from "../store/useDroneState";
import { useMissionStore } from "../store/useMissionStore";
import { riskZones } from "../utils/riskZones";
import { buildings } from "../algorithms/worldModel";
import { getNearestValidGroundPoint } from "../utils/advancedPathPlanner";

function RiskZonesLayer({ isPreview }: { isPreview: boolean }) {
  if (isPreview) return null; // keep preview clean
  return (
    <group>
      {riskZones.map((z, i) => {
        const color = z.type === "red" ? "#ff0000" : z.type === "yellow" ? "#ffaa00" : "#00ff00";
        const height = z.type === "green" ? 0.5 : 80;
        const yPos = height / 2;
        const opacity = z.type === "green" ? 0.8 : 0.15;
        
        return (
          <mesh key={`zone-${i}`} position={[z.x, yPos, z.z]}>
            <cylinderGeometry args={[z.radius, z.radius, height, 32]} />
            <meshStandardMaterial 
              color={color} 
              transparent 
              opacity={opacity} 
              depthWrite={false} 
              emissive={color} 
              emissiveIntensity={0.5} 
            />
          </mesh>
        );
      })}
    </group>
  );
}

function DebugBoxesLayer({ isPreview }: { isPreview: boolean }) {
  const showDebugBoxes = useDroneState((s) => s.showDebugBoxes);
  if (isPreview || !showDebugBoxes) return null;
  
  return (
    <group>
      {buildings.map((b, i) => {
         const w = b.expandedBox.max.x - b.expandedBox.min.x;
         const h = b.expandedBox.max.y - b.expandedBox.min.y;
         const d = b.expandedBox.max.z - b.expandedBox.min.z;
         const cx = b.expandedBox.min.x + w / 2;
         const cy = b.expandedBox.min.y + h / 2;
         const cz = b.expandedBox.min.z + d / 2;
         return (
            <mesh key={`debug-${i}`} position={[cx, cy, cz]}>
               <boxGeometry args={[w, h, d]} />
               <meshBasicMaterial color="#ff00ff" wireframe transparent opacity={0.3} />
            </mesh>
         )
      })}
    </group>
  )
}


/* Loader */
function Loader() {
  return (
    <Html center>
      <div className="bg-black/70 text-white px-4 py-2 rounded">Loading...</div>
    </Html>
  );
}

/* Camera follow */
function ChaseCamera({ droneRef, controlsRef, disabled }: any) {
  if (disabled) return null;

  const { cameraFollow, resetTrigger } = useDroneControls();

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
  }, [resetTrigger]);

  useFrame((state, delta) => {
    if (!cameraFollow) return;
    if (!droneRef.current) return;

    const d = droneRef.current.position;
    const desired = d.clone().add(new Vector3(-20, 18, 26));

    state.camera.position.lerp(desired, 3 * delta);
    state.camera.lookAt(d);

    if (controlsRef.current) {
      controlsRef.current.target.lerp(d, 3 * delta);
      controlsRef.current.update();
    }
  });

  return null;
}

export default function ThreeScene({ isPreview = false }: { isPreview?: boolean }) {
  const droneRef = useRef<any>(null);
  const controlsRef = useRef<any>(null);

  const { start, end, setStart, setEnd, rawPath2D, rawPath3D, smoothPath3D, manualSelectionEnabled, selectionMode, setSelectionMode } =
    useDroneControls();
  const { timeOfDay, dynamicObstacles } = useWorldStore();
  const { weights } = useMissionStore();
  const showRawPath = useDroneState((s) => s.showRawPath);

  /* Click selection — disabled in preview */
  const handleGroundClick = (e: any) => {
    if (isPreview) return; // disable
    e.stopPropagation();

    if (!manualSelectionEnabled || !selectionMode) return;

    const p = e.point as Vector3;
    if (!p) return;

    const validPoint = getNearestValidGroundPoint(p, weights);

    if (selectionMode === "start") {
      setStart([validPoint.x, validPoint.y, validPoint.z]);
    } else if (selectionMode === "end") {
      setEnd([validPoint.x, validPoint.y, validPoint.z]);
    }
    
    setSelectionMode(null);
  };

  return (
    <div className="w-full h-full relative">

      {/* Sidebar removed only in preview */}
      {!isPreview && <SidebarPanel />}

      <Canvas
        shadows
        camera={
          isPreview
            ? { position: [70, 90, 140], fov: 45 } // 🔥 stable cinematic preview camera
            : { position: [120, 120, 120], fov: 50 }
        }
      >
        {/* ambient light */}
        <ambientLight
          intensity={
            Math.max(
              0.2,
              timeOfDay > 0.55 ? 0.6 * (timeOfDay - 0.55) + 0.3 : 0.25
            )
          }
        />

        <DayNightCycle />

        <Suspense fallback={<Loader />}>
          <Environment preset="city" />

          <ProceduralMap />
          <RiskZonesLayer isPreview={isPreview} />
          <DebugBoxesLayer isPreview={isPreview} />

          {/* Click plane disabled in preview */}
          <mesh
            onPointerDown={handleGroundClick}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 0.01, 0]}
          >
            <planeGeometry args={[2000, 2000]} />
            <meshStandardMaterial transparent opacity={0} />
          </mesh>

          {/* actors */}
          {!isPreview && dynamicObstacles && <Cars count={14} />}
          {!isPreview && dynamicObstacles && <Pedestrians count={36} />}

          {/* drone */}
          <Drone ref={droneRef} />

          {/* paths disabled in preview */}
          {!isPreview && showRawPath && rawPath2D.length > 0 && (
            <Line points={rawPath2D} color="hotpink" lineWidth={2} />
          )}
          {!isPreview && showRawPath && rawPath3D.length > 0 && (
            <Line points={rawPath3D} color="deeppink" lineWidth={2} />
          )}
          {!isPreview && smoothPath3D.length > 0 && (
            <Line points={smoothPath3D} color="yellow" lineWidth={4} />
          )}

          {/* markers disabled in preview */}
          {!isPreview && start && (
            <mesh position={[start[0], start[1], start[2]]} castShadow>
              <sphereGeometry args={[1.2, 18, 12]} />
              <meshStandardMaterial
                color="#2ecc71"
                metalness={0.2}
                roughness={0.6}
              />
            </mesh>
          )}

          {!isPreview && end && (
            <mesh position={[end[0], end[1], end[2]]} castShadow>
              <sphereGeometry args={[1.2, 18, 12]} />
              <meshStandardMaterial
                color="#e74c3c"
                metalness={0.2}
                roughness={0.6}
              />
            </mesh>
          )}
        </Suspense>

        {/* ORBIT CONTROLS — disabled in preview */}
        {!isPreview && (
          <OrbitControls ref={controlsRef} enableDamping dampingFactor={0.05} />
        )}

        {/* FOLLOW CAMERA — disabled in preview */}
        <ChaseCamera
          droneRef={droneRef}
          controlsRef={controlsRef}
          disabled={isPreview}
        />
      </Canvas>
    </div>
  );
}
