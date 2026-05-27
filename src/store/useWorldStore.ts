// simple global store for world state (day/night toggles, enabling cars/people)
import { create } from "zustand";

interface WorldState {
  timeOfDay: number; // 0..1 (0 = midnight, 0.5 = noon)
  running: boolean;
  dynamicObstacles: boolean;
  setTime: (t: number) => void;
  setRunning: (v: boolean) => void;
  setDynamicObstacles: (v: boolean) => void;
}

export const useWorldStore = create<WorldState>((set) => ({
  timeOfDay: 0.6,
  running: true,
  dynamicObstacles: false,
  setTime: (t) => set({ timeOfDay: Math.max(0, Math.min(1, t)) }),
  setRunning: (v) => set({ running: v }),
  setDynamicObstacles: (v) => set({ dynamicObstacles: v }),
}));
