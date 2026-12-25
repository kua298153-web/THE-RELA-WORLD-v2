import type { SeasonType, WeatherType } from '../../types/world';
import { SeededRNG } from '../rng';
import {
  deriveLifeStage,
  evaluateUtilityGoal,
  learnKnowledgeFromInteraction,
  recordNpcMemory,
  tryDiscoverKnowledge,
  type KnowledgeTag,
  type NpcCognitionState,
} from './cognition';
import {
  createInitialEcosystemState,
  registerHarvestImpact,
  stepEcosystem,
  type EcosystemState,
} from './ecology';
import type {
  BridgeStepStats,
  NpcLodTier,
  SettlementSummary,
  SimNpcRecord,
  TerrainQueryAdapter,
  WorldSimulationSnapshot,
} from './types';

/**
 * Single authoritative bridge linking Verdant Reach's world runtime
 * with living human cognition (personality, memory, goals, relationships, knowledge),
 * 3-tier spatial LOD (high/medium/cohort), trophic ecology, hydrology,
 * and emergent settlement civilizations.
 */
export class WorldSimulationBridge {
  private rng: SeededRNG;
  private terrain: TerrainQueryAdapter;
  private npcs: SimNpcRecord[] = [];
  private settlements: SettlementSummary[] = [];
  private ecosystem: EcosystemState = createInitialEcosystemState();
  private chunkDeltas = new Map<string, WorldSimulationSnapshot['chunkDeltas'][string]>();

  private aiAccumSec = 0;
  private mediumAccumSec = 0;
  private cohortAccumSec = 0;
  private ecoAccumSec = 0;
  private simSeconds = 0;
  private lastStepMs = 0;

  // Hysteresis prevents LOD thrashing when walking along ring boundaries
  private readonly HIGH_ENTER_DIST = 44;
  private readonly HIGH_EXIT_DIST = 52;
  private readonly MED_ENTER_DIST = 110;
  private readonly MED_EXIT_DIST = 126;

  constructor(seed: number, terrain: TerrainQueryAdapter) {
    this.rng = new SeededRNG(seed + 1337);
    this.terrain = terrain;
    this.initializeWorld();
  }

