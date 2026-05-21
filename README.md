# VideoForge

Local video production dashboard.

## Fast Setup

Prerequisites:

- Node.js 22+
- pnpm 10+ (`corepack enable`)
- Docker Desktop

From the project folder:

```bash
pnpm install
pnpm setup:local
pnpm dev
```

Open `http://localhost:3000`.

For local use, choose `Local Dev Auto-Login`.

## Windows Notes

Use PowerShell from the project folder. The commands above are the same on Windows.

Video rendering also needs `ffmpeg` on `PATH`:

```powershell
winget install Gyan.FFmpeg
```

If Puppeteer cannot find a browser for rendering:

```bash
pnpm browser:install
```

## Environment

`pnpm setup:local` creates `.env` from `.env.example` if `.env` does not exist. It never overwrites an existing `.env`.

Local defaults use Docker MySQL:

```env
DATABASE_URL=mysql://root:videoforge@127.0.0.1:3306/videoforge
```

AI generation and video rendering need an OpenAI key in either `OPENAI_API` or `OPENAI_API_KEY`.

## Useful Commands

```bash
pnpm dev          # start local app
pnpm db:start     # start Docker MySQL
pnpm db:migrate   # run database migrations
pnpm setup:check  # verify local prerequisites
pnpm test         # run tests
pnpm check        # TypeScript check
pnpm build        # production build
```

## Sharing

Share the project source, not generated local files. Do not include:

- `.env`
- `node_modules/`
- `dist/`
- `output/`

Those are already ignored by Git. The recipient only needs the source files, then the Fast Setup commands above.
