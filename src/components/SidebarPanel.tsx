// src/components/SidebarPanel.tsx

import { useRef } from "react";
import { useDroneControls } from "../store/useDroneControls";
import { useWorldStore } from "../store/useWorldStore";
import { useMissionStore, type MissionType, type AlgorithmType, type ComparisonResult, MEDICAL_MAX_SPEED, MEDICAL_ALTITUDE_LIMIT } from "../store/useMissionStore";
import { useDroneState } from "../store/useDroneState";


import { generateRandomValidMission } from "../utils/advancedPathPlanner";

// NEW ALGORITHM ENGINE IMPORTS
import { WorldModel } from "../algorithms/worldModel";
import { runAlgorithmForFlight, compareAlgorithms, clearPathCache } from "../algorithms/algorithmRunner";
import { type AlgorithmName, type PlannerOptions } from "../algorithms/types";

export default function SidebarPanel() {
  const { 
    start, end, setStart, setEnd, setRawPath2D, setRawPath3D, setSmoothPath3D, 
    setPlaying, cameraFollow, setCameraFollow,
    manualSelectionEnabled, setManualSelectionEnabled,
    selectionMode, setSelectionMode,
    plannerStatus, setPlannerStatus, isPlanning, isFlying,
    missionRunId, setMissionRunId
  } = useDroneControls();
  const { dynamicObstacles, setDynamicObstacles } = useWorldStore();
  
  const { 
    mission, setMission, algorithm, setAlgorithm, weights, 
    medicalStrategy, setMedicalStrategy, 
    altitudeWarning, setAltitudeWarning,
    isComparing, setIsComparing,
    isComputingAsync, setIsComputingAsync,
    asyncProgressMsg, setAsyncProgressMsg,
    comparisonResults, setComparisonResults,
  } = useMissionStore();
  
  const { 
    battery, energyUsed, currentRiskScore,
    pathStatus, failReason, pathAlgorithm, 
    eta, safetyScore,
    showDebugBoxes, showRawPath, showRejectedPath, setDebugToggles,
    resetDroneState, setExtendedMetrics, setAlgorithmMetrics, setValidationStatus
  } = useDroneState();

  const planningTokenRef = useRef(0);

  const handleRandomValidMission = () => {
    if (isPlanning() || isFlying()) return;
    const res = generateRandomValidMission(weights);
    if (res) {
      setStart([res.start.x, res.start.y, res.start.z]);
      setEnd([res.end.x, res.end.y, res.end.z]);
      setSelectionMode(null);
      clearPathCache(); // Clear cache since locations drastically changed
      setPlannerStatus("idle");
    } else {
      alert("Failed to find valid random points after 100 tries.");
    }
  };

  const getOptions = (): PlannerOptions => ({
    mission,
    speed: mission === "Medical" ? MEDICAL_MAX_SPEED : 1.0,
    maxAltitude: MEDICAL_ALTITUDE_LIMIT,
    gridSize: 4
  });

  const world = new WorldModel(weights);

  const computePath = async (autoStart = false) => {
    if (!start || !end) return alert("Set start and end first.");
    if (isPlanning() || isFlying()) return;
    
    resetDroneState();
    setAltitudeWarning(null);
    setPlannerStatus("planning");
    
    const token = ++planningTokenRef.current;
    
    const s = { x: start[0], y: start[1], z: start[2] };
    const e = { x: end[0], y: end[1], z: end[2] };
    
    if (world.isNoFly(s)) {
      setPlannerStatus("failed");
      return alert("Start point is inside a No-Fly (Red) zone!");
    }
    if (world.isNoFly(e)) {
      setPlannerStatus("failed");
      return alert("End point is inside a No-Fly (Red) zone!");
    }
    
    setIsComputingAsync(true);
    setAsyncProgressMsg(`Computing ${algorithm}...`);

    try {
      // Small timeout to allow UI to render the async loading state
      await new Promise(resolve => setTimeout(resolve, 50)); 
      
      const meta = await runAlgorithmForFlight(algorithm as AlgorithmName, s, e, world, getOptions());
      
      // If token changed, another request was fired, discard this result
      if (token !== planningTokenRef.current) return;
      
      if (!meta.success || meta.path.length === 0) {
        setPlannerStatus("failed");
        return alert(meta.message || "Failed to find path. No fallback available.");
      }
      
      const raw3D = meta.path.map(p => [p.x, p.y, p.z] as [number, number, number]);
      const raw2D = meta.path.map(p => [p.x, 0, p.z] as [number, number, number]);

      setRawPath2D(raw2D);
      setRawPath3D(raw3D);
      setSmoothPath3D(raw3D); // Assume new path is smooth enough natively for now
      
      const { setCollisionStatus } = useDroneState.getState();
      setCollisionStatus("Safe");
      setValidationStatus("Passed", "Native Path");

      const { setPathMetrics } = useDroneState.getState();
      setPathMetrics(meta.fallbackUsed ? "Fallback Used" : "Native", meta.debug?.explored ?? 0, meta.algorithm, meta.message || "");

      const currentSpeedMode = mission === "Medical" ? "Maximum" : "Medium";
      
      setExtendedMetrics({
        turnCount: meta.turns,
        straightness: meta.straightness,
        eta: meta.eta,
        safetyScore: meta.safety,
        speedMode: currentSpeedMode,
      });

      setAlgorithmMetrics({
        algorithm: meta.algorithm,
        computationTime: meta.computationTime,
        distance: meta.distance,
        eta: meta.eta,
        energy: meta.energy,
        riskScore: meta.risk,
        safetyScore: meta.safety,
        turnCount: meta.turns,
        straightness: meta.straightness,
        success: true,
      });
      
      setPlannerStatus("ready");
      setMissionRunId(missionRunId + 1);

      if (autoStart) {
        setPlaying(true);
      }
    } catch (err) {
      if (token === planningTokenRef.current) setPlannerStatus("failed");
      console.error(err);
    } finally {
      if (token === planningTokenRef.current) {
        setIsComputingAsync(false);
        setAsyncProgressMsg("");
      }
    }
  };

  const handleStartFlight = () => {
    if (plannerStatus === "ready") {
      setPlaying(true);
    }
  };

  const handleCompareAlgorithms = async () => {
    if (!start || !end) return alert("Set start and end first.");
    if (isPlanning() || isFlying()) return;
    
    const s = { x: start[0], y: start[1], z: start[2] };
    const e = { x: end[0], y: end[1], z: end[2] };
    
    if (world.isNoFly(s)) return alert("Start point is inside a No-Fly (Red) zone!");
    if (world.isNoFly(e)) return alert("End point is inside a No-Fly (Red) zone!");
    
    setIsComparing(true);
    setAsyncProgressMsg("Comparing Algorithms Independently...");
    setComparisonResults([]);

    try {
      await new Promise(resolve => setTimeout(resolve, 50)); 
      const rawResults = await compareAlgorithms(s, e, world, getOptions());
      
      const results: ComparisonResult[] = rawResults.map(r => ({
        algorithm: r.algorithm,
        success: r.success,
        distance: r.distance,
        eta: r.eta,
        energy: r.energy,
        riskScore: r.risk,
        safetyScore: r.safety,
        turnCount: r.turns,
        straightness: r.straightness,
        pathDifferenceScore: r.pathDifference || 0,
        computationTime: Math.round(r.computationTime),
        fallbackUsed: !!r.fallbackUsed,
        message: r.message
      }));

      const successful = results.filter(r => r.success);
      if (successful.length > 0) {
        const fastestEta = Math.min(...successful.map(r => r.eta));
        results.find(r => r.success && r.eta === fastestEta)!.isFastest = true;

        const highestSafety = Math.max(...successful.map(r => r.safetyScore));
        results.find(r => r.success && r.safetyScore === highestSafety)!.isSafest = true;

        const lowestEnergy = Math.min(...successful.map(r => r.energy));
        results.find(r => r.success && r.energy === lowestEnergy)!.isMostEfficient = true;

        let bestScore = Infinity;
        let bestIdx = -1;
        const maxDist = Math.max(...successful.map(r => r.distance), 1);
        const maxEta = Math.max(...successful.map(r => r.eta), 1);
        for (let i = 0; i < results.length; i++) {
          if (!results[i].success) continue;
          const score = (results[i].distance / maxDist) * 0.4 + (results[i].eta / maxEta) * 0.4 + ((100 - results[i].safetyScore)/100) * 0.2;
          if (score < bestScore) { bestScore = score; bestIdx = i; }
        }
        if (bestIdx >= 0) results[bestIdx].isBestOverall = true;
      }

      setComparisonResults(results);
    } finally {
      setIsComparing(false);
      setAsyncProgressMsg("");
    }
  };

  const missions: MissionType[] = ["Delivery", "Medical"];
  const algorithms: AlgorithmType[] = ["astar3d", "energyAstar", "qLearning", "genetic", "hybrid"];

  const getBadge = (r: ComparisonResult) => {
    const badges: string[] = [];
    if (r.isBestOverall) badges.push("🏆");
    if (r.isFastest) badges.push("⚡");
    if (r.isSafest) badges.push("🛡️");
    if (r.isMostEfficient) badges.push("🔋");
    return badges.join(" ");
  };

  const getStatusMessage = () => {
    if (isPlanning()) return "⏳ Planning route... please wait";
    if (plannerStatus === "ready") return "✅ Path ready. Click Start.";
    if (isFlying()) return "🚀 Drone flying. Recompute disabled.";
    if (plannerStatus === "completed") return "🏁 Mission Completed.";
    if (plannerStatus === "failed") return "❌ Path planning failed.";
    return "Select start and end points.";
  };

  return (
    <div className="w-80 h-full bg-[#0a0f18]/90 backdrop-blur-xl border-r border-white/10 text-white p-5 flex flex-col gap-4 absolute left-0 top-0 z-50 overflow-y-auto custom-scrollbar shadow-2xl">
      <div className="flex items-center gap-3 mb-2">
        <div className="w-8 h-8 rounded bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center font-bold">SR</div>
        <h2 className="text-xl font-bold tracking-tight">SkyRoute AI</h2>
      </div>

      {(isComputingAsync || isComparing) && (
        <div className="bg-indigo-600/30 border border-indigo-400/40 rounded-xl p-3 flex items-center gap-3 animate-pulse">
          <div className="w-5 h-5 border-2 border-indigo-300 border-t-transparent rounded-full animate-spin" />
          <span className="text-sm text-indigo-200">{asyncProgressMsg || "Computing..."}</span>
        </div>
      )}

      {altitudeWarning && (
        <div className="bg-amber-600/30 border border-amber-400/40 rounded-xl p-3 text-xs text-amber-200 font-semibold">
          ⚠️ {altitudeWarning}
        </div>
      )}

      <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-blue-300 uppercase tracking-wider">Mission Profile</h3>
        <select 
          className="w-full bg-black/40 border border-white/10 rounded-lg p-2 text-sm outline-none focus:border-blue-500 transition disabled:opacity-50"
          value={mission}
          disabled={isPlanning() || isFlying()}
          onChange={(e) => {
            setMission(e.target.value as MissionType);
            setPlannerStatus("idle");
            clearPathCache();
          }}
        >
          {missions.map(m => <option key={m} value={m}>{m} Mission</option>)}
        </select>
        
        {mission === "Medical" && (
          <select 
            className="w-full bg-black/40 border border-yellow-500/30 rounded-lg p-2 text-sm outline-none focus:border-yellow-500 transition disabled:opacity-50"
            value={medicalStrategy}
            disabled={isPlanning() || isFlying()}
            onChange={(e) => {
              setMedicalStrategy(e.target.value as any);
              setPlannerStatus("idle");
              clearPathCache();
            }}
          >
            <option value="Fastest">Strategy: Fastest</option>
            <option value="Safest">Strategy: Safest</option>
            <option value="Balanced">Strategy: Balanced</option>
          </select>
        )}
        
        <select 
          className="w-full bg-black/40 border border-white/10 rounded-lg p-2 text-sm outline-none focus:border-blue-500 transition disabled:opacity-50"
          value={algorithm}
          disabled={isPlanning() || isFlying()}
          onChange={(e) => {
            setAlgorithm(e.target.value as AlgorithmType);
            setPlannerStatus("idle");
          }}
        >
          {algorithms.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>

      <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-green-300 uppercase tracking-wider">Drone Status</h3>
        
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-xs text-gray-300">
            <span>System Status</span>
            <span className="text-gray-200 font-semibold">{getStatusMessage()}</span>
          </div>
        </div>
        
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-xs text-gray-300">
            <span>Battery</span>
            <span className={battery < 25 ? "text-red-400 font-bold" : ""}>{battery.toFixed(1)}%</span>
          </div>
          <div className="w-full h-2 bg-black/50 rounded-full overflow-hidden">
            <div 
              className={`h-full transition-all duration-300 ${battery < 25 ? 'bg-red-500' : battery < 50 ? 'bg-yellow-500' : 'bg-green-500'}`} 
              style={{ width: `${battery}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 mt-1">
          <div className="bg-black/40 rounded-lg p-2 text-center border border-white/5">
            <div className="text-[10px] text-gray-400 uppercase">Energy Used</div>
            <div className="text-sm font-mono">{Math.round(energyUsed)} J</div>
          </div>
          <div className="bg-black/40 rounded-lg p-2 text-center border border-white/5">
            <div className="text-[10px] text-gray-400 uppercase">Risk Score</div>
            <div className="text-sm font-mono">{currentRiskScore.toFixed(0)}</div>
          </div>
        </div>
      </div>

      <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-teal-300 uppercase tracking-wider mb-1">Path Stats</h3>
        <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
          <div className="text-gray-400">Status</div>
          <div className={`text-right font-semibold ${pathStatus === 'Failed' ? 'text-red-400' : pathStatus === 'Adjusted' || pathStatus.includes('Fallback') ? 'text-yellow-400' : 'text-green-400'}`}>{pathStatus}</div>
          
          <div className="text-gray-400">Algorithm</div>
          <div className="text-right text-gray-200 truncate" title={pathAlgorithm}>{pathAlgorithm}</div>
          
          <div className="text-gray-400">ETA</div>
          <div className="text-right font-mono text-cyan-300">{eta > 0 ? `${eta.toFixed(1)}s` : "-"}</div>

          <div className="text-gray-400">Safety Score</div>
          <div className={`text-right font-semibold ${safetyScore >= 80 ? 'text-green-400' : safetyScore >= 50 ? 'text-yellow-400' : 'text-red-400'}`}>{safetyScore}%</div>
        </div>
        {failReason && <div className="text-[10px] text-red-300 bg-red-900/30 p-1.5 rounded mt-1 border border-red-500/20">{failReason}</div>}
      </div>

      <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col gap-2">
        <div className="flex items-center justify-between mb-1">
           <h3 className="text-sm font-semibold text-purple-300 uppercase tracking-wider">Navigation</h3>
           <label className="flex items-center gap-1 text-[10px] cursor-pointer hover:text-white transition">
             <input type="checkbox" disabled={isPlanning() || isFlying()} checked={manualSelectionEnabled} onChange={(e) => setManualSelectionEnabled(e.target.checked)} className="accent-purple-500 disabled:opacity-50" /> Manual Select
           </label>
        </div>
        
        {manualSelectionEnabled && (
           <div className="grid grid-cols-2 gap-2 mb-2">
              <button disabled={isPlanning() || isFlying()} onClick={() => setSelectionMode("start")} className={`py-1.5 rounded-lg text-xs font-semibold transition disabled:opacity-50 ${selectionMode === 'start' ? 'bg-green-600 text-white' : 'bg-green-900/30 text-green-300 border border-green-500/30'}`}>Set Start</button>
              <button disabled={isPlanning() || isFlying()} onClick={() => setSelectionMode("end")} className={`py-1.5 rounded-lg text-xs font-semibold transition disabled:opacity-50 ${selectionMode === 'end' ? 'bg-red-600 text-white' : 'bg-red-900/30 text-red-300 border border-red-500/30'}`}>Set End</button>
           </div>
        )}
        
        <button onClick={handleRandomValidMission} disabled={isPlanning() || isFlying()} className="w-full bg-white/10 hover:bg-white/20 text-sm py-2 rounded-lg transition border border-white/5 disabled:opacity-50">🎯 Random Valid Mission</button>
        <button onClick={() => computePath(false)} disabled={isPlanning() || isFlying()} className="w-full bg-blue-600/80 hover:bg-blue-600 disabled:opacity-50 text-sm py-2 rounded-lg transition mt-1">🔍 Compute Path</button>
        {plannerStatus === "ready" ? (
          <button onClick={handleStartFlight} className="w-full bg-green-600/80 hover:bg-green-600 text-sm py-2 rounded-lg transition mt-1 font-bold animate-pulse">▶ Start Flight</button>
        ) : (
          <button onClick={() => computePath(true)} disabled={isPlanning() || isFlying()} className="w-full bg-indigo-600/80 hover:bg-indigo-600 disabled:opacity-50 text-sm py-2 rounded-lg transition mt-1">🚀 Compute & Start</button>
        )}
        
        <button onClick={handleCompareAlgorithms} disabled={isPlanning() || isFlying()} className="w-full bg-gradient-to-r from-amber-600/80 to-orange-600/80 hover:from-amber-600 hover:to-orange-600 disabled:opacity-50 text-sm py-2 rounded-lg transition mt-1 font-semibold">{isComparing ? "⏳ Comparing..." : "📊 Compare Algorithms"}</button>
      </div>

      {comparisonResults.length > 0 && (
        <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-yellow-300 uppercase tracking-wider">Algorithm Comparison</h3>
          
          <div className="flex flex-col gap-2 mt-1">
            {comparisonResults.map((r, i) => {
              const bgClass = r.isBestOverall ? 'bg-yellow-500/10 border-yellow-500/50' : r.success ? 'bg-black/30 border-white/5' : 'bg-red-900/20 border-red-500/30';
              return (
                <div key={i} className={`text-xs p-2.5 rounded-lg border ${bgClass}`}>
                  <div className="flex justify-between font-bold mb-1.5">
                    <span className={r.isBestOverall ? "text-yellow-400" : r.success ? "text-gray-200" : "text-red-400"}>
                      {r.algorithm} {getBadge(r)}
                    </span>
                    <span className="text-gray-400 font-mono">{r.computationTime}ms</span>
                  </div>
                  {r.success ? (
                    <div className="flex flex-col gap-1">
                      <div className="grid grid-cols-4 gap-1 text-[10px] text-gray-400">
                        <div>Dist: <span className="text-gray-200">{Math.round(r.distance)}</span></div>
                        <div>ETA: <span className="text-cyan-300">{r.eta.toFixed(1)}s</span></div>
                        <div>E: <span className="text-gray-200">{Math.round(r.energy)}J</span></div>
                        <div>Risk: <span className={r.riskScore > 20 ? "text-red-300" : "text-gray-200"}>{r.riskScore}</span></div>
                        <div>Safe: <span className={r.safetyScore >= 80 ? "text-green-400" : r.safetyScore >= 50 ? "text-yellow-300" : "text-red-300"}>{r.safetyScore}%</span></div>
                        <div>Turns: <span className="text-gray-200">{r.turnCount}</span></div>
                        <div>Diff: <span className="text-purple-300">{r.message === 'baseline' ? 'baseline' : `${r.pathDifferenceScore}%`}</span></div>
                      </div>
                      {r.fallbackUsed && (
                        <div className="text-[9px] text-orange-300 bg-orange-900/30 px-1.5 py-0.5 rounded mt-0.5 border border-orange-500/20">⚠ Fallback Used (Flight Mode Only)</div>
                      )}
                    </div>
                  ) : (
                    <div className="text-[10px] text-red-300 font-semibold mt-1">❌ Failed: {r.message}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col gap-2 text-sm text-gray-300">
        <label className="flex items-center gap-2 cursor-pointer hover:text-white transition"><input type="checkbox" checked={cameraFollow} onChange={() => setCameraFollow(!cameraFollow)} className="accent-blue-500" /> Camera Focus</label>
        <label className="flex items-center gap-2 cursor-pointer hover:text-white transition"><input type="checkbox" checked={dynamicObstacles} onChange={(e) => setDynamicObstacles(e.target.checked)} className="accent-blue-500" /> Dynamic Obstacles</label>
        <label className="flex items-center gap-2 cursor-pointer hover:text-white transition"><input type="checkbox" checked={showDebugBoxes} onChange={(e) => setDebugToggles(e.target.checked, showRawPath, showRejectedPath)} className="accent-purple-500" /> Show Hitboxes</label>
        <label className="flex items-center gap-2 cursor-pointer hover:text-white transition"><input type="checkbox" checked={showRawPath} onChange={(e) => setDebugToggles(showDebugBoxes, e.target.checked, showRejectedPath)} className="accent-purple-500" /> Show Raw Path</label>
      </div>
    </div>
  );
}
