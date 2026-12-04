import type {
  ChallengeModeDescriptor,
  ChallengeModeId,
  ChallengeRunInput,
  UnlockedTitle,
} from '../core/worldTypes.ts';
import { RAINLINE_CITY_TRACK_ID, resolveTrackId } from '../core/trackIds.ts';

export const CHALLENGE_MODE_ORDER: ReadonlyArray<ChallengeModeId> = [
  'arcade',
  'time_trial',
  'scenic',
  'mr_cockpit',
];

export const CHALLENGE_MODES: Readonly<Record<ChallengeModeId, ChallengeModeDescriptor>> = {
  arcade: {
    id: 'arcade',
    name: {
      zh: '街机连击',
      en: 'Arcade Combo',
    },
    description: {
      zh: '连击倍率最高 ×8，击破无人机与暗影并触发时空骇入冲击高分榜',
      en: 'Chain targets up to an ×8 combo multiplier and trigger Breach Slow-Mo for peak scores',
    },
    speedMultiplier: 1.0,
    targetsEnabled: true,
    forcesMrPassthrough: false,
    comboWindowSec: 4.6,
  },
  time_trial: {
    id: 'time_trial',
    name: {
      zh: '极速竞速',
      en: 'Time Trial',
    },
    description: {
      zh: '1.22× 超频加速运行，精准穿过加速门刷新单圈竞速纪录',
      en: '1.22× overdrive speed — thread boost gates cleanly to shatter lap-time records',
    },
    speedMultiplier: 1.22,
    targetsEnabled: true,
    forcesMrPassthrough: false,
    comboWindowSec: 3.8,
  },
  scenic: {
    id: 'scenic',
    name: {
      zh: '静谧观光',
      en: 'Scenic Cruise',
    },
    description: {
      zh: '以 0.82 倍速欣赏雨线城、魔导城堡或潮汐邮路的风景，沿途关闭互动目标。',
      en: 'Cruise at 0.82× speed through Rainline City, Arcane Castle or Tidepost Run with targets off.',
    },
    speedMultiplier: 0.82,
    targetsEnabled: false,
    forcesMrPassthrough: false,
    comboWindowSec: 0,
  },
  mr_cockpit: {
    id: 'mr_cockpit',
    name: {
      zh: 'MR 透视座舱',
      en: 'MR Passthrough Cockpit',
    },
    description: {
      zh: '在支持透视的头显中，轨道和目标会显示在房间内。',
      en: 'View the track and targets in your room on a headset that supports passthrough.',
    },
    speedMultiplier: 0.96,
    targetsEnabled: true,
    forcesMrPassthrough: true,
    comboWindowSec: 5.0,
  },
};

/** Canonical id of the Rainline Ace rider title (formerly the brand-flavoured `cyber_netrunner`). */
export const RAINLINE_ACE_TITLE_ID = 'rainline_ace' as const;

export const RAINLINE_ACE: UnlockedTitle = {
  id: RAINLINE_ACE_TITLE_ID,
  zh: '雨线王牌',
  en: 'Rainline Ace',
};

/**
 * Retired title id persisted by v1/v0.1 saves under the old Night City branding.
 * The display names were already renamed to 雨线王牌 / Rainline Ace; the id is
 * migrated through {@link LEGACY_TITLE_ID_ALIASES} when the title registry loads.
 */
export const LEGACY_RAINLINE_ACE_TITLE_ID = 'cyber_netrunner' as const;

/** Permanent legacy title-id aliases: retired stored id -> canonical title id. Never remove an entry. */
export const LEGACY_TITLE_ID_ALIASES: Readonly<Record<string, string>> = {
  [LEGACY_RAINLINE_ACE_TITLE_ID]: RAINLINE_ACE_TITLE_ID,
};

export interface TitleDefinition extends UnlockedTitle {
  readonly tier: number;
  readonly matches: (run: ChallengeRunInput) => boolean;
}

/**
 * Unlockable bilingual rider titles ordered from entry milestone to flagship mastery.
 */
export const TITLE_DEFINITIONS: ReadonlyArray<TitleDefinition> = [
  {
    id: 'first_ride',
    zh: '星轨启航者',
    en: 'Rail Initiate',
    tier: 1,
    matches: () => true,
  },
  {
    id: 'scenic_dreamer',
    zh: '星海漫游者',
    en: 'Starlight Sightseer',
    tier: 2,
    matches: (run) => run.modeId === 'scenic',
  },
  {
    id: 'mr_pioneer',
    zh: '现实穿越者',
    en: 'Passthrough Pioneer',
    tier: 2,
    matches: (run) => run.modeId === 'mr_cockpit',
  },
  {
    id: 'combo_striker',
    zh: '霓虹连击手',
    en: 'Neon Combo Striker',
    tier: 3,
    matches: (run) => run.maxCombo >= 8,
  },
  {
    ...RAINLINE_ACE,
    tier: 4,
    // T04: canonical Rainline City id. resolveTrackId also accepts the permanent
    // legacy `nightCity2077` literal for runs recorded before the integration
    // type switch (B-T04.md); once ChallengeRunInput.trackId is canonical the
    // resolver is a transparent pass-through.
    matches: (run) =>
      resolveTrackId(run.trackId) === RAINLINE_CITY_TRACK_ID && run.score >= 5000,
  },
  {
    id: 'arcane_archmage',
    zh: '星夜大魔导师',
    en: 'Starlight Archmage',
    tier: 4,
    matches: (run) => run.trackId === 'arcaneCastle' && run.score >= 5000,
  },
  {
    id: 'warp_speedster',
    zh: '光轨极速传奇',
    en: 'Warp-Rail Speedster',
    tier: 5,
    matches: (run) =>
      run.modeId === 'time_trial' && run.lapTimeSec > 0 && run.lapTimeSec <= 68,
  },
  {
    id: 'overdrive_legend',
    zh: '时空超频传说',
    en: 'Overdrive Legend',
    tier: 6,
    matches: (run) => run.score >= 12000 || run.maxCombo >= 18,
  },
  {
    id: 'dual_realm_master',
    zh: '双界光轨宗师',
    en: 'Dual-Realm Coaster Master',
    tier: 7,
    matches: (run) => run.score >= 20000 && run.maxCombo >= 20,
  },
];

