-- ============================================================================
-- RS Athletics — Datenbankschema, RLS & Seed
-- ----------------------------------------------------------------------------
-- Im Supabase SQL-Editor komplett einfügen und ausführen.
-- Idempotent: kann gefahrlos erneut ausgeführt werden.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- TABELLEN
-- ----------------------------------------------------------------------------

-- ATHLETEN
create table if not exists public.athletes (
  id          uuid primary key default gen_random_uuid(),
  code        text unique not null,        -- 6-stelliger Zahlencode
  full_name   text not null,
  position    text,                         -- z.B. "Stürmer" (optional)
  sport       text,                         -- z.B. "Eishockey" (optional)
  birth_date  date,                          -- Geburtsdatum (optional)
  notes       text,                         -- Coach-Notizen / Bewertung
  is_active   boolean default true,
  created_at  timestamptz default now()
);

-- Nachrüstung für bestehende DBs: Geburtsdatum ergänzen (idempotent).
alter table public.athletes add column if not exists birth_date date;

-- Nachrüstung: Health-Reiter (Gewicht/Umfänge/Herz). Coach schaltet ihn je
-- Athlet frei (athletes_write ist coach-only -> Athlet kann sich nicht selbst
-- freischalten). Größe + Geschlecht braucht der Navy-KFA-Rechner.
alter table public.athletes add column if not exists health_enabled boolean not null default false;
alter table public.athletes add column if not exists height_cm numeric;
alter table public.athletes add column if not exists sex text
  check (sex is null or sex in ('m', 'f'));

-- METRIK-KATALOG: definiert, WAS getrackt werden kann
create table if not exists public.metrics (
  id               uuid primary key default gen_random_uuid(),
  key              text unique not null,    -- z.B. "sprint_10m"
  label            text not null,           -- Anzeigename, z.B. "10 m"
  category         text not null,           -- 'sprint' | 'jump' | 'strength' | 'cod' | 'endurance' | 'health' | 'custom'
  unit             text not null,           -- 's' | 'm/s' | 'cm' | 'kg' | 'reps' | ''
  higher_is_better boolean not null,        -- WICHTIG für Trend-Richtung & Farben
  sort_order       int default 0,
  is_custom        boolean default false,
  is_active        boolean not null default true,  -- false = archiviert (ausgeblendet, Daten bleiben)
  created_by       uuid references public.athletes(id) on delete set null,
  created_at       timestamptz default now()
);

-- Nachrüstung für bestehende DBs: Archiv-Flag ergänzen (idempotent).
alter table public.metrics add column if not exists is_active boolean not null default true;

-- MESSWERTE: die eigentliche Zeitreihe
create table if not exists public.measurements (
  id          uuid primary key default gen_random_uuid(),
  athlete_id  uuid not null references public.athletes(id) on delete cascade,
  metric_id   uuid not null references public.metrics(id),
  value       numeric not null,                     -- bei 1RM-Übungen das berechnete 1RM
  reps        int,                                  -- nur 1RM: Wiederholungen der Eingabe
  weight      numeric,                              -- nur 1RM: Last der Eingabe (kg)
  side        text check (side is null or side in ('left', 'right')),  -- nur Richtungswechsel: Seite
  tested_at   date not null default current_date,  -- Testdatum, editierbar
  entered_by  text not null default 'athlete',     -- 'athlete' | 'coach'
  note        text,
  created_at  timestamptz default now()
);

create index if not exists measurements_athlete_metric_date_idx
  on public.measurements (athlete_id, metric_id, tested_at);

-- Nachrüstung für bestehende DBs: 1RM-Herleitung (Last × Wdh.) ergänzen (idempotent).
alter table public.measurements add column if not exists reps int;
alter table public.measurements add column if not exists weight numeric;

-- Nachrüstung: Seite (links/rechts) für Richtungswechsel-Tests (5-0-5, 5-10-5, 90°, 180°).
alter table public.measurements add column if not exists side text
  check (side is null or side in ('left', 'right'));

