// Desktop builds ship their files inside the app: drop any service worker/cache left by an older build,
// and reload once when the build id changed so the new UI shows on first launch. sessionStorage guard = never loops.
export async function freshBoot({ desktop, buildId, sw, cachesApi, ls, ss, reload }) {
  if (!desktop) return 'web';
  const regs = sw ? await sw.getRegistrations().catch(() => []) : [];
  await Promise.all(regs.map(r => r.unregister().catch(() => false)));
  if (cachesApi) await Promise.all((await cachesApi.keys().catch(() => [])).map(k => cachesApi.delete(k)));
  const was = ls.getItem('nexus_build_id'); ls.setItem('nexus_build_id', buildId);
  if (was === buildId || ss.getItem('nexus_reloaded') === buildId) return 'current';
  ss.setItem('nexus_reloaded', buildId); reload(); return 'reloaded';
}