export const UNLOCKABLE_TITLES: ReadonlyArray<UnlockedTitle> = TITLE_DEFINITIONS.map(
  ({ id, zh, en }) => ({ id, zh, en }),
);

export function isChallengeModeId(value: unknown): value is ChallengeModeId {
  return (
    value === 'arcade' ||
    value === 'time_trial' ||
    value === 'scenic' ||
    value === 'mr_cockpit'
  );
}

export function getChallengeMode(id: ChallengeModeId): ChallengeModeDescriptor {
  return CHALLENGE_MODES[id];
}

export function getNextChallengeModeId(current: ChallengeModeId): ChallengeModeId {
  const idx = CHALLENGE_MODE_ORDER.indexOf(current);
  return CHALLENGE_MODE_ORDER[(idx + 1) % CHALLENGE_MODE_ORDER.length];
}

/**
 * Computes the active combo score multiplier for a given streak count and challenge mode.
 * Matches the core engine progression (`1 + floor(combo / 2)` capped at ×8 in Arcade/MR,
 * ×6 in Time Trial, and fixed ×1 in Scenic mode).
 */
export function computeComboMultiplier(
  combo: number,
  modeId: ChallengeModeId = 'arcade',
): number {
  if (modeId === 'scenic') {
    return 1;
  }
  const safeCombo = Number.isFinite(combo) ? Math.max(0, Math.floor(combo)) : 0;
  const maxMult = modeId === 'time_trial' ? 6 : 8;
  return Math.min(maxMult, 1 + Math.floor(safeCombo / 2));
}

/**
 * Computes points awarded for hitting an interactive target under the active mode rules.
 * Rewards stylish Breach Slow-Mo precision hits with a +25% bonus and returns 0 in Scenic mode.
 */
export function computeHitScore(
  basePoints: number,
  combo: number,
  modeId: ChallengeModeId = 'arcade',
  breachActive = false,
): number {
  if (!CHALLENGE_MODES[modeId].targetsEnabled) {
    return 0;
  }
  if (!Number.isFinite(basePoints) || basePoints <= 0) {
    return 0;
  }
  const multiplier = computeComboMultiplier(combo, modeId);
  const breachFactor = breachActive ? 1.25 : 1.0;
  const modeFactor =
    modeId === 'time_trial' ? 0.9 : modeId === 'mr_cockpit' ? 1.05 : 1.0;
  return Math.round(basePoints * multiplier * breachFactor * modeFactor);
}

/**
 * Computes Time Trial lap completion bonus relative to the track's target lap time.
 */
export function computeTimeTrialBonus(lapTimeSec: number, targetLapSec: number): number {
  if (
    !Number.isFinite(lapTimeSec) ||
    lapTimeSec <= 0 ||
    !Number.isFinite(targetLapSec) ||
    targetLapSec <= 0
  ) {
    return 0;
  }
  const delta = targetLapSec - lapTimeSec;
  if (delta >= 0) {
    return Math.round(500 + Math.min(3000, delta * 75));
  }
  const penalty = Math.min(250, Math.abs(delta) * 20);
  return Math.round(Math.max(250, 500 - penalty));
}

/**
 * Computes lap completion bonus points tailored to the active challenge mode.
 */
export function computeLapCompletionBonus(
  modeId: ChallengeModeId,
  lapTimeSec: number,
  targetLapSec: number,
): number {
  switch (modeId) {
    case 'arcade':
      return 500;
    case 'time_trial':
      return computeTimeTrialBonus(lapTimeSec, targetLapSec);
    case 'scenic':
      return 200;
    case 'mr_cockpit':
      return 550;
  }
}

/**
 * Returns every unlockable title satisfied by the given completed run.
 */
export function evaluateUnlockedTitlesForRun(run: ChallengeRunInput): UnlockedTitle[] {
  const unlocked: UnlockedTitle[] = [];
  for (const def of TITLE_DEFINITIONS) {
    if (def.matches(run)) {
      unlocked.push({ id: def.id, zh: def.zh, en: def.en });
    }
  }
  return unlocked;
}

/**
 * Returns the highest-tier signature title earned by a run (always at least `first_ride`).
 */
export function evaluateTitleForRun(run: ChallengeRunInput): UnlockedTitle {
  let best = TITLE_DEFINITIONS[0];
  for (const def of TITLE_DEFINITIONS) {
    if (def.matches(run) && def.tier >= best.tier) {
      best = def;
    }
  }
  return { id: best.id, zh: best.zh, en: best.en };
}
