/** 人が入力した1行。id は L1, L2, … で、消しても振り直さない。 */
export interface Line {
  id: string;
  /** 1つのメモとして貼り付けたものは改行を含む。画面の1行に出すときは query.brief を通す。 */
  text: string;
}

/** 整理への指示（行頭の ! で入力したもの）。 */
export interface Rule {
  id: string;
  text: string;
}

/** 話題の中の項目。行のある項目は、画面では行の文をそのまま出す（label は Claude の短い要約）。 */
export interface GNode {
  id: string;
  label: string;
  parent: string | null;
  lines: string[];
  q: boolean;
  /** 人が手で置いた項目。Claude にはその話題と親を変えないよう頼む。 */
  pinned?: boolean;
}

export interface Edge {
  from: string;
  to: string;
  label: string;
}

export type Shape = 'tree' | 'flow';

/** 1つの話題（内部では「島」とも呼ぶ）。 */
export interface Island {
  id: string;
  title: string;
  shape: Shape;
  nodes: GNode[];
  edges: Edge[];
  /** 題と同じ言葉の行。題そのものとして扱い、項目には並べない（settleTitles）。 */
  lines?: string[];
}

export interface Struct {
  islands: Island[];
  /** 未分類の行の id。 */
  loose: string[];
}

export type Force = 'auto' | 'tree' | 'flow';

export interface Usage {
  calls: number;
  input: number;
  output: number;
}

export interface State {
  sample: boolean;
  seq: number;
  force: Force;
  lines: Line[];
  rules: Rule[];
  struct: Struct | null;
  usage: Usage;
}

export const emptyUsage = (): Usage => ({ calls: 0, input: 0, output: 0 });

export const isQ = (t: string) => /^[?？]/.test(t.trim());
export const isRule = (t: string) => /^[!！]/.test(t.trim());