-- PROFILES: verknüpft Supabase-Auth-User -> Athlet und hält die Rolle.
-- Coach: athlete_id IS NULL, role = 'coach'.
create table if not exists public.profiles (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  athlete_id  uuid references public.athletes(id) on delete cascade,
  role        text not null default 'athlete' check (role in ('athlete', 'coach')),
  created_at  timestamptz default now()
);

create index if not exists profiles_athlete_id_idx on public.profiles (athlete_id);

-- ----------------------------------------------------------------------------
-- HILFSFUNKTIONEN (SECURITY DEFINER -> lesen profiles ohne RLS-Rekursion)
-- ----------------------------------------------------------------------------

create or replace function public.is_coach()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where user_id = auth.uid() and role = 'coach'
  );
$$;

create or replace function public.current_athlete_id()
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select athlete_id from public.profiles
  where user_id = auth.uid()
  limit 1;
$$;

-- ----------------------------------------------------------------------------
-- RECHTE: anon komplett aussperren, authenticated über RLS steuern.
-- (service_role hat bypassrls und ist davon nicht betroffen.)
-- ----------------------------------------------------------------------------

revoke all on table public.athletes    from anon;
revoke all on table public.metrics     from anon;
revoke all on table public.measurements from anon;
revoke all on table public.profiles    from anon;

grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.athletes     to authenticated;
grant select, insert, update, delete on table public.metrics      to authenticated;
grant select, insert, update, delete on table public.measurements to authenticated;
grant select, insert, update, delete on table public.profiles     to authenticated;

revoke all on function public.is_coach()            from public;
revoke all on function public.current_athlete_id()  from public;
grant execute on function public.is_coach()           to authenticated;
grant execute on function public.current_athlete_id() to authenticated;

-- ----------------------------------------------------------------------------
-- ROW LEVEL SECURITY
-- ----------------------------------------------------------------------------

alter table public.athletes     enable row level security;
alter table public.metrics      enable row level security;
alter table public.measurements enable row level security;
alter table public.profiles     enable row level security;

-- ---- ATHLETES -------------------------------------------------------------
drop policy if exists athletes_select on public.athletes;
create policy athletes_select on public.athletes
  for select to authenticated
  using (public.is_coach() or id = public.current_athlete_id());

-- Nur Coach darf Athleten anlegen/ändern/löschen (Anlegen sonst via service_role).
drop policy if exists athletes_write on public.athletes;
create policy athletes_write on public.athletes
  for all to authenticated
  using (public.is_coach())
  with check (public.is_coach());

-- ---- METRICS --------------------------------------------------------------
-- Katalog für alle eingeloggten Nutzer lesbar.
drop policy if exists metrics_select on public.metrics;
create policy metrics_select on public.metrics
  for select to authenticated
  using (true);

-- Schreiben in v1 nur Coach (eigene Übungen von Athleten = späteres Feature).
drop policy if exists metrics_write on public.metrics;
create policy metrics_write on public.metrics
  for all to authenticated
  using (public.is_coach())
  with check (public.is_coach());

-- ---- MEASUREMENTS (der sensible Teil) -------------------------------------
drop policy if exists measurements_select on public.measurements;
create policy measurements_select on public.measurements
  for select to authenticated
  using (public.is_coach() or athlete_id = public.current_athlete_id());

-- Einfügen: Coach für alle (entered_by='coach'); Athlet nur für sich selbst
-- und nur als entered_by='athlete' (kein Spoofing von Coach-Einträgen).
drop policy if exists measurements_insert on public.measurements;
create policy measurements_insert on public.measurements
  for insert to authenticated
  with check (
    public.is_coach()
    or (athlete_id = public.current_athlete_id() and entered_by = 'athlete')
  );

