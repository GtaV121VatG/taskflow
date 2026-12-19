# TaskFlow

TaskFlow is a React, TypeScript, Vite, Tailwind CSS, and Supabase task board. It supports anonymous guest sessions, private per-user workspaces, task creation and editing, Kanban drag-and-drop, priorities, due dates, labels, assignees, comments, and activity entries.

## Requirements

- Node.js 20.19+ or 22.12+
- A Supabase project
- Anonymous sign-ins enabled in Supabase Authentication

## Setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env`.
3. Add the Supabase Project URL and publishable/anon key to `.env`.
4. Make sure the database tables and RLS policies from `supabase/schema.sql` exist in your project.
5. Start the app with `npm run dev`.
6. Create a production build with `npm run build`.

The browser application must use the Supabase publishable/anon key only. Never expose a service-role key in a frontend environment variable.

## Database

The schema file is included for reference and for setting up a fresh project. If you already ran the TaskFlow database setup SQL, do not run a second copy without checking for differences first.

## Deployment

Import the repository into Vercel or another static hosting provider. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as project environment variables, then deploy. The Vite build output is `dist`.

## Notes

Guest sessions are tied to the browser's persisted Supabase auth session. Clearing site storage or using a different browser creates a different anonymous user and a separate workspace. Anonymous sign-in is convenient for a demo; a public production launch should add abuse protections and a path for users to preserve or recover accounts.
