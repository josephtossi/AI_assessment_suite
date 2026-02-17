# AI Assessment Suite (2 Versions in One Repo)

This repository contains two completed scenarios in one full-stack app:

1. Version 1: Mini Library Management System
2. Version 2: Personal Media Collection Tracker

## Stack

- Backend: Node.js, Express, SQLite
- Frontend: React + Vite
- Auth: local login/register + demo SSO endpoint
- Roles: `admin`, `member`

## Delivered Requirements

1. Version 1 (Library)
- Add, edit, delete books with metadata
- Check-in/check-out workflow (`available` / `borrowed`)
- Search by title, author, genre, ISBN
- AI feature: recommendation endpoint based on author/genre similarity
- Role-aware ownership controls

2. Version 2 (Media Tracker)
- Add, edit, delete media items (`movie`, `music`, `game`)
- Status tracking (`owned`, `wishlist`, `currently_using`, `completed`)
- Search by title, creator, genre
- AI feature: collection insights and suggestions from user stats
- Profile sharing (invite another user by email to view shared media)

3. Authentication and Roles
- `POST /auth/register` (first user becomes `admin`)
- `POST /auth/login`
- `POST /auth/sso` demo SSO flow
- `GET /auth/me`
- Role-based access for admin visibility and management

## Run Locally

1. Backend
```bash
cd server
npm install
npm run dev
```

2. Frontend
```bash
cd client
npm install
npm run dev
```

3. Open app
- Frontend: `http://localhost:5173`
- Backend: `http://localhost:5000`

## Environment Variables

Optional backend env vars:

- `PORT` (default `5000`)
- `TOKEN_SECRET` (default development fallback is used if unset)

Optional frontend env var:

- `VITE_API_URL` (default `http://localhost:5000`)

## Deployment Notes

1. Deploy backend (Render/Railway/any Node host) and persist `server/library.db` volume.
2. Deploy frontend (Vercel/Netlify) and set `VITE_API_URL` to backend URL.
3. Share:
- GitHub repository link
- Live frontend URL

## Key Files

- `server/index.js`: auth, roles, library APIs, media APIs, AI endpoints
- `server/db.js`: SQLite schema
- `client/src/App.jsx`: complete UI for both versions
- `client/src/utils/api.js`: API layer
- `client/index.html`: Vite entrypoint
