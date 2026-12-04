import type {
  ChallengeModeDescriptor,
  ChallengeModeId,
  ChallengeModeManager,
  ChallengeRunInput,
  LeaderboardEntry,
  TrackId,
  UnlockedTitle,
} from '../core/worldTypes.ts';
import {
  CHALLENGE_MODES,
  CHALLENGE_MODE_ORDER,
  TITLE_DEFINITIONS,
  UNLOCKABLE_TITLES,
  computeComboMultiplier,
  computeHitScore,
  computeLapCompletionBonus,
  computeTimeTrialBonus,
  evaluateTitleForRun,
  evaluateUnlockedTitlesForRun,
  getChallengeMode,
  getNextChallengeModeId,
  isChallengeModeId,
} from './challengeModes.ts';
import {
  LeaderboardStore,
  MemoryStorage,
  compareLeaderboardEntries,
  resolveSafeStorage,
  type StorageLike,
} from './leaderboard.ts';

export * from './collection.ts';
export * from './panelData.ts';

export {
  CHALLENGE_MODES,
  CHALLENGE_MODE_ORDER,
  TITLE_DEFINITIONS,
  UNLOCKABLE_TITLES,
  LeaderboardStore,
  MemoryStorage,
  compareLeaderboardEntries,
  computeComboMultiplier,
  computeHitScore,
  computeLapCompletionBonus,
  computeTimeTrialBonus,
  evaluateTitleForRun,
  evaluateUnlockedTitlesForRun,
  getChallengeMode,
  getNextChallengeModeId,
  isChallengeModeId,
  resolveSafeStorage,
  type StorageLike,
};

export interface ChallengeModeManagerOptions {
  readonly initialMode?: ChallengeModeId;
  readonly storage?: StorageLike;
  readonly nowFn?: () => number;
}

/**
 * Creates a self-contained ChallengeModeManager coordinating the four game modes
 * (`Arcade 连击模式`, `Time Trial 极速竞速`, `Scenic 静谧观光`, `MR Passthrough 座舱模式`),
 * persistent localStorage high-score leaderboard, and bilingual unlockable titles.
 */
export function createChallengeModeManager(
  options: ChallengeModeManagerOptions = {},
): ChallengeModeManager {
  const store = new LeaderboardStore(options.storage, options.nowFn);
  let activeModeId: ChallengeModeId = options.initialMode ?? store.loadActiveMode();

  return {
    getMode(id?: ChallengeModeId): ChallengeModeDescriptor {
      return getChallengeMode(id ?? activeModeId);
    },

    setMode(id: ChallengeModeId): ChallengeModeDescriptor {
      activeModeId = isChallengeModeId(id) ? id : 'arcade';
      store.saveActiveMode(activeModeId);
      return getChallengeMode(activeModeId);
    },

    cycleMode(): ChallengeModeDescriptor {
      activeModeId = getNextChallengeModeId(activeModeId);
      store.saveActiveMode(activeModeId);
      return getChallengeMode(activeModeId);
    },

    listModes(): ReadonlyArray<ChallengeModeDescriptor> {
      return CHALLENGE_MODE_ORDER.map((modeId) => CHALLENGE_MODES[modeId]);
    },

    recordRun(run: ChallengeRunInput): {
      readonly entry: LeaderboardEntry;
      readonly isNewRecord: boolean;
      readonly unlockedTitle: UnlockedTitle;
    } {
      return store.recordRun(run);
    },

    getLeaderboard(trackId?: TrackId, limit = 10): ReadonlyArray<LeaderboardEntry> {
      return store.getLeaderboard(trackId, limit);
    },

    getBestScore(trackId: TrackId, modeId?: ChallengeModeId): number {
      return store.getBestScore(trackId, modeId);
    },

    getUnlockedTitles(): ReadonlyArray<UnlockedTitle> {
      return store.getUnlockedTitles();
    },
  };
}
