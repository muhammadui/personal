-- Calendar link (R0-5): one private iCalendar feed per user. Only the SHA-256 of the token
-- is stored; the token itself is shown to the user once (docs/security.md "Calendar link").

CREATE TABLE calendar_feeds (
  user_id text PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE calendar_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_feeds FORCE ROW LEVEL SECURITY;

-- Signed-in user: create, replace, revoke and read their own link (same rule as every user table).
CREATE POLICY calendar_feeds_owner ON calendar_feeds
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));

-- Feed request (no session): it may read only the row whose hash it presents, set per
-- transaction with set_config('app.calendar_token_hash', $1, true). Unset matches nothing.
CREATE POLICY calendar_feeds_by_token ON calendar_feeds FOR SELECT
  USING (token_hash = current_setting('app.calendar_token_hash', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_feeds TO personal_app;
