// Meta-learning, self-play reward tracking and continual replay guard. Pure, deterministic logic; persistence lives in loops.js (_meta/*.json).
const EFFORT_ORDER = ["low", "medium", "high", "max"];

export function createMetaStore(initial = {}) {
  return {
    version: 1,
    episodes: Array.isArray(initial.episodes) ? initial.episodes.slice(-500) : [],
    anchors: Array.isArray(initial.anchors) ? initial.anchors : [],
  };
}

// Bounded [0, 1] reward for a self-play / Arena / task episode.
export function computeEpisodeReward({
  judgeScore = 0.5,
  markerMissing = false,
  brokenLinksCount = 0,
  userAccepted = null,
  latencyMs = 0,
  budgetMs = 30000,
}) {
  let score = Math.max(0, Math.min(1, Number(judgeScore) || 0));
  if (markerMissing) score -= 0.25;
  if (brokenLinksCount > 0) score -= Math.min(0.2, brokenLinksCount * 0.05);
  if (userAccepted === true) score += 0.1;
  if (userAccepted === false) score -= 0.2;

  const latencyRatio = budgetMs > 0 ? Math.max(0, latencyMs / budgetMs) : 0;
  const speedBonus = latencyRatio < 0.5 ? 0.05 : latencyRatio > 1.5 ? -0.05 : 0;

  return Number(Math.max(0, Math.min(1, score + speedBonus)).toFixed(4));
}

export function recordEpisode(store, episode) {
  const reward = computeEpisodeReward(episode);
  const entry = {
    id: episode.id || `ep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    taskCategory: episode.taskCategory || "general",
    difficulty: episode.difficulty || "medium",
    effort: EFFORT_ORDER.includes(episode.effort) ? episode.effort : "medium",
    provider: episode.provider || "ollama",
    model: episode.model || "default",
    subagents: Array.isArray(episode.subagents) ? episode.subagents : [],
    rounds: Number(episode.rounds || 1),
    reward,
    markerMissing: Boolean(episode.markerMissing),
    roundMs: Array.isArray(episode.roundMs) ? episode.roundMs.slice(0, 40).map(x => Math.max(0, Math.min(3600000, Math.round(+x) || 0))) : null,
    judgeScore: Number.isFinite(+episode.judgeScore) && episode.judgeScore !== null ? Math.max(0, Math.min(1, +episode.judgeScore)) : null,
    latencyMs: Number.isFinite(+episode.latencyMs) && +episode.latencyMs > 0 ? Math.min(3600000, Math.round(+episode.latencyMs)) : null,
    userAccepted: episode.userAccepted ?? null,
  };
  store.episodes.push(entry);
  if (store.episodes.length > 500) {
    store.episodes = store.episodes.slice(-500);
  }
  return entry;
}

// Recommendation from past (taskCategory, difficulty) rewards. A suggestion only: the user can always override.
export function recommendFromMeta(store, { taskCategory, difficulty, fallbackEffort = "medium" }) {
  const matches = store.episodes.filter(
    (e) => e.taskCategory === taskCategory && (!difficulty || e.difficulty === difficulty)
  );
  if (matches.length === 0) {
    return {
      recommendedEffort: fallbackEffort,
      recommendedProvider: null,
      recommendedModel: null,
      confidence: 0,
      sampleCount: 0,
      reason: "No prior episodes for this task/difficulty; using default routing.",
    };
  }

  const byKey = new Map();
  for (const ep of matches) {
    const key = `${ep.effort}::${ep.provider}::${ep.model}`;
    const curr = byKey.get(key) || { sum: 0, count: 0, effort: ep.effort, provider: ep.provider, model: ep.model };
    curr.sum += ep.reward;
    curr.count += 1;
    byKey.set(key, curr);
  }

  let best = null;
  for (const item of byKey.values()) {
    const avg = item.sum / item.count;
    if (!best || avg > best.avg || (avg === best.avg && item.count > best.count)) {
      best = { ...item, avg };
    }
  }

  return {
    recommendedEffort: best.effort,
    recommendedProvider: best.provider,
    recommendedModel: best.model,
    confidence: Number(Math.min(0.95, 0.35 + best.count * 0.12).toFixed(2)),
    sampleCount: matches.length,
    avgReward: Number(best.avg.toFixed(3)),
    reason: `Avg reward ${best.avg.toFixed(2)} across ${best.count} matching run(s) (${best.provider}/${best.model} @ ${best.effort}).`,
  };
}

// Continual-learning replay check: verifies the current state against anchor items.
export function runContinualReplayCheck(anchors, evaluateFn) {
  const list = Array.isArray(anchors) ? anchors : [];
  const results = list.map((anchor) => {
    const passed = Boolean(evaluateFn(anchor));
    return {
      anchorId: anchor.id,
      title: anchor.title || anchor.id,
      passed,
    };
  });
  const total = results.length;
  const passedCount = results.filter((r) => r.passed).length;
  const retentionRate = total > 0 ? Number((passedCount / total).toFixed(3)) : 1;

  return {
    total,
    passedCount,
    retentionRate,
    regressed: retentionRate < 0.85,
    results,
  };
}
