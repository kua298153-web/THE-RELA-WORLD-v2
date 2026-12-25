import type { SeasonType, WeatherType } from '../../types/world';

export interface PersonalityTraits {
  curiosity: number; // 0..1
  caution: number; // 0..1
  sociability: number; // 0..1
  industriousness: number; // 0..1
}

export interface MemoryEntry {
  day: number;
  kind: 'weather' | 'social' | 'discovery' | 'hazard' | 'player' | 'craft';
  summary: string;
  emotionalImpact: number; // -1..1
}

export type NpcGoal =
  | 'tend_hearth'
  | 'forage'
  | 'socialize'
  | 'craft'
  | 'shelter'
  | 'explore'
  | 'rest'
  | 'converse';

export type LifeStage = 'youth' | 'adult' | 'elder';

export type KnowledgeTag =
  | 'fire_tending'
  | 'herbal_salve'
  | 'stone_masonry'
  | 'timber_shelter'
  | 'glider_thermals'
  | 'food_preservation'
  | 'astronomy'
  | 'agriculture';

export interface NpcCognitionState {
  ageYears: number;
  lifeStage: LifeStage;
  personality: PersonalityTraits;
  mood: number; // -1..1
  energy: number; // 0..1
  goal: NpcGoal;
  relationships: Record<string, number>; // -1..1 trust/affinity
  memories: MemoryEntry[];
  knowledge: KnowledgeTag[];
  experiencePoints: number;
}

export function deriveLifeStage(ageYears: number): LifeStage {
  if (ageYears < 18) return 'youth';
  if (ageYears >= 56) return 'elder';
  return 'adult';
}

export function recordNpcMemory(
  cognition: NpcCognitionState,
  entry: MemoryEntry,
  maxMemories = 8
): void {
  const last = cognition.memories[cognition.memories.length - 1];
  if (last && last.kind === entry.kind && last.summary === entry.summary && last.day === entry.day) {
    return;
  }
  cognition.memories.push(entry);
  if (cognition.memories.length > maxMemories) {
    cognition.memories.shift();
  }
  cognition.mood = Math.max(-1, Math.min(1, cognition.mood + entry.emotionalImpact * 0.35));
}

export function evaluateUtilityGoal(params: {
  cognition: NpcCognitionState;
  hunger: number;
  thirst: number;
  warmth: number;
  nearPlayer: boolean;
  weather: WeatherType;
  season: SeasonType;
  timeOfDay: number;
}): NpcGoal {
  const { cognition, hunger, thirst, warmth, nearPlayer, weather, season, timeOfDay } = params;
  if (nearPlayer) return 'converse';

  const isNight = timeOfDay < 5.5 || timeOfDay > 21.5;
  const scores: Record<NpcGoal, number> = {
    tend_hearth: warmth < 0.58 ? 0.95 : (season === 'winter' ? 0.65 : 0.32),
    forage: Math.max(hunger, thirst) * 1.15 + (season === 'autumn' ? 0.18 : 0),
    socialize: cognition.personality.sociability * 0.62 + (cognition.mood < 0 ? 0.2 : 0),
    craft: cognition.personality.industriousness * 0.66 + (cognition.knowledge.length * 0.04),
    shelter:
      weather === 'storm'
        ? 0.9 + cognition.personality.caution * 0.45
        : weather === 'rain'
          ? 0.52 + cognition.personality.caution * 0.25
          : 0.05,
    explore:
      weather === 'clear' && !isNight
        ? cognition.personality.curiosity * 0.68
        : 0.08,
    rest: isNight ? 0.92 + (1 - cognition.energy) * 0.3 : (1 - cognition.energy) * 0.85,
    converse: 0,
  };

  let best: NpcGoal = 'tend_hearth';
  let bestScore = -1;
  (Object.keys(scores) as NpcGoal[]).forEach((g) => {
    if (scores[g] > bestScore) {
      bestScore = scores[g];
      best = g;
    }
  });
  return best;
}

export function learnKnowledgeFromInteraction(
  learner: NpcCognitionState,
  teacherKnowledge: readonly KnowledgeTag[],
  day: number,
  teacherName: string
): KnowledgeTag | null {
  for (const tag of teacherKnowledge) {
    if (!learner.knowledge.includes(tag)) {
      learner.knowledge.push(tag);
      learner.experiencePoints += 15;
      recordNpcMemory(learner, {
        day,
        kind: 'social',
        summary: `Learned ${tag.replace('_', ' ')} from ${teacherName}`,
        emotionalImpact: 0.35,
      });
      return tag;
    }
  }
  return null;
}

export function tryDiscoverKnowledge(
  cognition: NpcCognitionState,
  weather: WeatherType,
  season: SeasonType,
  day: number,
  rand: () => number
): KnowledgeTag | null {
  if (cognition.experiencePoints < 25) return null;
  const candidates: KnowledgeTag[] = [];
  if (season === 'autumn' || weather === 'storm') candidates.push('food_preservation');
  if (weather === 'clear') candidates.push('astronomy', 'glider_thermals');
  if (season === 'spring' || season === 'summer') candidates.push('agriculture', 'herbal_salve');
  candidates.push('timber_shelter', 'stone_masonry');

  const unknown = candidates.filter((c) => !cognition.knowledge.includes(c));
  if (unknown.length === 0) return null;
  if (rand() < cognition.personality.curiosity * 0.35 + cognition.personality.industriousness * 0.25) {
    const tag = unknown[Math.floor(rand() * unknown.length) % unknown.length];
    cognition.knowledge.push(tag);
    cognition.experiencePoints = 0;
    recordNpcMemory(cognition, {
      day,
      kind: 'discovery',
      summary: `Discovered ${tag.replace('_', ' ')} through observation`,
      emotionalImpact: 0.5,
    });
    return tag;
  }
  return null;
}
