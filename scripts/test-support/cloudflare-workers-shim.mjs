// Node stand-in for the Workers runtime module "cloudflare:workers", used only when tests bundle
// worker/index.ts with esbuild (alias). The real class comes from workerd at deploy time.
export class WorkerEntrypoint {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
}
