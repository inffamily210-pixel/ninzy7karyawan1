CREATE EXTENSION IF NOT EXISTS citext;
DO $$ BEGIN
  CREATE TYPE task_status AS ENUM ('PENDING','ASSIGNED','RUNNING','WAITING','COMPLETED','FAILED','REVISION_REQUIRED','CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email citext UNIQUE NOT NULL, name text NOT NULL,
  password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  refresh_hash text UNIQUE NOT NULL, user_agent text, expires_at timestamptz NOT NULL,
  revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id);

CREATE TABLE IF NOT EXISTS ai_employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text UNIQUE NOT NULL, name text NOT NULL, avatar_url text,
  department text NOT NULL, job_description text NOT NULL, personality text, model text NOT NULL,
  status text NOT NULL DEFAULT 'IDLE', metrics jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS employee_prompts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid NOT NULL REFERENCES ai_employees ON DELETE CASCADE,
  version int NOT NULL, system_prompt text NOT NULL, is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (employee_id, version));

CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  topic text NOT NULL, language text NOT NULL DEFAULT 'en', genre text, visual_style text, narrator_voice text,
  music_pref text, platform text NOT NULL DEFAULT 'tiktok', aspect_ratio text NOT NULL DEFAULT '9:16',
  resolution text NOT NULL DEFAULT '1080p', fps int NOT NULL DEFAULT 30, duration_sec int NOT NULL DEFAULT 30,
  status text NOT NULL DEFAULT 'DRAFT', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);

CREATE TABLE IF NOT EXISTS workflow_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  queue_job_id text, kind text NOT NULL, status task_status NOT NULL DEFAULT 'PENDING',
  attempts int NOT NULL DEFAULT 0, error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS employee_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid NOT NULL REFERENCES ai_employees,
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE, workflow_job_id uuid REFERENCES workflow_jobs,
  depends_on uuid[] NOT NULL DEFAULT '{}', kind text NOT NULL, status task_status NOT NULL DEFAULT 'PENDING',
  input jsonb, output jsonb, error text, attempts int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_tasks_proj_status ON employee_tasks(project_id, status);
CREATE TABLE IF NOT EXISTS employee_logs (
  id bigserial PRIMARY KEY, employee_id uuid NOT NULL REFERENCES ai_employees, task_id uuid REFERENCES employee_tasks,
  level text NOT NULL, message text NOT NULL, meta jsonb, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS content_ideas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  title text NOT NULL, concept text, target_audience text, score numeric, selected boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS research_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  body jsonb NOT NULL, sources jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS scripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  version int NOT NULL, hook text, narration text, dialogue jsonb, cta text, est_duration_sec numeric,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (project_id, version));
CREATE TABLE IF NOT EXISTS storyboards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  script_id uuid NOT NULL REFERENCES scripts, version int NOT NULL, style_guide jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS scenes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), storyboard_id uuid NOT NULL REFERENCES storyboards ON DELETE CASCADE,
  idx int NOT NULL, description text, visual_prompt text, camera text, audio_instructions text, subtitle_text text,
  planned_duration_ms int, actual_duration_ms int, UNIQUE (storyboard_id, idx));

CREATE TABLE IF NOT EXISTS visual_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  scene_id uuid REFERENCES scenes, kind text NOT NULL, is_reference boolean NOT NULL DEFAULT false, version int NOT NULL DEFAULT 1,
  provider text, storage_key text NOT NULL, license text NOT NULL, meta jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS audio_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  scene_id uuid REFERENCES scenes, kind text NOT NULL, provider text, storage_key text NOT NULL, duration_ms int,
  license text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS video_renders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  version int NOT NULL, status task_status NOT NULL DEFAULT 'PENDING', storage_key text, thumbnail_key text,
  width int, height int, fps int, duration_ms int, error text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (project_id, version));
