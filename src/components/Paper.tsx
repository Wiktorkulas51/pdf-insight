import { memo } from "react";
// The two families of curves share endpoints like pages bound at the spine.
export const Paper = memo(function Paper() {
  return (
    <div className="paper-field" aria-hidden="true">
      <svg viewBox="0 0 1600 850" preserveAspectRatio="none">
        <defs>
          <linearGradient id="tint" x1="0%" x2="100%">
            <stop stopColor="#2145fd" />
            <stop offset=".34" stopColor="#95cdff" />
            <stop offset=".65" stopColor="#88c3ff" />
            <stop offset="1" stopColor="#254aff" />
          </linearGradient>
        </defs>
        <g fill="none" stroke="url(#tint)" strokeWidth="1.1">
          {Array.from({ length: 105 }, (_, i) => {
            const t = i / 104;
            return (
              <path
                key={i}
                opacity={0.1 + 0.52 * Math.sin(Math.PI * t)}
                d={`M-30 ${130 + t * 525} C${160 + t * 245} ${115 + t * 770} ${290 - t * 110} ${870 - t * 450} 790 ${745 - t * 92} S ${1350 + t * 150} ${140 + t * 730} 1630 ${260 + 440 * t}`}
              />
            );
          })}
        </g>
      </svg>
    </div>
  );
});
export function Folder() {
  return (
    <div className="folder" aria-hidden="true">
      <div className="cover" />
      <div className="leaf" />
      <div className="leaf doc">
        <b>PDF</b>
        <i />
        <i />
        <i />
      </div>
      <div className="flap">
        <span />
      </div>
    </div>
  );
}