-- Ändern/Löschen: Coach alles; Athlet nur EIGENE, selbst erfasste Werte
-- (entered_by='athlete'). Coach-Einträge sind für den Athleten unantastbar –
-- spiegelt die Insert-Regel und verhindert Manipulation offizieller Tests.
drop policy if exists measurements_update on public.measurements;
create policy measurements_update on public.measurements
  for update to authenticated
  using (
    public.is_coach()
    or (athlete_id = public.current_athlete_id() and entered_by = 'athlete')
  )
  with check (
    public.is_coach()
    or (athlete_id = public.current_athlete_id() and entered_by = 'athlete')
  );

drop policy if exists measurements_delete on public.measurements;
create policy measurements_delete on public.measurements
  for delete to authenticated
  using (
    public.is_coach()
    or (athlete_id = public.current_athlete_id() and entered_by = 'athlete')
  );

-- ---- PROFILES -------------------------------------------------------------
-- Eigenes Profil lesbar (für Rollen-Lookup nach Login); Coach sieht alle.
-- Schreiben passiert ausschließlich via service_role (Server-Routen).
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (user_id = auth.uid() or public.is_coach());

-- ----------------------------------------------------------------------------
-- SEED v1: Sprint + Sprung
-- ----------------------------------------------------------------------------
insert into public.metrics (key, label, category, unit, higher_is_better, sort_order) values
  -- SPRINT
  ('sprint_10m','10 m','sprint','s',false,10),
  ('sprint_20m','20 m','sprint','s',false,20),
  ('sprint_30m','30 m','sprint','s',false,30),
  ('vmax','Max. Geschwindigkeit','sprint','m/s',true,40),
  ('fly_10m','10 m Fly','sprint','s',false,50),
  -- SPRUNG
  ('broad_jump','Broad Jump','jump','cm',true,10),
  ('cmj_myjump','CMJ (My Jump)','jump','cm',true,20),
  ('cmj_forceplate','CMJ (Kraftmessplatte)','jump','cm',true,30),
  ('rsi','Reactive Strength Index','jump','',true,40)
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- SEED v2: Kraft, Richtungswechsel (COD) & Ausdauer
-- Standard-Tests (is_custom=false -> nur archivierbar, nicht löschbar).
-- ----------------------------------------------------------------------------
insert into public.metrics (key, label, category, unit, higher_is_better, sort_order) values
  -- KRAFT
  ('squat_1rm','Kniebeuge 1RM','strength','kg',true,10),
  ('bench_1rm','Bankdrücken 1RM','strength','kg',true,20),
  ('pullups','Klimmzüge','strength','reps',true,30),
  ('pullup_1rm','Klimmzüge (1RM)','strength','kg',true,40),
  ('trapbar_1rm','Trap Bar (1RM)','strength','kg',true,50),
  -- RICHTUNGSWECHSEL / GAMES SPEED (5-10-Familie; 'Linear' = Referenz für Deficit)
  ('5_10_linear','5-10 Linear','cod','s',false,10),
  ('5_10_90','5-10 90°','cod','s',false,20),
  ('5_10_180','5-10 180°','cod','s',false,30),
  -- AUSDAUER
  ('30_15_ift','30-15 IFT','endurance','km/h',true,10)
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- SEED v3: RSA (Repeated Sprint Ability)
-- Mehrwert-Test: pro Test-Session werden MEHRERE Sprintzeiten als einzelne
-- measurements (gleiches tested_at) gespeichert. Das Frontend erkennt RSA am
-- key-Präfix 'rsa_' und wertet Ermüdung/Fatigue aus. unit='s', niedriger=besser.
-- Label frei änderbar; key NICHT ändern (Frontend-Erkennung).
-- ----------------------------------------------------------------------------
insert into public.metrics (key, label, category, unit, higher_is_better, sort_order) values
  ('rsa_6_30_180','RSA 6×30 m (180°)','endurance','s',false,20)
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- SEED v4: Richtungswechsel (COD) – klassische Agility-Tests
-- 5-0-5 und 5-10-5 (Pro Agility) erscheinen als Kacheln im cod-Reiter; die
-- 5-10-Familie (Linear/90°/180°) bleibt cod, wird aber im Frontend gebündelt
-- als „Games Speed"-Abschnitt (Defizit) gezeigt. unit='s', niedriger=besser.
-- ----------------------------------------------------------------------------
insert into public.metrics (key, label, category, unit, higher_is_better, sort_order) values
  ('5_0_5','5-0-5','cod','s',false,5),
  ('pro_agility','5-10-5 (Pro Agility)','cod','s',false,6)
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- SEED v5: Health (Gewicht, Umfänge, Herz)
-- Nur sichtbar für Athleten mit athletes.health_enabled = true. Keine Bestwerte,
-- sondern Verlauf/Trend. Das Frontend erkennt die Gruppen am key-Präfix
-- ('body_' / 'circ_' / 'heart_') – key NICHT ändern, Label frei änderbar.
-- Gliedmaßen-Umfänge nutzen measurements.side (links/rechts).
-- Navy-KFA: Männer Hals + Bauch (Höhe Nabel), Frauen Hals + Taille + Hüfte.
-- ----------------------------------------------------------------------------
insert into public.metrics (key, label, category, unit, higher_is_better, sort_order) values
  -- GEWICHT
  ('body_weight','Körpergewicht','health','kg',false,10),
  -- UMFÄNGE
  ('circ_neck','Hals','health','cm',false,20),
  ('circ_shoulders','Schultern','health','cm',true,21),
  ('circ_chest','Brust','health','cm',true,22),
  ('circ_waist','Taille','health','cm',false,23),
  ('circ_belly','Bauch (Nabel)','health','cm',false,24),
  ('circ_hip','Hüfte','health','cm',false,25),
  ('circ_arm','Oberarm','health','cm',true,26),
  ('circ_thigh','Oberschenkel','health','cm',true,27),
  ('circ_calf','Wade','health','cm',true,28),
  -- HERZ
  ('heart_rhr','Ruhepuls','health','bpm',false,40),
  ('heart_hrv','HRV (RMSSD)','health','ms',true,41)
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- v6: Sprint-Splits (Zwischenzeiten aus EINEM Lauf)
-- Im Trainingsmodus trägt man bei jeder Sprintstrecke die kürzeren Strecken
-- als Zwischenzeiten gleich mit ein (z. B. 40 m → 5 / 10 / 20 / 30 / 40 m).
-- Welche Strecken es gibt, ergibt sich aus den Metriken 'sprint_<n>m'.
-- Jede Zeit bleibt ein eigenes measurement (Bestwerte/Verlauf je Strecke wie
-- bisher); alle Zeiten desselben Laufs teilen sich eine run_id. So lässt sich
-- später sauber zählen, wie viele Läufe/Sprintmeter es wirklich waren
-- (ein 30-m-Lauf mit Splits = 30 m, nicht 5 + 10 + 30).
-- null = Einzelwert ohne Lauf-Zuordnung (alle bisherigen Einträge).
-- ----------------------------------------------------------------------------
alter table public.measurements add column if not exists run_id uuid;

