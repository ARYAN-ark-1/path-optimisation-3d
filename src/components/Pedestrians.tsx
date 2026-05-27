import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import { useWorldStore } from "../store/useWorldStore";

/**
 * Low-poly walking people that randomly stroll near roads.
 * Very lightweight: boxes + spheres, random wandering, simple avoidance by jitter.
 */

export default function Pedestrians({ count = 20 }: { count?: number }) {
  const { dynamicObstacles, timeOfDay: _timeOfDay } = useWorldStore();
  const people = useMemo(() => {
    const arr = [];
    for (let i = 0; i < count; i++) {
      arr.push({
        pos: new Vector3((Math.random() - 0.5) * 80, 0, (Math.random() - 0.5) * 80),
        speed: 0.6 + Math.random() * 0.8,
        dir: (Math.random() - 0.5) * Math.PI * 2,
        color: ["#e67e22", "#ecf0f1", "#f6c85f"][Math.floor(Math.random() * 3)],
      });
    }
    return arr;
  }, [count]);

  const refs = useRef<any[]>([]);

  useFrame((_, delta) => {
    if (!dynamicObstacles || people.length === 0) {
      refs.current.forEach((r) => r && (r.position.y = -10));
      return;
    }
    refs.current.forEach((r, i) => {
      if (!r) return;
      const p = people[i];
      // random wander: small steering
      p.dir += (Math.random() - 0.5) * 0.6 * delta;
      p.pos.x += Math.cos(p.dir) * p.speed * delta;
      p.pos.z += Math.sin(p.dir) * p.speed * delta;
      // keep inside bounds +-120
      if (p.pos.x > 140) p.pos.x = -140;
      if (p.pos.x < -140) p.pos.x = 140;
      if (p.pos.z > 140) p.pos.z = -140;
      if (p.pos.z < -140) p.pos.z = 140;
      // write to mesh
      r.position.set(p.pos.x, 0.9, p.pos.z);
      r.rotation.y = -p.dir + Math.PI / 2;
    });
  });

  return (
    <group>
      {people.map((p, i) => (
        <group key={`person-${i}`} ref={(el) => (refs.current[i] = el)} position={[p.pos.x, 0.9, p.pos.z]}>
          {/* body box */}
          <mesh position={[0, -0.25, 0]}>
            <boxGeometry args={[0.6, 1.1, 0.35]} />
            <meshStandardMaterial color="#2d6a4f" />
          </mesh>
          {/* head */}
          <mesh position={[0, 0.6, 0]}>
            <sphereGeometry args={[0.18, 8, 8]} />
            <meshStandardMaterial color="#f1c27d" />
          </mesh>
        </group>
      ))}
    </group>
  );
}
