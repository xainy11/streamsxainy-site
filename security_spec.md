# Security Specification — Cloud Profile Sync

## Overview
All synced user data lives strictly under the authenticated owner's private `/users/{userId}` document tree in Firestore (`ai-studio-streamsxainysite-42e79323-a1d6-4761-ac05-e4c639d0cd35`). There are no public collections and no cross-user data access.

## Access Control Matrix
| Collection / Path | Read (`get`/`list`) | Create | Update | Delete |
|---|---|---|---|---|
| `/{document=**}` (default catch-all) | Denied | Denied | Denied | Denied |
| `/users/{userId}` | Owner only (`auth.uid == userId`) | Owner + verified email + valid schema | Owner + verified email + immutable `ownerId`/`createdAt` | Owner + verified email |
| `/users/{userId}/sync/prefs` | Owner only | Owner + verified email + valid prefs schema | Owner + verified email + immutable `ownerId`/`createdAt` | Owner + verified email |
| `/users/{userId}/sync/cinema` | Owner only | Owner + verified email + valid bounded lists | Owner + verified email + immutable `ownerId`/`createdAt` | Owner + verified email |
| `/users/{userId}/sync/music` | Owner only | Owner + verified email + valid bounded lists | Owner + verified email + immutable `ownerId`/`createdAt` | Owner + verified email |

## Data Validation & Quota Hardening
- Strict key whitelisting on `create` (`hasAll`, `hasOnly`) and `update` (`affectedKeys().hasOnly`).
- Field type validation (`is string`, `is bool`, `is number`, `is list`, `is timestamp`).
- Bounds on every string and array size (`watchlist <= 150`, `progress <= 50`, `history <= 40`, `tvFavorites <= 100`, `sportsFavorites <= 100`, `likedTrackIds <= 500`, `recentlyPlayed <= 40`, `soundcloudPlaylists <= 30`) so no document approaches the 1 MiB Firestore document cap.
- Server timestamp enforcement (`createdAt == request.time`, `updatedAt == request.time`).
- `ownerId` immutability enforced on all updates.
