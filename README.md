# Lechon Management System

Admin app for running a lechon business: take orders, assign them to cooking slots, and track what is cooking.

Built with Next.js 16, React 19, MongoDB (Mongoose) and Tailwind CSS 4.

## Getting started

```bash
npm install
npm run dev
```

Create `.env.local` before starting:

```
MONGODB_URI=<your MongoDB connection string>
JWT_SECRET=<a long random string>
```

Open http://localhost:3000. New accounts are not admins; see [creating the first admin](docs/wiki/development.md#first-admin).

## Documentation

- [Wiki](docs/wiki/README.md): setup, architecture, data model, workflow and API
- [Known issues](docs/wiki/known-issues.md)
- [CLAUDE.md](CLAUDE.md) and `.claude/skills/`: guidance for Claude Code
