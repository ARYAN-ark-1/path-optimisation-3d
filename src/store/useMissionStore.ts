import { create } from "zustand";


export type MissionType = "Delivery" | "Medical";
export type AlgorithmType = "astar3d" | "energyAstar" | "qLearning" | "genetic" | "hybrid";

export type MedicalStrategy = "Fastest" | "Safest" | "Balanced";

export interface CostWeights {
  distanceCost: number;
  altitudeCost: number;
  turnCost: number;
  riskPenalty: number;
  narrowGapPenalty?: number;
  energyCost?: number;
}

// --- Mission-specific constants ---
export const DELIVERY_ALTITUDE_FT = 15;
export const DELIVERY_ALTITUDE_UNITS = 5; // ~15 ft in project units
export const MEDICAL_MAX_SPEED = 2.5; // multiplier vs normal
export const MEDICAL_TURN_PENALTY = 8;
export const MEDICAL_DISTANCE_WEIGHT = 3.0;
export const MEDICAL_RISK_WEIGHT = 12.0;
export const MEDICAL_ALTITUDE_LIMIT = 90;

// Default algorithm per mission type
export const missionDefaultAlgorithm: Record<MissionType, AlgorithmType> = {
  Delivery: "energyAstar",
  Medical: "hybrid",
};

export const missionWeights: Record<MissionType, CostWeights> = {
  Delivery: {
    distanceCost: 1.2,
    energyCost: 2.0,
    riskPenalty: 3.0,
    altitudeCost: 1.5,
    turnCost: 0.5,
    narrowGapPenalty: 2.5,
  },
  Medical: {
    distanceCost: MEDICAL_DISTANCE_WEIGHT,
    altitudeCost: 0.3,
    turnCost: MEDICAL_TURN_PENALTY,
    riskPenalty: MEDICAL_RISK_WEIGHT,
  },
};

export interface ComparisonResult {
  algorithm: string;
  success: boolean;
  distance: number;
  eta: number;
  energy: number;
  riskScore: number;
  safetyScore: number;
  turnCount: number;
  straightness: number;
  pathDifferenceScore: number;
  computationTime: number;
  fallbackUsed: boolean;
  message?: string;
  isFastest?: boolean;
  isSafest?: boolean;
  isMostEfficient?: boolean;
  isBestOverall?: boolean;
}

interface MissionStore {
  mission: MissionType;
  algorithm: AlgorithmType;
  weights: CostWeights;
  
  medicalStrategy: MedicalStrategy;

  altitudeWarning: string | null;
  isComparing: boolean;
  isComputingAsync: boolean;
  asyncProgressMsg: string;
  comparisonResults: ComparisonResult[];

  setMission: (m: MissionType) => void;
  setAlgorithm: (a: AlgorithmType) => void;
  setMedicalStrategy: (s: MedicalStrategy) => void;
  setAltitudeWarning: (msg: string | null) => void;
  setIsComparing: (v: boolean) => void;
  setIsComputingAsync: (v: boolean) => void;
  setAsyncProgressMsg: (msg: string) => void;
  setComparisonResults: (results: ComparisonResult[]) => void;
}

export const useMissionStore = create<MissionStore>((set) => ({
  mission: "Delivery",
  algorithm: "energyAstar",
  weights: missionWeights["Delivery"],
  
  medicalStrategy: "Balanced",

  altitudeWarning: null,
  isComparing: false,
  isComputingAsync: false,
  asyncProgressMsg: "",
  comparisonResults: [],

  setMission: (m) => set({ 
    mission: m, 
    weights: missionWeights[m], 
    algorithm: missionDefaultAlgorithm[m],
    altitudeWarning: null,
    comparisonResults: [],
  }),
  setAlgorithm: (a) => set({ algorithm: a }),
  setMedicalStrategy: (s) => {
    set(() => {
      let newWeights = { ...missionWeights["Medical"] };
      if (s === "Fastest") {
        newWeights.distanceCost = MEDICAL_DISTANCE_WEIGHT * 1.5;
        newWeights.riskPenalty = 5.0;
        newWeights.turnCost = MEDICAL_TURN_PENALTY * 1.2;
      } else if (s === "Safest") {
        newWeights.distanceCost = 0.5;
        newWeights.riskPenalty = 30.0;
        newWeights.narrowGapPenalty = 10.0;
        newWeights.turnCost = 2.0;
      } else {
        // Balanced
        newWeights.distanceCost = MEDICAL_DISTANCE_WEIGHT;
        newWeights.riskPenalty = MEDICAL_RISK_WEIGHT;
        newWeights.turnCost = MEDICAL_TURN_PENALTY;
      }
      return { medicalStrategy: s, weights: newWeights };
    });
  },
  setAltitudeWarning: (msg) => set({ altitudeWarning: msg }),
  setIsComparing: (v) => set({ isComparing: v }),
  setIsComputingAsync: (v) => set({ isComputingAsync: v }),
  setAsyncProgressMsg: (msg) => set({ asyncProgressMsg: msg }),
  setComparisonResults: (results) => set({ comparisonResults: results }),
}));