  private initializeWorld(): void {
    this.ecosystem = createInitialEcosystemState();
    this.settlements = [
      {
        id: 'trail_camp',
        name: 'Hearth Clearing',
        centerX: 0,
        centerZ: 16.5,
        population: 6,
        foodSecurity: 0.85,
        healthIndex: 0.9,
        toolTier: 1,
        shelterCount: 2,
        culturalPractice: 'Hearth-Keeping & Wayfaring',
        knowledgeTags: ['fire_tending', 'timber_shelter'],
        tradeSurplus: 0.45,
      },
      {
        id: 'sanctuary_hub',
        name: 'Sanctuary Terrace',
        centerX: -24.5,
        centerZ: 11.5,
        population: 12,
        foodSecurity: 0.78,
        healthIndex: 0.84,
        toolTier: 2,
        shelterCount: 4,
        culturalPractice: 'Solstice Astronomy & Masonry',
        knowledgeTags: ['stone_masonry', 'astronomy'],
        tradeSurplus: 0.62,
      },
      {
        id: 'highland_post',
        name: 'Ranger Lookout',
        centerX: 24.5,
        centerZ: 8.5,
        population: 9,
        foodSecurity: 0.82,
        healthIndex: 0.86,
        toolTier: 2,
        shelterCount: 3,
        culturalPractice: 'Thermal Gliding & Scouting',
        knowledgeTags: ['glider_thermals', 'timber_shelter'],
        tradeSurplus: 0.54,
      },
      {
        id: 'northern_outpost',
        name: 'Pinewatch Valley',
        centerX: -18,
        centerZ: -165,
        population: 14,
        foodSecurity: 0.74,
        healthIndex: 0.8,
        toolTier: 1,
        shelterCount: 5,
        culturalPractice: 'Foraging & Preservation',
        knowledgeTags: ['food_preservation', 'herbal_salve'],
        tradeSurplus: 0.38,
      },
    ];

    const seedNpcs: Array<
      Omit<
        SimNpcRecord,
        'lodTier' | 'position' | 'heading' | 'velocity' | 'hunger' | 'thirst' | 'warmth' | 'currentAction' | 'alive' | 'cognition'
      > & {
        ageYears: number;
        personality: NpcCognitionState['personality'];
        knowledge: KnowledgeTag[];
        initialMemory: string;
      }
    > = [
      {
        id: 'npc_mara',
        name: 'Warden Mara',
        role: 'warden',
        settlementId: 'trail_camp',
        homeX: -2.8,
        homeZ: 18.6,
        patrolRadius: 2.2,
        cloakColor: 0x355c44,
        ageYears: 34,
        personality: { curiosity: 0.62, caution: 0.72, sociability: 0.78, industriousness: 0.85 },
        knowledge: ['fire_tending', 'timber_shelter'],
        initialMemory: 'Tended the valley beacon hearth since spring thaw',
        greetingLines: [
          'Carry your lit torch [T] to the three Sun-Dial Beacons to wake the Aurora.',
          'Leap from the Lookout Tower and tap Space mid-air to ride the warm thermals.',
          'Press [B] with gathered timber to raise a shelter or waystone lantern.',
        ],
      },
      {
        id: 'npc_tobias',
        name: 'Tobias',
        role: 'herbalist',
        settlementId: 'trail_camp',
        homeX: 4.3,
        homeZ: 21.8,
        patrolRadius: 1.4,
        cloakColor: 0x8f5534,
        ageYears: 48,
        personality: { curiosity: 0.84, caution: 0.65, sociability: 0.7, industriousness: 0.74 },
        knowledge: ['herbal_salve', 'food_preservation'],
        initialMemory: 'Catalogued Mooncap mushrooms growing beside the wet cavern lip',
        greetingLines: [
          'Open [I] to craft elixirs, yarrow tea, timber shelters, and waystone lanterns.',
          'Crouch [C] near a wild fox and press [E] to offer berries. Trust takes patience.',
        ],
      },
      {
        id: 'npc_elara',
        name: 'Elara',
        role: 'cartographer',
        settlementId: 'sanctuary_hub',
        homeX: -22.2,
        homeZ: 13.8,
        patrolRadius: 4.5,
        cloakColor: 0x355070,
        ageYears: 29,
        personality: { curiosity: 0.94, caution: 0.55, sociability: 0.66, industriousness: 0.72 },
        knowledge: ['astronomy', 'stone_masonry'],
        initialMemory: 'Aligned the Sanctuary brass astrolabe to the northern ridge',
        greetingLines: [
          'The voussoir arch once aligned with the solstice stars. Press [M] to inspect your valley map.',
          'Beyond the waterfall spray hides a crystal cavern carved straight into the basalt cliff.',
        ],
      },
      {
        id: 'npc_henrik',
        name: 'Henrik',
        role: 'scout',
        settlementId: 'highland_post',
        homeX: 21.8,
        homeZ: 11.2,
        patrolRadius: 4.0,
        cloakColor: 0x6b5b3e,
        ageYears: 25,
        personality: { curiosity: 0.8, caution: 0.52, sociability: 0.6, industriousness: 0.78 },
        knowledge: ['glider_thermals', 'timber_shelter'],
        initialMemory: 'Rode the waterfall updraft straight across Mirror Lake',
        greetingLines: [
          'The wind lifts strongest above the waterfall pool and a blazing campfire.',
          'A bear roams the northern pines — firelight and caution keep you whole.',
        ],
      },
    ];

    this.npcs = seedNpcs.map((n) => ({
      id: n.id,
      name: n.name,
      role: n.role,
      settlementId: n.settlementId,
      homeX: n.homeX,
      homeZ: n.homeZ,
      patrolRadius: n.patrolRadius,
      cloakColor: n.cloakColor,
      greetingLines: n.greetingLines,
      lodTier: 'high',
      position: {
        x: n.homeX,
        y: Math.max(this.terrain.getWaterLevel() + 0.05, this.terrain.groundHeightAt(n.homeX, n.homeZ)),
        z: n.homeZ,
      },
      heading: 0,
      velocity: { x: 0, z: 0 },
      hunger: 0.18,
      thirst: 0.2,
      warmth: 0.86,
      currentAction: 'observing',
      alive: true,
      cognition: {
        ageYears: n.ageYears,
        lifeStage: deriveLifeStage(n.ageYears),
        personality: { ...n.personality },
        mood: 0.35,
        energy: 0.88,
        goal: 'tend_hearth',
        relationships: Object.fromEntries(
          seedNpcs.filter((o) => o.id !== n.id).map((o) => [o.id, o.settlementId === n.settlementId ? 0.65 : 0.25])
        ),
        memories: [
          { day: 1, kind: 'discovery', summary: n.initialMemory, emotionalImpact: 0.35 },
        ],
        knowledge: [...n.knowledge],
        experiencePoints: 10,
      },
    }));
  }

  public getNpcs(): readonly SimNpcRecord[] {
    return this.npcs;
  }