CREATE TABLE IF NOT EXISTS quality_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), render_id uuid NOT NULL REFERENCES video_renders ON DELETE CASCADE,
  technical_checks jsonb NOT NULL, ai_review jsonb, passed boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS social_metadata (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  version int NOT NULL, title text, caption text, hashtags text[] NOT NULL DEFAULT '{}', suggested_time timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (project_id, version));

CREATE TABLE IF NOT EXISTS platform_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  platform text NOT NULL, external_id text NOT NULL, display_name text, scopes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (platform, external_id));
CREATE TABLE IF NOT EXISTS oauth_tokens (
  account_id uuid PRIMARY KEY REFERENCES platform_accounts ON DELETE CASCADE,
  access_token_enc text NOT NULL, refresh_token_enc text, expires_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS publishing_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users, project_id uuid NOT NULL REFERENCES projects,
  render_id uuid NOT NULL REFERENCES video_renders, metadata_id uuid NOT NULL REFERENCES social_metadata,
  approved_at timestamptz NOT NULL DEFAULT now(), invalidated_at timestamptz, invalidated_reason text);
CREATE TABLE IF NOT EXISTS publishing_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), approval_id uuid NOT NULL REFERENCES publishing_approvals,
  account_id uuid NOT NULL REFERENCES platform_accounts, mode text NOT NULL, status task_status NOT NULL DEFAULT 'PENDING',
  external_post_id text, post_url text, error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS publishing_history (
  id bigserial PRIMARY KEY, job_id uuid NOT NULL REFERENCES publishing_jobs, event text NOT NULL, detail jsonb, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  type text NOT NULL, title text NOT NULL, body text, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read_at);
CREATE TABLE IF NOT EXISTS system_logs (
  id bigserial PRIMARY KEY, actor_user_id uuid, action text NOT NULL, entity text, entity_id text, meta jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS one_active_prompt ON employee_prompts(employee_id) WHERE is_active;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS revision_round int NOT NULL DEFAULT 0;
ALTER TABLE scripts ADD COLUMN IF NOT EXISTS concept text;
ALTER TABLE scripts ADD COLUMN IF NOT EXISTS target_audience text;
ALTER TABLE scripts ADD COLUMN IF NOT EXISTS ending text;
ALTER TABLE scripts ADD COLUMN IF NOT EXISTS scene_breakdown jsonb;
CREATE INDEX IF NOT EXISTS idx_ideas_project ON content_ideas(project_id);
CREATE INDEX IF NOT EXISTS idx_reports_project ON research_reports(project_id);
ALTER TABLE scenes ADD COLUMN IF NOT EXISTS lighting text;
ALTER TABLE scenes ADD COLUMN IF NOT EXISTS transition text;
ALTER TABLE scenes ADD COLUMN IF NOT EXISTS camera_move text;
ALTER TABLE scenes ADD COLUMN IF NOT EXISTS characters text[] NOT NULL DEFAULT '{}';
ALTER TABLE scenes ADD COLUMN IF NOT EXISTS environment text;
ALTER TABLE scenes ADD COLUMN IF NOT EXISTS narration_text text;
ALTER TABLE visual_assets ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE visual_assets ADD COLUMN IF NOT EXISTS prompt text;
ALTER TABLE visual_assets ADD COLUMN IF NOT EXISTS content_hash text;
ALTER TABLE visual_assets ADD COLUMN IF NOT EXISTS approved boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS idx_assets_project ON visual_assets(project_id, kind);
CREATE INDEX IF NOT EXISTS idx_assets_scene ON visual_assets(scene_id);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS voice_speed real NOT NULL DEFAULT 1.0;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS voice_tone text;
ALTER TABLE audio_assets ADD COLUMN IF NOT EXISTS content_hash text;
ALTER TABLE audio_assets ADD COLUMN IF NOT EXISTS meta jsonb;
CREATE INDEX IF NOT EXISTS idx_audio_scene ON audio_assets(scene_id);
CREATE INDEX IF NOT EXISTS idx_renders_project ON video_renders(project_id, version);
ALTER TABLE video_renders ADD COLUMN IF NOT EXISTS meta jsonb;
