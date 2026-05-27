import React from "react";

export default function FeatureCard({ title, desc, icon }: { title: string; desc: string; icon?: React.ReactNode }) {
  return (
    <div className="bg-white/5 border border-white/8 rounded-2xl p-6 flex flex-col gap-3">
      <div className="w-12 h-12 rounded-lg bg-blue-600/20 flex items-center justify-center">
        {icon ?? <span className="text-blue-400 font-semibold">→</span>}
      </div>
      <h4 className="text-lg font-semibold">{title}</h4>
      <p className="text-sm text-gray-300">{desc}</p>
    </div>
  );
}