  public getSettlements(): readonly SettlementSummary[] {
    return this.settlements;
  }

  public getEcosystem(): EcosystemState {
    return { ...this.ecosystem };
  }

  public getSoilMoisture(): number {
    return this.ecosystem.soilMoisture;
  }

  public recordHarvestedNode(chunkKey: string, nodeId: string): void {
    let delta = this.chunkDeltas.get(chunkKey);
    if (!delta) {
      delta = { chunkKey, harvestedNodeIds: [] };
      this.chunkDeltas.set(chunkKey, delta);
    }
    if (!delta.harvestedNodeIds.includes(nodeId)) {
      delta.harvestedNodeIds.push(nodeId);
      registerHarvestImpact(this.ecosystem, 0.08);
    }
  }

  public recordStructureBuilt(settlementId: string, day: number): void {
    const s = this.settlements.find((st) => st.id === settlementId) ?? this.settlements[0];
    if (s) {
      s.shelterCount += 1;
      s.healthIndex = Math.min(1, s.healthIndex + 0.02);
      if (!s.knowledgeTags.includes('timber_shelter')) s.knowledgeTags.push('timber_shelter');
    }
    for (const npc of this.npcs) {
      if (npc.settlementId === s?.id) {
        recordNpcMemory(npc.cognition, {
          day,
          kind: 'craft',
          summary: 'Traveler raised a new structure in the valley',
          emotionalImpact: 0.4,
        });
      }
    }
  }

  /**
   * Player exchanges knowledge with an NPC, updating both NPC memory/trust
   * and settlement cultural knowledge tags.
   */
  public interactWithNpc(npcId: string, day: number): { learned: KnowledgeTag | null; line: string } | null {
    const npc = this.npcs.find((n) => n.id === npcId && n.alive);
    if (!npc) return null;

    const line = npc.greetingLines[Math.floor(this.simSeconds * 0.2) % npc.greetingLines.length];
    npc.cognition.experiencePoints += 8;
    recordNpcMemory(npc.cognition, {
      day,
      kind: 'player',
      summary: 'Exchanged field notes with the valley ranger',
      emotionalImpact: 0.25,
    });

    // Share knowledge with nearest fellow NPC from same settlement
    let learned: KnowledgeTag | null = null;
    const settlement = this.settlements.find((s) => s.id === npc.settlementId);
    if (settlement) {
      for (const peer of this.npcs) {
        if (peer.id === npc.id || !peer.alive) continue;
        const d = Math.hypot(peer.position.x - npc.position.x, peer.position.z - npc.position.z);
        if (d < 14) {
          learned = learnKnowledgeFromInteraction(peer.cognition, npc.cognition.knowledge, day, npc.name);
          npc.cognition.relationships[peer.id] = Math.min(1, (npc.cognition.relationships[peer.id] ?? 0.2) + 0.1);
          if (learned && !settlement.knowledgeTags.includes(learned)) {
            settlement.knowledgeTags.push(learned);
            settlement.toolTier = Math.min(4, 1 + Math.floor(settlement.knowledgeTags.length / 2));
          }
          break;
        }
      }
    }
    return { learned, line };
  }

  public step(
    dt: number,
    playerPos: { x: number; y: number; z: number },
    env: { timeOfDay: number; dayCount: number; season: SeasonType; weather: WeatherType }
  ): BridgeStepStats {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.simSeconds += dt;
    this.aiAccumSec += dt;
    this.mediumAccumSec += dt;
    this.cohortAccumSec += dt;
    this.ecoAccumSec += dt;

    // Interconnected trophic ecology & hydrology step (decoupled ~2Hz)
    if (this.ecoAccumSec >= 0.5) {
      const ecoDt = this.ecoAccumSec;
      this.ecoAccumSec = 0;
      stepEcosystem(this.ecosystem, ecoDt, env.weather, env.season);
    }

    let highCount = 0;
    let medCount = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (!npc.alive) continue;
      const dist = Math.hypot(npc.position.x - playerPos.x, npc.position.z - playerPos.z);
      let nextTier: NpcLodTier = npc.lodTier;
      if (npc.lodTier === 'high') {
        if (dist > this.HIGH_EXIT_DIST) nextTier = dist > this.MED_EXIT_DIST ? 'cohort' : 'medium';
      } else if (npc.lodTier === 'medium') {
        if (dist < this.HIGH_ENTER_DIST) nextTier = 'high';
        else if (dist > this.MED_EXIT_DIST) nextTier = 'cohort';
      } else {
        if (dist < this.HIGH_ENTER_DIST) nextTier = 'high';
        else if (dist < this.MED_ENTER_DIST) nextTier = 'medium';
      }
      npc.lodTier = nextTier;
      if (nextTier === 'high') highCount++;
      else if (nextTier === 'medium') medCount++;
    }

