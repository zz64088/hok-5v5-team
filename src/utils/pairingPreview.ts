import type { PairingRule, Player } from '../types';

export interface TermMatchInfo {
  term: string;
  matchedPlayer: Player | null;
}

export interface RulePreviewResult {
  ruleId: string;
  groupA: TermMatchInfo[];
  groupB: TermMatchInfo[];
  matchedCountA: number;
  matchedCountB: number;
  readyForDraw: boolean;
  conflictWithHigher: boolean;
}

// 与后端一致：生成 10 人分 5v5 的全部 C(10,5) = 252 种位掩码
const ALL_FIVE_OF_TEN_MASKS: readonly number[] = (() => {
  const masks: number[] = [];
  for (let mask = 0; mask < 1 << 10; mask++) {
    let bits = 0;
    let x = mask;
    while (x > 0) {
      x &= x - 1;
      bits += 1;
    }
    if (bits === 5) masks.push(mask);
  }
  return masks;
})();

function resolveRuleForPreview(
  rule: PairingRule,
  players: Player[]
): {
  groupA: TermMatchInfo[];
  groupB: TermMatchInfo[];
  indicesA: number[];
  indicesB: number[];
} {
  const used = new Set<number>();
  const mapA = new Map<string, number | null>();
  const mapB = new Map<string, number | null>();

  const tryExact = (terms: string[], targetMap: Map<string, number | null>) => {
    for (const term of terms) {
      const lower = term.toLowerCase();
      const idx = players.findIndex(
        (p, i) => !used.has(i) && p.name.toLowerCase() === lower
      );
      if (idx !== -1) {
        used.add(idx);
        targetMap.set(term, idx);
      } else {
        targetMap.set(term, null);
      }
    }
  };

  const trySubstring = (terms: string[], targetMap: Map<string, number | null>) => {
    for (const term of terms) {
      if (targetMap.get(term) !== null) continue;
      const lower = term.toLowerCase();
      const idx = players.findIndex(
        (p, i) => !used.has(i) && p.name.toLowerCase().includes(lower)
      );
      if (idx !== -1) {
        used.add(idx);
        targetMap.set(term, idx);
      }
    }
  };

  tryExact(rule.groupA, mapA);
  if (rule.mode === 'apart') {
    tryExact(rule.groupB, mapB);
  }
  trySubstring(rule.groupA, mapA);
  if (rule.mode === 'apart') {
    trySubstring(rule.groupB, mapB);
  }

  const indicesA: number[] = [];
  const indicesB: number[] = [];

  const groupA: TermMatchInfo[] = rule.groupA.map((term) => {
    const idx = mapA.get(term);
    if (typeof idx === 'number') {
      indicesA.push(idx);
      return { term, matchedPlayer: players[idx] };
    }
    return { term, matchedPlayer: null };
  });

  const groupB: TermMatchInfo[] =
    rule.mode === 'apart'
      ? rule.groupB.map((term) => {
          const idx = mapB.get(term);
          if (typeof idx === 'number') {
            indicesB.push(idx);
            return { term, matchedPlayer: players[idx] };
          }
          return { term, matchedPlayer: null };
        })
      : [];

  return { groupA, groupB, indicesA, indicesB };
}

/**
 * 在前端实时评估所有规则的命中情况与从上到下的冲突检测（与后端 252 方案求解逻辑一致）
 */
export function evaluateRulesPreview(
  rules: PairingRule[],
  players: Player[]
): Map<string, RulePreviewResult> {
  const results = new Map<string, RulePreviewResult>();
  let validMasks: number[] = [...ALL_FIVE_OF_TEN_MASKS];

  for (const rule of rules) {
    const { groupA, groupB, indicesA, indicesB } = resolveRuleForPreview(rule, players);
    const matchedCountA = indicesA.length;
    const matchedCountB = indicesB.length;
    const readyForDraw =
      rule.mode === 'same'
        ? matchedCountA >= 2 && matchedCountA <= 5
        : matchedCountA >= 1 &&
          matchedCountB >= 1 &&
          matchedCountA <= 5 &&
          matchedCountB <= 5;

    let conflictWithHigher = false;

    // 仅对已启用、概率 > 0、且当前已命中足够人数的规则做冲突预演
    if (rule.enabled && rule.probability > 0 && readyForDraw) {
      let aMask = 0;
      for (const idx of indicesA) aMask |= 1 << idx;

      let nextMasks: number[];
      if (rule.mode === 'same') {
        nextMasks = validMasks.filter(
          (mask) => (mask & aMask) === aMask || (mask & aMask) === 0
        );
      } else {
        let bMask = 0;
        for (const idx of indicesB) bMask |= 1 << idx;
        nextMasks = validMasks.filter(
          (mask) =>
            ((mask & aMask) === aMask && (mask & bMask) === 0) ||
            ((mask & aMask) === 0 && (mask & bMask) === bMask)
        );
      }

      if (nextMasks.length > 0) {
        validMasks = nextMasks;
      } else {
        conflictWithHigher = true;
      }
    }

    results.set(rule.id, {
      ruleId: rule.id,
      groupA,
      groupB,
      matchedCountA,
      matchedCountB,
      readyForDraw,
      conflictWithHigher,
    });
  }

  return results;
}
