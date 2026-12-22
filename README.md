<div align="center">
  <img src="https://raw.githubusercontent.com/xainy11/streamsxainy-site/main/public/og-image.png" alt="Xainy — movies, shows, sports, live TV and music" width="100%" />

  # Xainy

  **One beautifully connected place for movies, TV, anime, live sports, IPTV, and music.**

  <a href="https://www.xainy.me"><img src="https://img.shields.io/badge/Launch%20Xainy-FF3D81?style=for-the-badge&logo=google-chrome&logoColor=white" alt="Launch Xainy" /></a>
  <img src="https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=0B0B0D" alt="React 18" />
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5" />
  <img src="https://img.shields.io/badge/Vite-5-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 5" />
  <img src="https://img.shields.io/badge/PWA-Installable-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white" alt="Installable PWA" />

  [Website](https://www.xainy.me) · [Features](#features) · [Getting Started](#getting-started) · [Architecture](#architecture) · [Disclaimer](#disclaimer)
</div>

---

## Entertainment, without the fragmentation

Xainy is a cinematic web experience that brings discovery, playback, live events, and listening together in one fast, themeable interface.

- Discover movies and series with rich TMDB metadata
- Move across seasons, episodes, and recommendations without losing context
- Catch live sports with match centers and multiview
- Browse global live TV with EPG data and HLS playback
- Explore anime from AniList-backed listings
- Listen through Xainy Music, with queues, lyrics, rooms, and PWA support

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎬 Movies & Series</h3>
      <ul>
        <li>Automatic multi-server failover</li>
        <li>Synced subtitles and subtitle offset controls</li>
        <li>Trailers, cast, galleries, and recommendations</li>
        <li>Continue watching and local watch history</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🎵 Xainy Music</h3>
      <ul>
        <li>Lossless-resolution pipeline with codec-aware badges</li>
        <li>Synced lyrics, full-screen player, queue, and sleep timer</li>
        <li>Real-time Listen Together rooms</li>
        <li>YouTube Music and Spotify companion support</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>⚽ Sports & Live TV</h3>
      <ul>
        <li>Live fixtures, lineups, incidents, and match stats</li>
        <li>Region-aware kickoff times and live clocks</li>
        <li>Split-screen multiview and match hopper</li>
        <li>Categorized IPTV channels with EPG</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>⛩️ Anime & Discovery</h3>
      <ul>
        <li>AniList-powered seasonal and airing content</li>
        <li>Multiple anime playback sources</li>
        <li>Sub/dub controls and episode navigation</li>
        <li><kbd>Cmd</kbd>/<kbd>Ctrl</kbd> + <kbd>K</kbd> instant spotlight search</li>
      </ul>
    </td>
  </tr>
</table>

## The experience

| Personalization | Playback | Reliability |
|:---|:---|:---|
| Five accent themes, OLED/dark/light modes, and custom colors | HLS, DASH, subtitles, Picture-in-Picture, and Media Session controls | Server health tracking, loading timeouts, lazy routes, and public-source fallbacks |
| Local-first watchlist and listening preferences | Synced listening rooms with drift correction and host migration | Range-safe media proxying and cache-conscious serverless APIs |
| Installable PWA experience | Artwork-tinted immersive player | Responsive layouts designed for mobile, tablet, and desktop |

## Tech Stack

**Frontend**

![React](https://img.shields.io/badge/React-18-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-38B2AC?logo=tailwind-css&logoColor=white)

**Data & Services**

![TMDB](https://img.shields.io/badge/TMDB-01B4E4?logo=themoviedatabase&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?logo=supabase&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?logo=vercel&logoColor=white)

- React 18 + TypeScript + React Router
- Zustand and TanStack Query
- Tailwind CSS with CSS-variable theming
- HLS, DASH/Shaka, Web Audio, and Media Session APIs
- Supabase Realtime for synchronized listening rooms
- Vercel serverless functions for media resolution and third-party API proxies

## Getting Started

### Requirements

- Node.js 18 or newer
- npm
- A TMDB API key for full metadata
- A Vercel account for serverless local parity or deployment

### Run locally

```bash
git clone https://github.com/xainy11/streamsxainy-site.git
cd streamsxainy-site
npm install
npm run dev
```

Open `http://localhost:3000`.

### Environment

Create `.env.local` from `.env.example`, then add only the variables needed for the features you want to test.

| Variable | Used for |
|:---|:---|
| `VITE_TMDB_API_KEY` | Movie, TV, cast, and discovery metadata |
| `VITE_SUPABASE_URL` | Supabase-powered listen-together rooms |
| `VITE_SUPABASE_ANON_KEY` | Supabase client access |
| `FOOTBALL_DATA_TOKEN` | Live football data through server-side proxy |

> **Server-only secrets must never use a `VITE_` prefix.**

For complete parity with the deployed experience, use `vercel dev`. Some `/api/*` integrations rely on Vercel serverless runtime and do not run through `npm run dev` alone.

### Production build

```bash
npm run build
npm run preview
```

## Architecture

```text
streamsxainy-site/
├── api/                    # Vercel serverless media and data proxies
├── components/             # Shared navigation and modal components
├── pages/                  # Site routes and feature screens
├── services/               # TMDB, subtitles, sports, storage, and sync
├── src/modules/music/      # Music player, routes, store, and realtime rooms
├── public/                 # PWA assets, icons, service worker, and SEO files
├── App.tsx                 # Application shell and route map
└── vercel.json             # SPA rewrites, cache, and security headers
```

## Keyboard Shortcuts

| Shortcut | Action |
|:---|:---|
| <kbd>Cmd/Ctrl</kbd> + <kbd>K</kbd> | Open spotlight search |
| <kbd>/</kbd> | Focus search |
| <kbd>Esc</kbd> | Close a dialog or drawer |
| <kbd>F</kbd> | Toggle fullscreen in the cinema player |
| <kbd>P</kbd> / <kbd>N</kbd> | Previous / next episode |

### Music player

<kbd>Space</kbd> play/pause · <kbd>←</kbd>/<kbd>→</kbd> seek · <kbd>Shift</kbd> + <kbd>←</kbd>/<kbd>→</kbd> seek 10 seconds · <kbd>M</kbd> mute · <kbd>L</kbd> like · <kbd>Q</kbd> queue · <kbd>?</kbd> shortcuts

## Deployment

Import the repository into Vercel, configure the required environment variables, and deploy. `vercel.json` provides SPA routing and immutable caching for `/assets/*`.

## Disclaimer

Xainy is a media discovery and playback aggregation interface. It does not host or upload the media delivered by third-party providers. Music features resolve public catalog sources or content from accounts connected by the user. Respect local copyright laws and the terms of each provider.

---

<div align="center">
  <strong>Built for the moments worth watching and listening to.</strong>
  <br />
  <sub><a href="https://www.xainy.me">www.xainy.me</a></sub>
</div>
