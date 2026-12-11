# Instructions for GitHub Copilot

Before changing anything, read `AGENTS.md` at the repository root and follow it.
It holds the team's rules, conventions and design. Its design rules come from the
Contrail project; a copy is in `docs/design/contrail-design-direction.md`.

The rules that matter most:

- Branch from `develop` and open pull requests into `develop`, never into `main`.
- Put the requirement ID (for example `ITN-21`, `HTL-16`) in every commit message
  and pull request title, and log AI use in `AI_PROMPTS.txt`.
- Change only what you were asked to work on. Do not assume any folder belongs
  to a particular person; assignments are agreed in the team's group chat.
- Follow the Contrail look: the tokens and classes in `frontend/src/app/globals.css`,
  with `frontend/src/features/itineraries` as the example to copy and
  `frontend/src/components/site/SiteShell.tsx` as every page's frame.