    if (this.aiAccumSec >= 0.16) {
      const stepDt = this.aiAccumSec;
      this.aiAccumSec = 0;
      for (const npc of this.npcs) {
        if (!npc.alive || npc.lodTier !== 'high') continue;
        this.stepHighNpc(npc, stepDt, playerPos, env);
      }
    }

    if (this.mediumAccumSec >= 1.0) {
      const stepDt = this.mediumAccumSec;
      this.mediumAccumSec = 0;
      for (const npc of this.npcs) {
        if (!npc.alive || npc.lodTier !== 'medium') continue;
        npc.hunger = Math.min(1, npc.hunger + stepDt * 0.001);
        npc.thirst = Math.min(1, npc.thirst + stepDt * 0.0012);
        if (npc.hunger > 0.72) {
          npc.hunger = 0.22;
          npc.cognition.energy = Math.min(1, npc.cognition.energy + 0.15);
        }
        npc.cognition.goal = evaluateUtilityGoal({
          cognition: npc.cognition,
          hunger: npc.hunger,
          thirst: npc.thirst,
          warmth: npc.warmth,
          nearPlayer: false,
          weather: env.weather,
          season: env.season,
          timeOfDay: env.timeOfDay,
        });
        npc.currentAction = env.weather === 'storm' ? 'sheltering' : npc.cognition.goal;
      }
    }

