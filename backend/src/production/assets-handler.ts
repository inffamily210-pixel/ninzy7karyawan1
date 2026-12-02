import { query } from '../db';
import { getImageProvider, getVideoProvider } from '../media';
import { sniffMime } from '../media/sniff';
import { HandlerContext, registerHandler } from '../orchestrator/handlers';
import { getObjectBytes } from '../storage';
import { mapLimit } from '../util/pool';
import { composeReferencePrompt, composeScenePrompt, referenceHash, StyleGuide } from './storyboard';
import { assertBudget, saveAsset } from './store';

type Ref = { id: string; storage_key: string };

registerHandler('assets', async (ctx: HandlerContext) => {
  const sbId = (ctx.inputs.storyboard as any)?.storyboard_id;
  if (!sbId) throw new Error('Storyboard output is missing; cannot generate assets');
  const [sb] = await query('SELECT style_guide FROM storyboards WHERE id=$1', [sbId]);
  const scenes = await query('SELECT * FROM scenes WHERE storyboard_id=$1 ORDER BY idx', [sbId]);
  const sg = sb.style_guide as StyleGuide;
  const pid = ctx.project.id as string;
  const aspect = ctx.project.aspect_ratio;
  const img = getImageProvider();
  const vid = getVideoProvider();

  // 1) Visual consistency: one approved reference per character/environment, reused until its description or the style changes.
  const refs = new Map<string, Ref>();
  const entities = [...sg.characters.map(e => ({ type: 'character' as const, ...e })), ...sg.environments.map(e => ({ type: 'environment' as const, ...e }))];
  for (const e of entities) {
    const hash = referenceHash(sg, e);
    const [ex] = await query<Ref>(`SELECT id,storage_key FROM visual_assets WHERE project_id=$1 AND is_reference AND approved AND name=$2 AND content_hash=$3 ORDER BY version DESC LIMIT 1`, [pid, e.name, hash]);
    if (ex) { refs.set(e.name.toLowerCase(), ex); continue; }
    await assertBudget(pid);
    const [{ v }] = await query<{ v: number }>('SELECT COALESCE(max(version),0)+1 AS v FROM visual_assets WHERE project_id=$1 AND is_reference AND name=$2', [pid, e.name]);
    const prompt = composeReferencePrompt(sg, e.type, e);
    const media = await img.generate({ prompt, aspectRatio: '1:1' });
    const saved = await saveAsset({ projectId: pid, kind: `${e.type}_reference`, isReference: true, name: e.name, version: v, prompt, hash, provider: img.name, model: img.model, media });
    refs.set(e.name.toLowerCase(), { id: saved.id, storage_key: saved.storage_key });
    await ctx.log('info', `Generated ${e.type} reference "${e.name}" v${v}`);
  }

  // 2) Scenes. Existing approved assets are skipped, so a retry resumes instead of paying twice.
  const results = await mapLimit(scenes, 2, async s => {
    let image: Ref | undefined = (await query<Ref>(`SELECT id,storage_key FROM visual_assets WHERE scene_id=$1 AND kind='scene_image' AND approved LIMIT 1`, [s.id]))[0];
    if (!image) {
      await assertBudget(pid);
      const used = [...s.characters, ...(s.environment ? [s.environment] : [])].map((n: string) => refs.get(n.toLowerCase())).filter(Boolean).slice(0, 3) as Ref[];
      const references = img.supportsReferences
        ? await Promise.all(used.map(async u => { const bytes = await getObjectBytes(u.storage_key); return { bytes, mime: sniffMime(bytes) ?? 'image/png' }; }))
        : undefined;
      const prompt = composeScenePrompt(sg, s);
      const media = await img.generate({ prompt, aspectRatio: aspect, references });
      image = await saveAsset({ projectId: pid, sceneId: s.id, kind: 'scene_image', prompt, provider: img.name, model: img.model, media, meta: { reference_ids: used.map(u => u.id), scene_index: s.idx } });
      await ctx.log('info', `Scene ${s.idx}: image generated`);
    }
    let clipId: string | null = null;
    if (vid) {
      const [clip] = await query<{ id: string }>(`SELECT id FROM visual_assets WHERE scene_id=$1 AND kind='scene_clip' AND approved LIMIT 1`, [s.id]);
      clipId = clip?.id ?? null;
      if (!clip) {
        await assertBudget(pid);
        const bytes = await getObjectBytes(image.storage_key);
        const prompt = `${s.visual_prompt}. Camera: ${s.camera}`;
        const media = await vid.generate({ prompt, image: { bytes, mime: sniffMime(bytes) ?? 'image/png' }, durationSec: Math.min(10, Math.max(2, Math.ceil(s.planned_duration_ms / 1000))), aspectRatio: aspect });
        const saved = await saveAsset({ projectId: pid, sceneId: s.id, kind: 'scene_clip', prompt, provider: vid.name, model: vid.model, media, meta: { source_image_id: image.id, scene_index: s.idx } });
        clipId = saved.id;
        await ctx.log('info', `Scene ${s.idx}: video clip generated`);
      }
    }
    return { scene_id: s.id as string, index: s.idx as number, image_asset_id: image.id, clip_asset_id: clipId };
  });

  return {
    storyboard_id: sbId, image_provider: `${img.name}/${img.model}`, video_provider: vid ? `${vid.name}/${vid.model}` : null,
    motion: vid ? 'ai_video' : 'remotion_camera', // no AI video configured: Phase 6 animates the stills with the storyboard camera moves
    references: [...refs.entries()].map(([name, r]) => ({ name, asset_id: r.id })), scenes: results,
  };
});
