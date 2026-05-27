import { Suspense } from "react";
import Navbar from "../components/Navbar";
// Import your existing ThreeScene component (it should already exist in src/components)
import ThreeScene from "../components/ThreeScene";

export default function Visualizer() {
  return (
    <div className="w-screen min-h-screen bg-black text-white">
      <Navbar />
      <div className="pt-16 w-full h-[calc(100vh-64px)]">
        <Suspense fallback={<div className="flex items-center justify-center h-full">Loading scene…</div>}>
          <ThreeScene />
        </Suspense>
      </div>
    </div>
  );
}
