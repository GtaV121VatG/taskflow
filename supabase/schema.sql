create extension if not exists pgcrypto;

create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#6477df',
  avatar_url text,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  description text,
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'in_review', 'done')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  due_date date,
  assignee_id uuid,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  constraint tasks_assignee_same_user_fk foreign key (assignee_id, user_id)
    references public.team_members(id, user_id) on delete set null (assignee_id)
);

create table if not exists public.labels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  color text not null default '#7187e8',
  created_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, name)
);

create table if not exists public.task_labels (
  task_id uuid not null,
  label_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, label_id),
  foreign key (task_id, user_id) references public.tasks(id, user_id) on delete cascade,
  foreign key (label_id, user_id) references public.labels(id, user_id) on delete cascade
);

create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  content text not null check (length(trim(content)) > 0),
  created_at timestamptz not null default now(),
  foreign key (task_id, user_id) references public.tasks(id, user_id) on delete cascade
);

create table if not exists public.task_activity (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (task_id, user_id) references public.tasks(id, user_id) on delete cascade
);

create index if not exists tasks_user_status_position_idx on public.tasks(user_id, status, position);
create index if not exists tasks_user_due_date_idx on public.tasks(user_id, due_date);
create index if not exists tasks_user_assignee_idx on public.tasks(user_id, assignee_id);
create index if not exists labels_user_idx on public.labels(user_id);
create index if not exists task_labels_user_label_idx on public.task_labels(user_id, label_id);
create index if not exists task_comments_task_created_idx on public.task_comments(task_id, created_at);
create index if not exists task_activity_task_created_idx on public.task_activity(task_id, created_at desc);
create index if not exists team_members_user_idx on public.team_members(user_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_tasks_updated_at on public.tasks;
create trigger set_tasks_updated_at
before update on public.tasks
for each row execute function public.set_updated_at();

alter table public.team_members enable row level security;
alter table public.tasks enable row level security;
alter table public.labels enable row level security;
alter table public.task_labels enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_activity enable row level security;

drop policy if exists "Users can read their own team members" on public.team_members;
create policy "Users can read their own team members" on public.team_members for select using (auth.uid() = user_id);
drop policy if exists "Users can create their own team members" on public.team_members;
create policy "Users can create their own team members" on public.team_members for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update their own team members" on public.team_members;
create policy "Users can update their own team members" on public.team_members for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own team members" on public.team_members;
create policy "Users can delete their own team members" on public.team_members for delete using (auth.uid() = user_id);

drop policy if exists "Users can read their own tasks" on public.tasks;
create policy "Users can read their own tasks" on public.tasks for select using (auth.uid() = user_id);
drop policy if exists "Users can create their own tasks" on public.tasks;
create policy "Users can create their own tasks" on public.tasks for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update their own tasks" on public.tasks;
create policy "Users can update their own tasks" on public.tasks for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own tasks" on public.tasks;
create policy "Users can delete their own tasks" on public.tasks for delete using (auth.uid() = user_id);

drop policy if exists "Users can read their own labels" on public.labels;
create policy "Users can read their own labels" on public.labels for select using (auth.uid() = user_id);
drop policy if exists "Users can create their own labels" on public.labels;
create policy "Users can create their own labels" on public.labels for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update their own labels" on public.labels;
create policy "Users can update their own labels" on public.labels for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own labels" on public.labels;
create policy "Users can delete their own labels" on public.labels for delete using (auth.uid() = user_id);

drop policy if exists "Users can read their own task labels" on public.task_labels;
create policy "Users can read their own task labels" on public.task_labels for select using (auth.uid() = user_id);
drop policy if exists "Users can create their own task labels" on public.task_labels;
create policy "Users can create their own task labels" on public.task_labels for insert with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own task labels" on public.task_labels;
create policy "Users can delete their own task labels" on public.task_labels for delete using (auth.uid() = user_id);

drop policy if exists "Users can read their own task comments" on public.task_comments;
create policy "Users can read their own task comments" on public.task_comments for select using (auth.uid() = user_id);
drop policy if exists "Users can create their own task comments" on public.task_comments;
create policy "Users can create their own task comments" on public.task_comments for insert with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own task comments" on public.task_comments;
create policy "Users can delete their own task comments" on public.task_comments for delete using (auth.uid() = user_id);

drop policy if exists "Users can read their own task activity" on public.task_activity;
create policy "Users can read their own task activity" on public.task_activity for select using (auth.uid() = user_id);
drop policy if exists "Users can create their own task activity" on public.task_activity;
create policy "Users can create their own task activity" on public.task_activity for insert with check (auth.uid() = user_id);
