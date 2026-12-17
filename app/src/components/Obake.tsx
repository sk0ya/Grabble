import { forwardRef } from 'react';

/**
 * 項目を運ぶおばけ。文字より目立たない大きさで、ふだんは画面の中を漂っている。
 * motion.ts が位置と「持っている」（.grab）を動かし、漂い・まばたき・手の形は styles.css が付ける。
 */
export const Obake = forwardRef<HTMLDivElement>(function Obake(_, ref) {
  return (
    <div ref={ref} className="obake" hidden aria-hidden="true">
      <svg viewBox="0 0 64 64" width="36" height="36">
        <path className="b" d="M14 50V28a18 18 0 0 1 36 0v22q-4.5 5-9 0-4.5 5-9 0-4.5 5-9 0-4.5 5-9 0z" />
        <g className="eyes">
          <circle cx="26" cy="27" r="2.5" />
          <circle cx="38" cy="27" r="2.5" />
        </g>
        <ellipse className="cheek" cx="21" cy="33" rx="2.8" ry="1.7" />
        <ellipse className="cheek" cx="43" cy="33" rx="2.8" ry="1.7" />
        <path className="mouth" d="M30 33q2 2.4 4 0" />
        <ellipse className="b arm l" cx="12" cy="37" rx="5.5" ry="4.4" />
        <ellipse className="b arm r" cx="52" cy="37" rx="5.5" ry="4.4" />
      </svg>
    </div>
  );
});
