# VeloceDrive — Vehicle Rental System

Connected to Supabase Project: `https://sktlfvlpyhddwynestws.supabase.co`

## How to Run in VS Code

Do **not** open `index.html` using the VS Code "Live Server" extension (the app uses Vite to resolve `@supabase/supabase-js` and an Express backend for `/api/ai/*` endpoints).

1. Open the project folder in **VS Code**.
2. Open the **VS Code Integrated Terminal** (`Ctrl + ~` on Windows/Linux or `Cmd + ~` on macOS).
3. Install dependencies:
   ```bash
   npm install
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
   *(Or press `F5` / `Ctrl+Shift+B` using the included `.vscode` configuration.)*
5. Open **`http://localhost:3000`** in your browser.
   - Customer portal: `http://localhost:3000/index.html`
   - Admin portal: `http://localhost:3000/admin/dashboard.html`

## Environment & Supabase Setup

- Supabase Project URL and publishable browser key are configured in `.env`, `.env.example`, and default runtime settings.
- If you haven't already initialized or updated your database functions, paste the contents of `supabase/schema.sql` into the **Supabase SQL Editor** and run it.
- To enable Gemini-powered smart search and help assistant responses locally, copy `.env.example` to `.env` and add your `GEMINI_API_KEY` (without it, deterministic rule-based search and help still work automatically).
- If port `3000` is already busy on your machine, start on another port:
  - macOS/Linux: `PORT=3001 npm run dev`
  - Windows PowerShell: `$env:PORT=3001; npm run dev`
