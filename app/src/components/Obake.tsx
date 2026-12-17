import { forwardRef } from 'react';

/**
 * 項目を運ぶおばけ。白い体と目だけの、文字より目立たない大きさで、ふだんは画面の中を漂っている。
 * motion.ts が位置と「持っている」（.grab）を動かし、漂い・まばたき・目線は styles.css が付ける。
 */
export const Obake = forwardRef<HTMLDivElement>(function Obake(_, ref) {
  return (
    <div ref={ref} className="obake" hidden aria-hidden="true">
      <svg viewBox="0 0 64 64" width="36" height="36">
        <path className="b" d="M13 53V29a19 19 0 0 1 38 0v24q-6.3 5-12.7 0-6.3 5-12.6 0-6.4 5-12.7 0z" />
        <g className="look">
          <g className="eyes">
            <ellipse cx="25.5" cy="29" rx="3" ry="4" />
            <ellipse cx="38.5" cy="29" rx="3" ry="4" />
          </g>
        </g>
      </svg>
    </div>
  );
});
