// Bounded evolutionary search over prompt variants + AutoML-style pipeline ranking. No network here: scoring is injected (scoreFn).
function mutatePromptText(text, rng) {
  const mutations = [
    (s) => `${s}\n\nConstraint: Ground every factual claim in the provided notes and use [[wikilinks]] where a matching note exists.`,
    (s) => `${s}\n\nOutput Format: Lead with a concise summary, then list concrete next steps and open questions.`,
    (s) => `${s}\n\nSelf-Check: Explicitly flag assumptions or missing vault context before concluding.`,
    (s) => s.replace(/\s+/g, " ").trim(),
  ];
  const fn = mutations[Math.floor(rng() * mutations.length)];
  return fn(text);
}

function crossoverPrompts(parentA, parentB, rng) {
  const partsA = String(parentA.prompt || "").split(/\n+/).filter(Boolean);
  const partsB = String(parentB.prompt || "").split(/\n+/).filter(Boolean);
  const cutA = Math.max(1, Math.floor(partsA.length * (0.4 + rng() * 0.4)));
  const cutB = Math.floor(partsB.length * rng());
  const combined = [...partsA.slice(0, cutA), ...partsB.slice(cutB)];
  return combined.join("\n\n");
}

// Bounded generations (1..5 generations, population 2..8) with elitism, crossover and mutation.
export async function evolveVariants({
  seedVariants,
  scoreFn,
  generations = 2,
  populationSize = 4,
  rng = Math.random,
}) {
  const safeGens = Math.max(1, Math.min(5, Number(generations) || 2));
  const safePop = Math.max(2, Math.min(8, Number(populationSize) || 4));

  let population = seedVariants.slice(0, safePop).map((v, idx) => ({
    id: v.id || `gen0_v${idx + 1}`,
    prompt: v.prompt,
    hops: v.hops ?? 1,
    effort: v.effort || "medium",
    parents: [],
    fitness: 0,
  }));

  while (population.length < safePop) {
    const base = population[population.length % Math.max(1, seedVariants.length)];
    population.push({
      id: `gen0_mut_${population.length + 1}`,
      prompt: mutatePromptText(base.prompt, rng),
      hops: base.hops,
      effort: base.effort,
      parents: [base.id],
      fitness: 0,
    });
  }

  const history = [];

  for (let gen = 0; gen < safeGens; gen++) {
    for (const ind of population) {
      ind.fitness = Number(Math.max(0, Math.min(1, Number(await scoreFn(ind)) || 0)).toFixed(4));
    }
    population.sort((a, b) => b.fitness - a.fitness);

    history.push({
      generation: gen,
      bestId: population[0].id,
      bestFitness: population[0].fitness,
      candidates: population.map((p) => ({ id: p.id, fitness: p.fitness, parents: p.parents })),
    });

    if (gen === safeGens - 1) break;

    // Elitism: keep top 2
    const nextGen = [
      { ...population[0], id: `gen${gen + 1}_elite1`, parents: [population[0].id] },
      { ...population[1], id: `gen${gen + 1}_elite2`, parents: [population[1].id] },
    ];

    while (nextGen.length < safePop) {
      const p1 = population[Math.floor(rng() * Math.min(3, population.length))];
      const p2 = population[Math.floor(rng() * Math.min(3, population.length))];
      const childPrompt = mutatePromptText(crossoverPrompts(p1, p2, rng), rng);
      nextGen.push({
        id: `gen${gen + 1}_child${nextGen.length + 1}`,
        prompt: childPrompt,
        hops: p1.hops,
        effort: p1.effort,
        parents: [p1.id, p2.id],
        fitness: 0,
      });
    }
    population = nextGen;
  }

  return {
    best: population[0],
    ranked: population,
    history,
  };
}

// AutoML-style search over candidate (hops, effort, subagents): quality minus normalized cost.
export function searchPipelineConfigs(candidates, costWeight = 0.25) {
  const scored = (candidates || []).map((cfg, idx) => {
    const quality = Number(cfg.qualityScore ?? 0.5);
    const normCost = Number(cfg.normalizedCost ?? 0.5);
    const netScore = Number((quality - costWeight * normCost).toFixed(4));
    return {
      id: cfg.id || `cfg_${idx + 1}`,
      label: cfg.label || `Config ${idx + 1}`,
      hops: cfg.hops ?? 1,
      effort: cfg.effort || "medium",
      subagents: cfg.subagents || [],
      qualityScore: quality,
      normalizedCost: normCost,
      netScore,
    };
  });

  scored.sort((a, b) => b.netScore - a.netScore);
  return {
    best: scored[0] || null,
    candidates: scored,
  };
}
