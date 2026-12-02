import { config } from '../config';
import { KINDS } from './pipeline';
import { getHandler, registerHandler } from './handlers';

/** Workflow-testing stubs. Output is explicitly labelled; no AI provider is called. */
export function registerDryRun(mode: 'true' | 'missing' = 'true') {
  for (const kind of KINDS) {
    if (mode === 'missing' && getHandler(kind)) continue; // keep real handlers
    registerHandler(kind, async ctx => {
      await new Promise(r => setTimeout(r, 800));
      if (config.DRY_RUN_FAIL === kind) throw new Error(`Injected failure for "${kind}" (DRY_RUN_FAIL)`);
      await ctx.log('warn', `DRY RUN: "${kind}" produced a stub output, nothing was generated`);
      if (kind === 'qc') return { dry_run: true, passed: true, revision_required: false, notes: 'STUB - not a real quality review' };
      return { dry_run: true, kind, note: 'STUB output, no provider called', received: Object.keys(ctx.inputs) };
    });
  }
}
