import { forwardRef } from 'react';

/** 指と手のひら。縁取り用に太線で一度描き、同じ形を塗りだけで重ねて、ぷっくりした1つの輪郭にする。 */
const OPEN = (
  <>
    <rect x="14" y="11" width="11" height="22" rx="5.5" />
    <rect x="23.5" y="7" width="11" height="25" rx="5.5" />
    <rect x="33" y="10" width="10.5" height="22" rx="5.25" />
    <rect x="41.5" y="16" width="9" height="17" rx="4.5" />
    <ellipse cx="11" cy="37" rx="6" ry="9.5" transform="rotate(-38 11 37)" />
    <rect x="13" y="23" width="38" height="27" rx="13.5" />
  </>
);
const FIST = (
  <>
    <circle cx="19.5" cy="27" r="6.2" />
    <circle cx="29" cy="25.5" r="6.4" />
    <circle cx="38.5" cy="26" r="6.2" />
    <circle cx="46" cy="28.5" r="5.2" />
    <rect x="13" y="25" width="38" height="25" rx="12.5" />
    <ellipse cx="25" cy="37" rx="11" ry="5.2" />
  </>
);

/** マスターハンド。文字より目立たない大きさ。motion.ts が位置と握り（.grab）を動かす。 */
export const Hand = forwardRef<HTMLDivElement>(function Hand(_, ref) {
  return (
    <div ref={ref} className="hand" hidden aria-hidden="true">
      <svg viewBox="0 0 64 64" width="34" height="34">
        <defs>
          <linearGradient id="gl" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#e6e3f2" />
          </linearGradient>
        </defs>
        <g transform="rotate(200 32 32)">
          <g className="open">
            <g className="ol">{OPEN}</g>
            <g className="fi">{OPEN}</g>
            <path className="ln" d="M24 14v15M33.5 13v16M42.2 19v11M16.5 30q-3 6 0 12" />
          </g>
          <g className="fist">
            <g className="ol">{FIST}</g>
            <g className="fi">{FIST}</g>
            <path className="ln" d="M24.2 22v6M33.8 21.5v6M42.5 24v5M15 37q10 3.5 21-0.5" />
          </g>
          <ellipse className="hl" cx="38" cy="40" rx="5" ry="2.6" transform="rotate(-15 38 40)" />
          <g className="cuff">
            <rect className="ol" x="18" y="47" width="28" height="9" rx="4.5" />
            <rect className="fi c" x="18" y="47" width="28" height="9" rx="4.5" />
          </g>
        </g>
      </svg>
    </div>
  );
});
