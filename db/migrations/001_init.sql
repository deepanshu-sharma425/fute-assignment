-- Project Change Desk: initial schema.
-- Every tenant table carries org_id. Composite foreign keys (org_id, x_id) make it
-- impossible for a row in one organisation to point at a row in another.

CREATE TABLE organisations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             text NOT NULL UNIQUE,
  name             text NOT NULL,
  accent_color     text NOT NULL CHECK (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  departments      text[] NOT NULL CHECK (cardinality(departments) > 0),
  -- approval setting: when must a reviewer write a comment?
  comment_required text NOT NULL DEFAULT 'on_reject' CHECK (comment_required IN ('on_reject', 'always')),
  ai_daily_limit   int  NOT NULL DEFAULT 50 CHECK (ai_daily_limit >= 0),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organisations(id),
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  name          text NOT NULL,
  role          text NOT NULL CHECK (role IN ('designer', 'reviewer', 'viewer')),
  department    text NOT NULL,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,           -- sha256 of the cookie; a DB leak exposes no usable token
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE login_failures (
  email text NOT NULL,
  at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_failures_email_at ON login_failures (email, at);

CREATE TABLE projects (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organisations(id),
  code         text NOT NULL,
  name         text NOT NULL,
  -- layout hints for the illustrative 3D model; not taken from any brief
  model_config jsonb NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (org_id, code)
);

CREATE TABLE document_versions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL,
  project_id   uuid NOT NULL,
  version_no   int  NOT NULL CHECK (version_no > 0),
  filename     text NOT NULL,
  mime_type    text NOT NULL CHECK (mime_type IN ('text/plain', 'application/pdf')),
  original     bytea NOT NULL,           -- the exact uploaded bytes
  text_content text NOT NULL,            -- what was extracted and compared
  sha256       text NOT NULL,
  uploaded_by  uuid NOT NULL,
  uploaded_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (project_id, version_no),
  FOREIGN KEY (org_id, project_id)  REFERENCES projects (org_id, id),
  FOREIGN KEY (org_id, uploaded_by) REFERENCES users (org_id, id)
);

-- One comparison per uploaded revision. It is created with the upload, so an AI failure
-- can never lose the revision: the row simply stays retryable.
CREATE TABLE comparisons (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL,
  project_id      uuid NOT NULL,
  from_version_id uuid NOT NULL,
  to_version_id   uuid NOT NULL UNIQUE,
  status          text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'analysing', 'failed', 'ready')),
  attempts        int  NOT NULL DEFAULT 0,
  started_at      timestamptz,
  error_code      text,
  error_message   text,
  provider        text,                  -- 'openai', 'groq' or 'offline'; always shown to the reviewer
  model           text,
  warnings        text[] NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id)      REFERENCES projects (org_id, id),
  FOREIGN KEY (org_id, from_version_id) REFERENCES document_versions (org_id, id),
  FOREIGN KEY (org_id, to_version_id)   REFERENCES document_versions (org_id, id)
);

CREATE TABLE changes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL,
  comparison_id     uuid NOT NULL,
  position          int  NOT NULL,
  field             text NOT NULL,
  field_key         text NOT NULL,       -- matches project_facts.field_key
  old_value         text,
  new_value         text,
  old_evidence      text,
  new_evidence      text,
  evidence_verified boolean NOT NULL,    -- set by our code, never by the AI
  evidence_problem  text,
  status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'superseded')),
  UNIQUE (org_id, id),
  CHECK (old_value IS NOT NULL OR new_value IS NOT NULL),
  FOREIGN KEY (org_id, comparison_id) REFERENCES comparisons (org_id, id)
);
CREATE INDEX changes_comparison ON changes (comparison_id);
CREATE INDEX changes_org_status ON changes (org_id, status);

CREATE TABLE change_impacts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL,
  change_id        uuid NOT NULL,
  department       text NOT NULL,
  impact           text NOT NULL,
  certainty        text NOT NULL CHECK (certainty IN ('stated', 'inferred', 'uncertain')),
  suggested_action text NOT NULL,
  UNIQUE (change_id, department),
  FOREIGN KEY (org_id, change_id) REFERENCES changes (org_id, id) ON DELETE CASCADE
);

