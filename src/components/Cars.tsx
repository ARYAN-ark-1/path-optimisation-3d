import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import { roads } from "../algorithms/worldModel";
import { useWorldStore } from "../store/useWorldStore";

function randomInt(n: number) {
  return Math.floor(Math.random() * n);
}

export default function Cars({ count = 12 }: { count?: number }) {
  const { dynamicObstacles, timeOfDay: _timeOfDay } = useWorldStore();

  const cars = useMemo(() => {
    const arr = [];
    if (roads.length > 0) {
      for (let i = 0; i < count; i++) {
        const road = roads[randomInt(roads.length)];
        
        let startX = road.x;
        let startZ = road.z;
        let dirX = 0;
        let dirZ = 0;

        if (road.width > road.depth) {
          // Horizontal road
          startX += (Math.random() - 0.5) * road.width;
          dirX = Math.random() > 0.5 ? 1 : -1;
        } else {
          // Vertical road
          startZ += (Math.random() - 0.5) * road.depth;
          dirZ = Math.random() > 0.5 ? 1 : -1;
        }

        const color = ["#e74c3c", "#3498db", "#2ecc71", "#f1c40f", "#ffffff", "#34495e"][
          randomInt(6)
        ];
        
        arr.push({
          pos: new Vector3(startX, 0.4, startZ),
          dir: new Vector3(dirX, 0, dirZ),
          speed: 10 + Math.random() * 8,
          color,
          road,
        });
      }
    }
    return arr;
  }, [count]);

  const refs = useRef<any[]>([]);

  useFrame((_, delta) => {
    if (!dynamicObstacles || cars.length === 0) {
      refs.current.forEach((r) => r && (r.position.y = -10));
      return;
    }
    cars.forEach((car, i) => {
      car.pos.addScaledVector(car.dir, car.speed * delta);

      // Loop around road segment
      if (car.road.width > car.road.depth) {
        if (Math.abs(car.pos.x - car.road.x) > car.road.width / 2) {
          car.pos.x = car.road.x - Math.sign(car.dir.x) * (car.road.width / 2);
        }
      } else {
        if (Math.abs(car.pos.z - car.road.z) > car.road.depth / 2) {
          car.pos.z = car.road.z - Math.sign(car.dir.z) * (car.road.depth / 2);
        }
      }

      if (refs.current[i]) {
        refs.current[i].position.copy(car.pos);
        refs.current[i].rotation.y = Math.atan2(car.dir.x, car.dir.z);
      }
    });
  });

  return (
    <group>
      {cars.map((car, i) => (
        <group key={`car-${i}`} ref={(el) => (refs.current[i] = el)} position={car.pos}>
          {/* Base */}
          <mesh castShadow receiveShadow position={[0, 0, 0]}>
            <boxGeometry args={[1.2, 0.6, 2.4]} />
            <meshStandardMaterial color={car.color} roughness={0.4} metalness={0.6} />
          </mesh>
          {/* Cabin */}
          <mesh castShadow receiveShadow position={[0, 0.5, -0.2]}>
            <boxGeometry args={[1.0, 0.5, 1.2]} />
            <meshStandardMaterial color="#222" roughness={0.1} metalness={0.9} />
          </mesh>
          {/* Headlights */}
          <mesh position={[0.4, 0, 1.21]}>
            <planeGeometry args={[0.3, 0.2]} />
            <meshBasicMaterial color="#fff" />
          </mesh>
          <mesh position={[-0.4, 0, 1.21]}>
            <planeGeometry args={[0.3, 0.2]} />
            <meshBasicMaterial color="#fff" />
          </mesh>
        </group>
      ))}
    </group>
  );
}
