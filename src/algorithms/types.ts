export type Vec3 = { x: number; y: number; z: number };

export type AlgorithmName =
  | "astar3d"
  | "energyAstar"
  | "qLearning"
  | "genetic"
  | "hybrid"
  | "roadAirCorridor";

export type PathResult = {
  algorithm: AlgorithmName;
  success: boolean;
  path: Vec3[];
  rawPath?: Vec3[];
  distance: number;
  eta: number;
  energy: number;
  risk: number;
  safety: number;
  turns: number;
  straightness: number;
  computationTime: number;
  pathDifference?: number;
  fallbackUsed?: boolean;
  message?: string;
  debug?: any;
};

export type PlannerOptions = {
  mission: "Delivery" | "Medical";
  gridSize: number;
  maxAltitude: number;
  speed: number;
};
