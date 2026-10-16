create extension if not exists vector;

create table folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create type document_status as enum ('pending', 'processing', 'ready', 'error');

create table documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  folder_id uuid not null references folders(id) on delete cascade,
  filename text not null,
  mime_type text not null,
  size_bytes bigint not null,
  storage_path text not null,
  status document_status not null default 'pending',
  error_message text,
  unit_count int,
  created_at timestamptz not null default now()
);

create table chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  folder_id uuid not null references folders(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  position int not null,
  source_label text not null,
  content text not null,
  embedding vector(1536) not null
);

create index chunks_embedding_idx on chunks using hnsw (embedding vector_cosine_ops);
create index chunks_folder_idx on chunks (folder_id);

create table profile_fields (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  value text not null,
  unique (user_id, key)
);

create table api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

alter table folders enable row level security;
alter table documents enable row level security;
alter table chunks enable row level security;
alter table profile_fields enable row level security;
alter table api_tokens enable row level security;
-- Sin políticas: el rol anon y authenticated no acceden a nada.
-- El backend usa la service role key, que ignora RLS, y filtra siempre por user_id.

create function match_chunks(
  query_embedding vector(1536),
  p_folder_id uuid,
  p_user_id uuid,
  match_count int default 5
)
returns table (
  id uuid,
  document_id uuid,
  filename text,
  source_label text,
  content text,
  similarity float
)
language sql stable as $$
  select c.id, c.document_id, d.filename, c.source_label, c.content,
         1 - (c.embedding <=> query_embedding) as similarity
  from chunks c
  join documents d on d.id = c.document_id
  where c.folder_id = p_folder_id and c.user_id = p_user_id
  order by c.embedding <=> query_embedding
  limit match_count;
$$;
