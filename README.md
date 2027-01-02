# Bena-Tracker

A tracker for credit card perks, benefits and ROI, built for one household and meant to be forked by others.

What exists now is the ground to build on: the shell with its five tabs, the household's data model, a few cards, and a
demo with a made-up household. Signing in with Google and syncing need a
deployment of your own (`docs/deploy.md`); the demo needs none. What comes next is in `docs/follow-ups.md`.

## Run it

Needs Node 24.2 or later and pnpm 12.18 or later. The Firestore rules tests, part of `pnpm verify`, also need Java 21.

- `pnpm install`, then `pnpm dev`: the app on a local address. Add `?demo=1` for the demo
- `pnpm verify`: every check that CI runs

## Your own data

This repo is public and holds code only. Names, emails, dates, balances, sheet links and keys stay out of it, test data
included: see "Privacy" in `AGENTS.md`.
