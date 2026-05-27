import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

const Navbar = () => {
  const [hidden, setHidden] = useState(false);
  const [lastScroll, setLastScroll] = useState(0);

  useEffect(() => {
    const handleScroll = () => {
      const current = window.scrollY;

      if (current > lastScroll && current > 80) {
        // scrolling down → hide navbar
        setHidden(true);
      } else {
        // scrolling up → show navbar
        setHidden(false);
      }

      setLastScroll(current);
    };

    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, [lastScroll]);

  return (
    <header
      className={`
        fixed top-0 left-0 w-full z-50 transition-all duration-300
        ${hidden ? "-translate-y-full opacity-0" : "translate-y-0 opacity-100"}
        bg-white/10 backdrop-blur-xl border-b border-white/10
      `}
    >
      <div className="max-w-[1400px] mx-auto px-6 md:px-10 h-16 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg">
            <span className="font-bold text-white">SR</span>
          </div>
          <span className="text-white text-xl font-semibold tracking-tight">SkyRoute AI</span>
        </div>

        <nav className="hidden md:flex items-center gap-8 text-white/90">
          <Link to="/" className="hover:text-white transition">Home</Link>
          <Link to="/visualizer" className="hover:text-white transition">Visualizer</Link>
          <a href="https://github.com" target="_blank" className="hover:text-white transition">GitHub</a>
          <Link
            to="/visualizer"
            className="ml-4 inline-block px-4 py-2 bg-white text-slate-900 rounded-lg font-medium shadow hover:scale-105 transition"
          >
            Explore
          </Link>
        </nav>

        <div className="md:hidden">
          <Link
            to="/visualizer"
            className="px-3 py-1 bg-white/90 text-slate-900 rounded-md text-sm font-medium"
          >
            Explore
          </Link>
        </div>
      </div>
    </header>
  );
};

export default Navbar;
