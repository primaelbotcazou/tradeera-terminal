-- Olin Terminal : schéma Supabase pour les licences et le Trade Copier.
-- À exécuter dans Supabase > SQL Editor. Les API passent par la clé "service role" côté serveur (Vercel).

create table if not exists licences (
  key text primary key,
  owner_email text,
  product text not null default 'copier',      -- 'copier', 'trade-manager', 'all'
  max_accounts int not null default 2,
  accounts text[] not null default '{}',       -- comptes MT4/MT5 rattachés
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists copier_channels (
  id text primary key,                         -- identifiant public du canal (ex: 'olin-gold-1')
  name text not null,
  secret text not null,                        -- secret connu du seul compte maître
  master_account text,                         -- verrouillé au premier envoi si renseigné
  created_at timestamptz not null default now()
);

create table if not exists copier_snapshots (
  channel_id text primary key references copier_channels(id) on delete cascade,
  positions jsonb not null default '[]',
  balance numeric,
  updated_at timestamptz not null default now()
);

alter table licences enable row level security;
alter table copier_channels enable row level security;
alter table copier_snapshots enable row level security;
-- Aucune policy publique : seul le serveur (service role) lit et écrit.

-- Exemple :
-- insert into licences (key, owner_email, max_accounts, expires_at) values ('OLIN-TEST-0001', 'client@example.com', 2, now() + interval '30 days');
-- insert into copier_channels (id, name, secret) values ('olin-signal-1', 'Signaux Olinvest', 'changer-ce-secret');