create index if not exists measurements_run_id_idx
  on public.measurements (run_id) where run_id is not null;

insert into public.metrics (key, label, category, unit, higher_is_better, sort_order) values
  ('sprint_5m','5 m','sprint','s',false,5),
  ('sprint_40m','40 m','sprint','s',false,35)
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- v7: Load-Tracker (Trainingsbelastung je Einheit)
-- Eigene Tabelle statt measurements: eine Einheit hat viele Werte auf einmal
-- (GPS vom STATSports-Tracker + Dauer/RPE) und keine Bestwert-Logik.
-- GPS-Werte sind optional: Dauerlauf ohne Tracker = nur Dauer/km/RPE,
-- Sprint Indoor = nur Dauer/RPE. Wochen/ACWR rechnet das Frontend.
-- Coach schaltet den Reiter je Athlet frei (athletes.load_enabled).
-- ----------------------------------------------------------------------------
alter table public.athletes add column if not exists load_enabled boolean not null default false;

create table if not exists public.load_sessions (
  id            uuid primary key default gen_random_uuid(),
  athlete_id    uuid not null references public.athletes(id) on delete cascade,
  session_date  date not null default current_date,
  -- 'run' Dauerlauf | 'intervals' Intervalle | 'sprint_field' Sprint Feld
  -- | 'sprint_indoor' Sprint Indoor | 'team' Teamtraining
  session_type  text not null
    check (session_type in ('run', 'intervals', 'sprint_field', 'sprint_indoor', 'team')),
  duration_min  numeric check (duration_min is null or duration_min > 0),
  rpe           numeric check (rpe is null or (rpe >= 1 and rpe <= 10)),
  -- GPS (STATSports Apex) – alle optional
  distance_km   numeric check (distance_km is null or distance_km >= 0),
  hsr_m         numeric check (hsr_m is null or hsr_m >= 0),         -- High Speed Running
  high_int_m    numeric check (high_int_m is null or high_int_m >= 0), -- High Intensity Distance
  dist_per_min  numeric check (dist_per_min is null or dist_per_min >= 0), -- m/min
  max_speed_kmh numeric check (max_speed_kmh is null or max_speed_kmh >= 0),
  sprints       int check (sprints is null or sprints >= 0),
  accels        int check (accels is null or accels >= 0),
  decels        int check (decels is null or decels >= 0),
  -- 'manual' | später 'screenshot' (aus Bild ausgelesen, vom Athleten bestätigt)
  source        text not null default 'manual' check (source in ('manual', 'screenshot')),
  entered_by    text not null default 'athlete',  -- 'athlete' | 'coach'
  note          text,
  created_at    timestamptz default now()
);

