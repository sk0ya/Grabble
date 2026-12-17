import { forwardRef } from 'react';

/** 4本の指（小指側から）。付け根を軸に1本ずつ動かすので、指ごとに分けて描く。 */
const FINGERS = [
  { x: 10.5, y: 32, w: 11.5, h: 14, r: 16 },
  { x: 19, y: 34, w: 13, h: 18.5, r: 6 },
  { x: 30, y: 34, w: 13, h: 19, r: -4 },
  { x: 40, y: 32, w: 12.5, h: 16, r: -13 },
];

/**
 * マスターハンド。ふっくらした白い手袋が、指を下にして浮いている。文字より目立たない大きさ。
 * motion.ts が位置と握り（.grab）を動かし、指のわきわきと握る形は styles.css が付ける。
 */
export const Hand = forwardRef<HTMLDivElement>(function Hand(_, ref) {
  return (
    <div ref={ref} className="hand" hidden aria-hidden="true">
      <svg viewBox="0 0 64 64" width="38" height="38">
        <defs>
          <linearGradient id="gl" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.35" stopColor="#ffffff" />
            <stop offset="1" stopColor="#d9d5ee" />
          </linearGradient>
        </defs>
        <g transform="rotate(8 32 32)">
          <ellipse className="g" cx="31.5" cy="25" rx="20.5" ry="17" />
          <g transform="rotate(-48 48 24)">
            <rect className="g thumb" x="42" y="20" width="12.5" height="23" rx="6.25" />
          </g>
          {FINGERS.map((f, i) => (
            <g key={i} transform={`rotate(${f.r} ${f.x + f.w / 2} ${f.y})`}>
              <rect className={`g finger f${i}`} x={f.x} y={f.y - 5} width={f.w} height={f.h + 5} rx={f.w / 2} />
            </g>
          ))}
          <ellipse className="palm" cx="31.5" cy="25" rx="19.7" ry="16.2" />
          <path className="ln" d="M26 22.5v5.5M33 22v6.5M40 22.5v5.5" />
          <rect className="g" x="17.5" y="3" width="28" height="9.5" rx="4.75" />
        </g>
      </svg>
    </div>
  );
});
