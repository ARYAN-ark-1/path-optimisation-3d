import { create } from "zustand";

export interface AlgorithmMetricsDetail {
  algorithm: string;
  computationTime: number;
  distance: number;
  eta: number;
  energy: number;
  riskScore: number;
  safetyScore: number;
  turnCount: number;
  straightness: number;
  success: boolean;
}

interface DroneState {
  battery: number; // 0 to 100
  energyUsed: number;
  currentRiskScore: number;
  isEmergencyMode: boolean;
  
  pathStatus: string;
  nodesExplored: number;
  failReason: string;
  pathAlgorithm: string;
  
  collisionStatus: string;
  pathValidation: string;
  smoothingUsed: string;
  
  // Extended metrics
  turnCount: number;
  pathStraightness: number;
  eta: number;
  safetyScore: number;
  speedMode: string;
  algorithmMetrics: AlgorithmMetricsDetail | null;
  
  showDebugBoxes: boolean;
  showRawPath: boolean;
  showRejectedPath: boolean;
  
  setBattery: (val: number) => void;
  drainBattery: (amount: number) => void;
  setEnergyUsed: (val: number) => void;
  addEnergyUsed: (amount: number) => void;
  setCurrentRiskScore: (score: number) => void;
  setEmergencyMode: (active: boolean) => void;
  setPathMetrics: (status: string, nodes: number, algo: string, reason?: string) => void;
  setCollisionStatus: (status: string) => void;
  setValidationStatus: (validation: string, smoothing: string) => void;
  setDebugToggles: (debugBoxes: boolean, rawPath: boolean, rejectedPath: boolean) => void;
  setExtendedMetrics: (m: { turnCount: number; straightness: number; eta: number; safetyScore: number; speedMode: string }) => void;
  setAlgorithmMetrics: (m: AlgorithmMetricsDetail | null) => void;
  resetDroneState: () => void;
}

export const useDroneState = create<DroneState>((set) => ({
  battery: 100,
  energyUsed: 0,
  currentRiskScore: 0,
  isEmergencyMode: false,
  pathStatus: "Idle",
  nodesExplored: 0,
  failReason: "",
  pathAlgorithm: "-",
  collisionStatus: "Safe",
  pathValidation: "-",
  smoothingUsed: "-",
  
  // Extended metrics defaults
  turnCount: 0,
  pathStraightness: 0,
  eta: 0,
  safetyScore: 100,
  speedMode: "Normal",
  algorithmMetrics: null,
  
  showDebugBoxes: false,
  showRawPath: false,
  showRejectedPath: false,

  setBattery: (val) => set({ battery: Math.max(0, Math.min(100, val)) }),
  drainBattery: (amount) => set((state) => ({ battery: Math.max(0, state.battery - amount) })),
  setEnergyUsed: (val) => set({ energyUsed: val }),
  addEnergyUsed: (amount) => set((state) => ({ energyUsed: state.energyUsed + amount })),
  setCurrentRiskScore: (score) => set({ currentRiskScore: score }),
  setEmergencyMode: (active) => set({ isEmergencyMode: active }),
  setPathMetrics: (status, nodes, algo, reason = "") => set({ pathStatus: status, nodesExplored: nodes, pathAlgorithm: algo, failReason: reason }),
  setCollisionStatus: (status) => set({ collisionStatus: status }),
  setValidationStatus: (validation, smoothing) => set({ pathValidation: validation, smoothingUsed: smoothing }),
  setDebugToggles: (debugBoxes, rawPath, rejectedPath) => set({ showDebugBoxes: debugBoxes, showRawPath: rawPath, showRejectedPath: rejectedPath }),
  setExtendedMetrics: (m) => set({ turnCount: m.turnCount, pathStraightness: m.straightness, eta: m.eta, safetyScore: m.safetyScore, speedMode: m.speedMode }),
  setAlgorithmMetrics: (m) => set({ algorithmMetrics: m }),
  
  resetDroneState: () => set({
    battery: 100,
    energyUsed: 0,
    currentRiskScore: 0,
    isEmergencyMode: false,
    pathStatus: "Idle",
    nodesExplored: 0,
    failReason: "",
    pathAlgorithm: "-",
    collisionStatus: "Safe",
    pathValidation: "-",
    smoothingUsed: "-",
    turnCount: 0,
    pathStraightness: 0,
    eta: 0,
    safetyScore: 100,
    speedMode: "Normal",
    algorithmMetrics: null,
  })
}));