CREATE TABLE decisions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL,
  change_id   uuid NOT NULL UNIQUE,
  reviewer_id uuid NOT NULL,
  decision    text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  comment     text,
  decided_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, change_id)   REFERENCES changes (org_id, id),
  FOREIGN KEY (org_id, reviewer_id) REFERENCES users (org_id, id)
);

-- The approved, current state of each project: one row per brief field.
CREATE TABLE project_facts (
  org_id     uuid NOT NULL,
  project_id uuid NOT NULL,
  field_key  text NOT NULL,
  label      text NOT NULL,
  value      text NOT NULL,
  change_id  uuid,                       -- NULL means it came from the version 1 baseline
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, field_key),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id),
  FOREIGN KEY (org_id, change_id)  REFERENCES changes (org_id, id)
);

CREATE TABLE alerts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL,
  impact_id  uuid NOT NULL UNIQUE REFERENCES change_impacts (id),
  change_id  uuid NOT NULL,
  department text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, change_id) REFERENCES changes (org_id, id)
);
CREATE INDEX alerts_org_department ON alerts (org_id, department, created_at DESC);

CREATE TABLE alert_reads (
  org_id   uuid NOT NULL,
  alert_id uuid NOT NULL,
  user_id  uuid NOT NULL,
  read_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (alert_id, user_id),
  FOREIGN KEY (org_id, alert_id) REFERENCES alerts (org_id, id),
  FOREIGN KEY (org_id, user_id)  REFERENCES users (org_id, id)
);

-- One row per AI attempt, successful or not: drives the daily limit and the cost figures.
CREATE TABLE ai_calls (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL,
  comparison_id uuid NOT NULL,
  provider      text NOT NULL,
  model         text NOT NULL,
  outcome       text NOT NULL DEFAULT 'started',
  input_tokens  int,
  output_tokens int,
  cost_usd      numeric(12, 6),
  latency_ms    int,
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, comparison_id) REFERENCES comparisons (org_id, id)
);
CREATE INDEX ai_calls_org_day ON ai_calls (org_id, created_at);

-- Approval guard ------------------------------------------------------------------------
-- Even buggy application code cannot approve a change without a matching decision row
-- written by a reviewer, and cannot approve a change whose evidence failed verification.
CREATE FUNCTION guard_change_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' THEN
      RAISE EXCEPTION 'a change must start as pending';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'change % is already %', OLD.id, OLD.status;
  END IF;
  IF NEW.status IN ('approved', 'rejected') AND NOT EXISTS (
    SELECT 1 FROM decisions d JOIN users u ON u.id = d.reviewer_id
    WHERE d.change_id = NEW.id AND d.decision = NEW.status AND u.role = 'reviewer'
  ) THEN
    RAISE EXCEPTION 'change % needs a reviewer decision', NEW.id;
  END IF;
  IF NEW.status = 'approved' AND NOT NEW.evidence_verified THEN
    RAISE EXCEPTION 'change % has unverified evidence', NEW.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER changes_guard BEFORE INSERT OR UPDATE ON changes
  FOR EACH ROW EXECUTE FUNCTION guard_change_status();

-- Row-level security ----------------------------------------------------------------------
-- Requests run as pcd_app with app.org_id set for the transaction (see lib/db.ts).
-- A query that forgets its org filter returns nothing from other organisations.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pcd_app') THEN
    CREATE ROLE pcd_app NOLOGIN;
  END IF;
  EXECUTE format('GRANT pcd_app TO %I', current_user);
END $$;
GRANT USAGE ON SCHEMA public TO pcd_app;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['users', 'projects', 'document_versions', 'comparisons', 'changes',
    'change_impacts', 'decisions', 'project_facts', 'alerts', 'alert_reads', 'ai_calls'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY own_org ON %I TO pcd_app
      USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
      WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid)$p$, t);
  END LOOP;
END $$;
ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_org ON organisations TO pcd_app
  USING (id = nullif(current_setting('app.org_id', true), '')::uuid);

-- Least privilege: document versions and decisions are insert-only for the application.
GRANT SELECT ON organisations, projects TO pcd_app;
GRANT SELECT (id, org_id, email, name, role, department) ON users TO pcd_app;
GRANT SELECT, INSERT ON document_versions, decisions, alerts, alert_reads, change_impacts TO pcd_app;
GRANT SELECT, INSERT, UPDATE ON comparisons, ai_calls TO pcd_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON changes, project_facts TO pcd_app;
GRANT DELETE ON change_impacts TO pcd_app;