    if (this.cohortAccumSec >= 10.0) {
      this.cohortAccumSec = 0;
      const ecoBoost = (this.ecosystem.floraBiomass - 0.5) * 0.04;
      const seasonMod = (env.season === 'winter' ? -0.025 : 0.02) + ecoBoost;
      for (const s of this.settlements) {
        s.foodSecurity = Math.max(0.28, Math.min(0.98, s.foodSecurity + seasonMod));
        s.tradeSurplus = Math.max(0.1, Math.min(1.0, s.tradeSurplus + (s.foodSecurity - 0.65) * 0.08));
        if (s.foodSecurity > 0.8 && s.healthIndex > 0.8 && this.rng.next() < 0.08) {
          s.population += 1;
        }
        // Emergent knowledge propagation across settlement members
        const locals = this.npcs.filter((n) => n.alive && n.settlementId === s.id);
        for (const n of locals) {
          n.cognition.experiencePoints += 6;
          n.cognition.ageYears += 0.01;
          n.cognition.lifeStage = deriveLifeStage(n.cognition.ageYears);
          const disc = tryDiscoverKnowledge(n.cognition, env.weather, env.season, env.dayCount, () => this.rng.next());
          if (disc && !s.knowledgeTags.includes(disc)) {
            s.knowledgeTags.push(disc);
            s.toolTier = Math.min(4, 1 + Math.floor(s.knowledgeTags.length / 2));
          }
        }
      }
    }

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.lastStepMs = now - t0;
    return {
      activeHighNpcs: highCount,
      activeMediumNpcs: medCount,
      totalWorldPopulation: this.settlements.reduce((acc, s) => acc + s.population, 0),
      lastStepMs: this.lastStepMs,
    };
  }

  private stepHighNpc(
    npc: SimNpcRecord,
    dt: number,
    playerPos: { x: number; y: number; z: number },
    env: { weather: WeatherType; season: SeasonType; timeOfDay: number; dayCount: number }
  ): void {
    npc.hunger = Math.min(1, npc.hunger + dt * 0.0008);
    npc.thirst = Math.min(1, npc.thirst + dt * 0.001);
    npc.cognition.energy = Math.max(0.2, Math.min(1, npc.cognition.energy + (env.weather === 'clear' ? -0.002 : -0.004) * dt));
    npc.warmth =
      env.weather === 'storm' || env.season === 'winter'
        ? Math.max(0.32, npc.warmth - dt * 0.003)
        : Math.min(1, npc.warmth + dt * 0.006);

    if (env.weather === 'storm') {
      recordNpcMemory(npc.cognition, {
        day: env.dayCount,
        kind: 'weather',
        summary: 'Took cover as a mountain storm swept the basin',
        emotionalImpact: -0.25,
      });
    }

    const dPlayer = Math.hypot(npc.position.x - playerPos.x, npc.position.z - playerPos.z);
    npc.cognition.goal = evaluateUtilityGoal({
      cognition: npc.cognition,
      hunger: npc.hunger,
      thirst: npc.thirst,
      warmth: npc.warmth,
      nearPlayer: dPlayer < 4.8,
      weather: env.weather,
      season: env.season,
      timeOfDay: env.timeOfDay,
    });

    if (dPlayer < 4.8) {
      npc.currentAction = 'conversing';
      npc.heading = Math.atan2(playerPos.x - npc.position.x, playerPos.z - npc.position.z);
      npc.velocity.x = 0;
      npc.velocity.z = 0;
      return;
    }

    const phase = this.simSeconds * 0.22 + (npc.id.charCodeAt(4) || 0) * 1.3;
    const tx = npc.homeX + Math.cos(phase) * npc.patrolRadius;
    const tz = npc.homeZ + Math.sin(phase * 0.85) * npc.patrolRadius;
    const dx = tx - npc.position.x;
    const dz = tz - npc.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.35) {
      const speed = 1.25;
      npc.velocity.x = (dx / dist) * speed;
      npc.velocity.z = (dz / dist) * speed;
      npc.position.x += npc.velocity.x * dt;
      npc.position.z += npc.velocity.z * dt;
      npc.heading = Math.atan2(npc.velocity.x, npc.velocity.z);
      npc.position.y = Math.max(
        this.terrain.getWaterLevel() + 0.05,
        this.terrain.groundHeightAt(npc.position.x, npc.position.z)
      );
      npc.currentAction = npc.cognition.goal;
    } else {
      npc.velocity.x = 0;
      npc.velocity.z = 0;
      npc.currentAction = npc.cognition.goal;
    }
  }

  public exportSnapshot(
    seed: number,
    env: { timeOfDay: number; dayCount: number; season: SeasonType; weather: WeatherType }
  ): WorldSimulationSnapshot {
    return {
      schemaVersion: 3,
      seed,
      rngState: this.rng.getState(),
      simSeconds: this.simSeconds,
      timeOfDay: env.timeOfDay,
      dayCount: env.dayCount,
      season: env.season,
      weather: env.weather,
      npcs: this.npcs.map((n) => ({
        ...n,
        position: { ...n.position },
        velocity: { ...n.velocity },
        cognition: {
          ...n.cognition,
          personality: { ...n.cognition.personality },
          relationships: { ...n.cognition.relationships },
          memories: n.cognition.memories.map((m) => ({ ...m })),
          knowledge: [...n.cognition.knowledge],
        },
      })),
      settlements: this.settlements.map((s) => ({ ...s, knowledgeTags: [...s.knowledgeTags] })),
      ecosystem: { ...this.ecosystem },
      chunkDeltas: Object.fromEntries(
        Array.from(this.chunkDeltas.entries()).map(([k, v]) => [k, { ...v, harvestedNodeIds: [...v.harvestedNodeIds] }])
      ),
    };
  }

  public importSnapshot(snap: WorldSimulationSnapshot): void {
    this.rng.setState(snap.rngState);
    this.simSeconds = snap.simSeconds;
    if (snap.ecosystem) {
      this.ecosystem = { ...snap.ecosystem };
    }
    if (Array.isArray(snap.npcs) && snap.npcs.length > 0) {
      this.npcs = snap.npcs.map((n) => {
        const fallback = this.npcs.find((x) => x.id === n.id)?.cognition;
        return {
          ...n,
          position: { ...n.position },
          velocity: { ...n.velocity },
          cognition: n.cognition
            ? {
                ...n.cognition,
                personality: { ...n.cognition.personality },
                relationships: { ...n.cognition.relationships },
                memories: (n.cognition.memories ?? []).map((m) => ({ ...m })),
                knowledge: [...(n.cognition.knowledge ?? [])],
              }
            : (fallback ?? {
                ageYears: 30,
                lifeStage: 'adult',
                personality: { curiosity: 0.6, caution: 0.6, sociability: 0.6, industriousness: 0.6 },
                mood: 0.2,
                energy: 0.85,
                goal: 'tend_hearth',
                relationships: {},
                memories: [],
                knowledge: ['fire_tending'],
                experiencePoints: 0,
              }),
        };
      });
    }
    if (Array.isArray(snap.settlements) && snap.settlements.length > 0) {
      this.settlements = snap.settlements.map((s) => ({
        ...s,
        toolTier: s.toolTier ?? 1,
        shelterCount: s.shelterCount ?? 2,
        culturalPractice: s.culturalPractice ?? 'Frontier Survival',
        knowledgeTags: [...(s.knowledgeTags ?? ['fire_tending'])],
        tradeSurplus: s.tradeSurplus ?? 0.4,
      }));
    }
    this.chunkDeltas = new Map(Object.entries(snap.chunkDeltas ?? {}));
  }
}
