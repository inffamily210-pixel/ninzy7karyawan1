# AI Digital Employee Studio

## Run locally
```
cp .env.example .env && docker compose up -d
cd backend && npm install && npm run migrate && npm run seed && npm run dev     # API+WS :4000
cd backend && npm run worker                                                     # separate terminal
cd ../remotion && npm install                                                       # Remotion project
cd ../web && cp .env.example .env.local && npm install && npm run dev            # :3000
npm test   # in backend
```

## Done
- Phase 1: infra, 25-table schema, auth (access JWT + rotating refresh tokens)
- Phase 2: 7 seeded employees, versioned prompts (edit/rollback), task state machine, read APIs, web dashboard (login, employees, detail)

- Phase 3: BullMQ orchestrator (dependencies, safe parallelism, retries with backoff, stalled-task reaper, revision loop capped at 2, project cancel), Redis->WebSocket events, projects API, live production page

- Phase 4: provider-agnostic LLM adapter (Anthropic + OpenAI-compatible), Creative Director research (web search, verified sources) and Scriptwriter handlers, ideas/research/scripts APIs, research & script page

- Phase 5: S3/MinIO storage, image + optional video provider adapters (OpenAI, Replicate), Video Director storyboard (style guide, characters, camera moves), visual-consistency engine (verbatim descriptions + versioned reference images), asset generation with resume/budget cap, storyboard & assets page

- Phase 6: TTS adapters (OpenAI, ElevenLabs; English + Indonesian; speed/tone), voice step with REAL audio durations (scene length = measured narration + pause), proportional subtitle cues, pure timeline builder, Remotion project (camera moves, transitions, animated subtitles, title, progress bar) and a render step that outputs a playable MP4 with voiceover, video preview page

### AI provider
Set `ANTHROPIC_API_KEY` in `.env` (costs money; web search must be enabled for your Anthropic org). Any OpenAI-compatible API also works (`LLM_PROVIDER=openai-compatible`, plus `LLM_MODEL_OVERRIDE`), but it has no web search so research is flagged UNVERIFIED.

### Testing the workflow without AI providers
`DRY_RUN=true npm run worker` stubs every step; `DRY_RUN=missing` keeps the real research/script handlers and stubs only steps not built yet (labelled STUB, nothing is generated). Add `DRY_RUN_FAIL=voice` to see retries and blocking.
Without DRY_RUN, steps without a handler fail with "No handler registered" until Phases 5-8: failures are never faked.

## Roadmap
7 FFmpeg · 8 QC ·
9 TikTok · 10 Android + approvals · 11 Analytics/notifications · 12 Deploy

## Phase 5 notes
- Image providers: `IMAGE_PROVIDER=openai` (needs `OPENAI_API_KEY` and access to the image model) or `replicate` (official `owner/name` model). Video clips are optional (`VIDEO_PROVIDER=replicate`); input field names differ per model, so check yours. Without video, stills get Remotion camera moves in Phase 6.
- Every asset stores its prompt, provider/model and a licence statement; bytes are validated by magic number before storing.
- Retrying the assets step skips what already exists. `MAX_ASSETS_PER_PROJECT` caps spend.

## Phase 6 notes
- Install both `remotion/` and `backend/` dependencies; `remotion`, `@remotion/bundler` and `@remotion/renderer` must be the SAME version (pin them after the first install).
- First render downloads headless Chromium. On Linux/Docker install its system libraries (nss, atk, etc.) and a font package so subtitles render.
- Render time scales with duration, resolution and fps; the render step has a 45 min timeout and a heartbeat. `MAX_RENDER_RESOLUTION` refuses projects above what the server can handle.
- Subtitle timing is proportional to the real audio length, not forced alignment. Phase 7 adds FFmpeg (loudness normalisation, final encode); music mixing needs a licensed track and is not generated.
- Preview the composition visually: `cd remotion && npm run studio`.
