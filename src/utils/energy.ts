/**
 * Calculates battery drain based on real drone physics approximations.
 * 
 * @param speed Current forward speed (units per second)
 * @param altitudeChange Altitude difference since last frame
 * @param delta Time delta
 * @returns { batteryDrain: %, energyUsed: Joules }
 */
export function calculateBatteryDrain(speed: number, altitudeChange: number, delta: number): { batteryDrain: number, energyUsed: number } {
  // Base hover drain per second (in %)
  // Increased to make the simulation hit emergency mode naturally during longer paths
  const BASE_HOVER_DRAIN = 1.2; 
  
  // Speed cost
  const SPEED_FACTOR = 0.05;
  
  // Climb cost
  const CLIMB_FACTOR = 0.4; 
  const DESCEND_FACTOR = -0.1; // descending saves energy

  let drainRate = BASE_HOVER_DRAIN;
  
  drainRate += speed * SPEED_FACTOR;
  
  if (altitudeChange > 0) {
    // Climbing
    drainRate += (altitudeChange / Math.max(delta, 0.0001)) * CLIMB_FACTOR;
  } else if (altitudeChange < 0) {
    // Descending
    drainRate += (Math.abs(altitudeChange) / Math.max(delta, 0.0001)) * DESCEND_FACTOR;
  }
  
  // Prevent infinite or negative drain rate (regenerative braking is limited)
  drainRate = Math.max(0.1, drainRate);
  
  const batteryDrain = drainRate * delta;
  const energyUsed = batteryDrain * 1000; // 1% battery = 1000 Joules
  
  return { batteryDrain, energyUsed };
}
