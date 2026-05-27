import { useWorldStore } from "../store/useWorldStore";
import { buildings, roads, safeZones, mapBounds } from "../algorithms/worldModel";

export default function ProceduralMap() {
  const { timeOfDay } = useWorldStore();
  const nightFactor = Math.max(0, 0.6 - (timeOfDay - 0.5) * 2);

  return (
    <group>
      {/* Base Ground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.01, 0]}>
        <planeGeometry args={[mapBounds.maxX - mapBounds.minX + 200, mapBounds.maxZ - mapBounds.minZ + 200]} />
        <meshStandardMaterial color="#c2c2c2" />
      </mesh>

      {/* Roads */}
      {roads.map((r, i) => (
        <mesh key={`road-${i}`} position={[r.x, 0.02, r.z]} receiveShadow>
          <boxGeometry args={[r.width, 0.2, r.depth]} />
          <meshStandardMaterial color="#2a2a2a" />
        </mesh>
      ))}

      {/* Safe Zones (Parks, Hospitals, Delivery) */}
      {safeZones.map((z, i) => {
        let color = "#3b82f6"; // default delivery (blue)
        if (z.type === "hospital") color = "#ef4444"; // red
        if (z.type === "park") color = "#22c55e"; // green

        return (
          <group key={`sz-${i}`} position={[z.x, 0.03, z.z]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <circleGeometry args={[z.radius, 32]} />
              <meshStandardMaterial color={color} roughness={0.8} />
            </mesh>
            {z.type === "hospital" && (
              <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[z.radius * 0.8, z.radius * 0.8]} />
                <meshBasicMaterial color="#ffffff" />
              </mesh>
            )}
          </group>
        );
      })}

      {/* Buildings with procedural windows */}
      {buildings.map((b) => {
        const windowRows = Math.max(3, Math.floor(b.height / 3));
        const windowCols = Math.max(2, Math.floor(b.size.x / 2.4));
        
        return (
          <group key={b.id} position={[b.center.x, b.center.y, b.center.z]}>
            {/* facade */}
            <mesh castShadow receiveShadow>
              <boxGeometry args={[b.size.x, b.size.y, b.size.z]} />
              <meshStandardMaterial color={b.color} roughness={0.7} metalness={0.1} />
            </mesh>

            {/* windows (front facing only for performance) */}
            <group position={[0, 0, b.size.z / 2 + 0.01]}>
              {Array.from({ length: windowRows }).map((_, r) =>
                Array.from({ length: windowCols }).map((_, c) => {
                  const wx = -b.size.x / 2 + (c + 0.5) * (b.size.x / windowCols);
                  const wy = -b.size.y / 2 + (r + 0.5) * (b.size.y / windowRows);
                  
                  // deterministic light
                  const lit = (r * 13 + c * 7) % 10 > 6;
                  const emiss = lit ? 0.6 * nightFactor : 0.1 * nightFactor;
                  
                  return (
                    <mesh key={`${r}-${c}`} position={[wx, wy, 0]}>
                      <planeGeometry args={[b.size.x / windowCols * 0.85, b.size.y / windowRows * 0.6]} />
                      <meshStandardMaterial
                        color={lit ? "#ffd36b" : "#222428"}
                        emissive={lit ? "#ffd36b" : "#000000"}
                        emissiveIntensity={emiss}
                        roughness={0.2}
                      />
                    </mesh>
                  );
                }),
              )}
            </group>
          </group>
        );
      })}
    </group>
  );
}
