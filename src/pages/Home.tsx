// import React from "react";
import { Link } from "react-router-dom";
import Navbar from "../components/Navbar";
import FeatureCard from "../components/FeatureCard";
import PreviewScene from "../components/PreviewScene";

export default function Home() {
  return (
    <div className="w-screen min-h-screen bg-gradient-to-br from-[#071020] via-[#0b1830] to-[#071020] text-white overflow-x-hidden relative">

      <Navbar />

      {/* Background accents */}
      <div className="pointer-events-none absolute -left-36 top-24 w-[560px] h-[560px] rounded-full bg-blue-600/20 blur-3xl" />
      <div className="pointer-events-none absolute -right-40 bottom-24 w-[520px] h-[520px] rounded-full bg-purple-600/20 blur-3xl" />

      <main className="max-w-[1400px] mx-auto px-6 md:px-10 pt-28 pb-20 flex flex-col gap-12">

        {/* HERO SECTION */}
        <section className="w-full grid grid-cols-1 md:grid-cols-12 gap-10 items-center">

          {/* LEFT CONTENT */}
          <div className="md:col-span-7 flex flex-col gap-6">
            <div className="inline-flex items-center gap-3 px-3 py-1 rounded-full bg-white/5 text-sm w-max">
              <span className="bg-white/10 px-2 py-0.5 rounded text-xs">New</span>
              <span className="text-gray-300">Energy-Aware Pathfinding & Risk Zones</span>
            </div>

            <h1 className="text-4xl md:text-6xl font-extrabold leading-tight">
              Energy-Efficient &{" "}
              <span className="bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-indigo-300">
                Risk-Aware UAV
              </span>{" "}
              Path Planning
            </h1>

            <p className="text-lg text-gray-300 max-w-2xl">
              SkyRoute AI is an advanced 3D simulator for smart cities. It calculates optimal drone flight paths while minimizing energy consumption, avoiding no-fly zones, and managing emergency landings mid-flight.
            </p>

            {/* Buttons */}
            <div className="flex flex-wrap gap-4 mt-6">
              <Link
                to="/visualizer"
                className="px-6 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 shadow-lg transition"
              >
                🚀 Launch Visualizer
              </Link>

              <a
                href="#features"
                className="px-4 py-3 rounded-lg border border-white/10 text-sm hover:bg-white/10 transition"
              >
                Learn More
              </a>
            </div>

            {/* Stats */}
            <div className="flex flex-wrap gap-6 mt-8">
              <div className="text-sm text-gray-300">
                <div className="font-semibold text-white">100k+</div>
                monthly renders
              </div>
              <div className="text-sm text-gray-300">
                <div className="font-semibold text-white">30+</div>
                scenarios
              </div>
              <div className="text-sm text-gray-300">
                <div className="font-semibold text-white">Powered by</div>
                React + Three.js
              </div>
            </div>
          </div>

          {/* RIGHT SIDE PREVIEW */}
          <div className="md:col-span-5 flex items-center justify-center">
            <div className="w-full max-w-[520px] bg-white/5 border border-white/10 rounded-2xl p-4 shadow-xl backdrop-blur-md">
              <div className="w-full h-64 md:h-80 rounded-xl overflow-hidden border border-white/10">
                <PreviewScene />
              </div>

              <div className="mt-4 flex items-center justify-between text-sm text-gray-300">
                <div>Procedural city • A* • Path smoothing</div>
                <div className="text-xs text-white/70">Live Preview</div>
              </div>
            </div>
          </div>
        </section>

        {/* FEATURES */}
        <section id="features">
          <h3 className="text-2xl font-semibold mb-6">Features</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <FeatureCard title="Energy-Aware AI" desc="Advanced A* algorithm balancing distance, altitude changes, and turning costs to minimize battery drain." />
            <FeatureCard title="Risk & No-Fly Zones" desc="Avoid restricted red zones and heavily penalize dangerous yellow zones based on selected mission profiles." />
            <FeatureCard title="Emergency Protocols" desc="Dynamic battery simulation that triggers mid-flight reroutes to safe landing zones when energy is critical." />
          </div>
        </section>

        {/* CALL TO ACTION */}
        <section className="mt-4 flex items-center justify-center">
          <div className="w-full max-w-3xl rounded-2xl bg-white/5 border border-white/10 p-6 flex flex-col md:flex-row items-center gap-6 backdrop-blur-sm">
            <div className="flex-1">
              <h4 className="text-lg font-semibold">Ready to explore?</h4>
              <p className="text-sm text-gray-300">Jump into the simulator now.</p>
            </div>
            <Link
              to="/visualizer"
              className="px-6 py-3 bg-blue-600 rounded-lg font-medium shadow hover:bg-blue-700 transition"
            >
              Open Visualizer
            </Link>
          </div>
        </section>

        {/* FOOTER */}
        <footer className="mt-8 border-t border-white/10 pt-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="text-sm text-gray-400">
              © {new Date().getFullYear()} SkyRoute AI • Built by Aryan
            </div>
            <div className="flex gap-6 text-sm">
              <a className="hover:text-white" href="#">Docs</a>
              <a className="hover:text-white" href="#">GitHub</a>
              <a className="hover:text-white" href="#">Contact</a>
            </div>
          </div>
        </footer>

      </main>
    </div>
  );
}
