// src/components/PreviewScene.tsx
import { Suspense, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Html } from "@react-three/drei";
import ProceduralMap from "./ProceduralMap";
import Drone from "./Drone";
import * as THREE from "three";

/* Inner component — animations live here */
function PreviewAnimation() {
  const groupRef = useRef<THREE.Group>(null);
  const droneRef = useRef<THREE.Group>(null);

  useFrame(({ camera, clock }) => {
    const t = clock.getElapsedTime();

    // CAMERA AUTO-ORBIT
    const radius = 140;
    const angle = t * 0.2;
    camera.position.x = Math.cos(angle) * radius;
    camera.position.z = Math.sin(angle) * radius;
    camera.position.y = 90 + Math.sin(t * 0.4) * 4;
    camera.lookAt(0, 20, 0);

    // DRONE FLOATING
    if (droneRef.current) {
      droneRef.current.position.y = 12 + Math.sin(t * 1.5) * 1.2;
      droneRef.current.rotation.y = Math.sin(t * 0.5) * 0.3;
    }

    // SCENE SUBTLE ROTATION
    if (groupRef.current) {
      groupRef.current.rotation.y = Math.sin(t * 0.1) * 0.07;
    }
  });

  return (
    <group ref={groupRef}>
      <ProceduralMap />

      {/* Floating drone inside scaled group */}
      <group ref={droneRef} position={[0, 12, 0]} scale={1.3}>
        <Drone />
      </group>
    </group>
  );
}

export default function PreviewScene() {
  return (
    <Canvas
      shadows
      camera={{ position: [70, 90, 140], fov: 45 }}
      className="rounded-xl"
    >
      <ambientLight intensity={0.65} />

      <Suspense
        fallback={
          <Html center>
            <div className="text-white text-xs opacity-80">Loading...</div>
          </Html>
        }
      >
        <Environment preset="city" />

        {/* The animated preview scene */}
        <PreviewAnimation />
      </Suspense>
    </Canvas>
  );
}