create index if not exists load_sessions_athlete_date_idx
  on public.load_sessions (athlete_id, session_date);

revoke all on table public.load_sessions from anon;
grant select, insert, update, delete on table public.load_sessions to authenticated;
alter table public.load_sessions enable row level security;

-- Gleiche Regeln wie measurements: Coach alles; Athlet nur eigene, selbst
-- erfasste Einheiten (entered_by='athlete').
drop policy if exists load_sessions_select on public.load_sessions;
create policy load_sessions_select on public.load_sessions
  for select to authenticated
  using (public.is_coach() or athlete_id = public.current_athlete_id());

drop policy if exists load_sessions_insert on public.load_sessions;
create policy load_sessions_insert on public.load_sessions
  for insert to authenticated
  with check (
    public.is_coach()
    or (athlete_id = public.current_athlete_id() and entered_by = 'athlete')
  );

drop policy if exists load_sessions_update on public.load_sessions;
create policy load_sessions_update on public.load_sessions
  for update to authenticated
  using (
    public.is_coach()
    or (athlete_id = public.current_athlete_id() and entered_by = 'athlete')
  )
  with check (
    public.is_coach()
    or (athlete_id = public.current_athlete_id() and entered_by = 'athlete')
  );

drop policy if exists load_sessions_delete on public.load_sessions;
create policy load_sessions_delete on public.load_sessions
  for delete to authenticated
  using (
    public.is_coach()
    or (athlete_id = public.current_athlete_id() and entered_by = 'athlete')
  );

-- ----------------------------------------------------------------------------
-- v8: Web-Push-Abos (Benachrichtigungen, z. B. an den Coach bei neuer Load-Einheit)
-- Ein Eintrag je Gerät/Browser. Zugriff NUR serverseitig (service_role über die
-- Routen /api/push/subscribe bzw. beim Versand) – daher keine RLS-Policies und
-- keine Rechte für anon/authenticated. Ein Gerät gehört immer dem zuletzt dort
-- angemeldeten Nutzer (endpoint ist eindeutig).
-- ----------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  endpoint    text unique not null,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz default now()
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

revoke all on table public.push_subscriptions from anon, authenticated;
alter table public.push_subscriptions enable row level security;
