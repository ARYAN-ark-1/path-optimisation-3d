// src/store/useDroneControls.ts
import { create } from "zustand";

export type Vec3Arr = [number, number, number];

interface DroneControlState {
  isPlaying: boolean;
  progress: number;
  cameraFollow: boolean;
  resetTrigger: number;
  
  plannerStatus: "idle" | "planning" | "ready" | "flying" | "completed" | "failed";
  missionRunId: number;
  activePathId: string | null;

  isPlanning: () => boolean;
  isFlying: () => boolean;

  manualSelectionEnabled: boolean;
  selectionMode: "start" | "end" | null;

  start?: Vec3Arr;
  end?: Vec3Arr;

  rawPath2D: Vec3Arr[];    // centers, y=0 (pink)
  rawPath3D: Vec3Arr[];    // elevated A* sample with altitude (preview pink)
  smoothPath3D: Vec3Arr[]; // smoothed Catmull-Rom flight curve (yellow)

  setStart: (v?: Vec3Arr) => void;
  setEnd: (v?: Vec3Arr) => void;
  setRawPath2D: (pts: Vec3Arr[]) => void;
  setRawPath3D: (pts: Vec3Arr[]) => void;
  setSmoothPath3D: (pts: Vec3Arr[]) => void;

  setPlaying: (v: boolean) => void;
  setProgress: (v: number) => void;
  setCameraFollow: (v: boolean) => void;
  
  setPlannerStatus: (status: "idle" | "planning" | "ready" | "flying" | "completed" | "failed") => void;
  setMissionRunId: (id: number) => void;
  setActivePathId: (id: string | null) => void;
  setManualSelectionEnabled: (v: boolean) => void;
  setSelectionMode: (v: "start" | "end" | null) => void;

  reset: () => void;
}

export const useDroneControls = create<DroneControlState>((set, get) => ({
  isPlaying: false,
  progress: 0,
  cameraFollow: true,
  resetTrigger: 0,
  
  plannerStatus: "idle",
  missionRunId: 0,
  activePathId: null,

  isPlanning: () => get().plannerStatus === "planning",
  isFlying: () => get().plannerStatus === "flying",

  manualSelectionEnabled: false,
  selectionMode: null,

  start: undefined,
  end: undefined,
  rawPath2D: [],
  rawPath3D: [],
  smoothPath3D: [],

  setStart: (v) => set({ start: v }),
  setEnd: (v) => set({ end: v }),
  setRawPath2D: (pts) => set({ rawPath2D: pts }),
  setRawPath3D: (pts) => set({ rawPath3D: pts }),
  setSmoothPath3D: (pts) => set({ smoothPath3D: pts }),

  setPlaying: (v) => {
    const s = get();
    // Only transition to flying if we are ready or already flying
    if (v) {
      if (s.plannerStatus === "ready" || s.plannerStatus === "flying") {
        set({ isPlaying: true, plannerStatus: "flying" });
      }
    } else {
      set({ isPlaying: false });
    }
  },
  setProgress: (v) => set({ progress: v }),
  setCameraFollow: (v) => set({ cameraFollow: v }),

  setPlannerStatus: (status) => set({ plannerStatus: status }),
  setMissionRunId: (id) => set({ missionRunId: id }),
  setActivePathId: (id) => set({ activePathId: id }),
  
  setManualSelectionEnabled: (v) => set({ manualSelectionEnabled: v, selectionMode: null }),
  setSelectionMode: (v) => set({ selectionMode: v }),

  reset: () =>
    set((s) => ({
      isPlaying: false,
      progress: 0,
      resetTrigger: s.resetTrigger + 1,
      plannerStatus: "idle",
      activePathId: null,
      selectionMode: null,
      start: undefined,
      end: undefined,
      rawPath2D: [],
      rawPath3D: [],
      smoothPath3D: [],
    })),
}));
