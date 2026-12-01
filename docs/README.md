# Project flow files

These files document the full app flow. They are kept separate from the app so the runtime stays small.

| File | Use |
|---|---|
| `project-flow.svg` | **Figma-ready.** Drag it into a Figma canvas; shapes, arrows and text import as editable layers. |
| `project-flow.mmd` | Text source for Mermaid-compatible editors (mermaid.live, VS Code extensions, CI renderers). |
| `prompts.txt` | Copy/paste prompt pack to recreate this project from idea to text file. |

## Use in Figma

1. Open a Figma design file.
2. Drag `docs/project-flow.svg` onto the canvas (or use **File → Place image** and select the SVG).
3. Zoom to frame; the diagram is `1680 × 1160`.
4. Edit anything directly: group names are `header`, `columns`, `connections`, `client-nodes`, `server-nodes`, `storage-nodes` and `footer`.
5. Export back to SVG/PNG from Figma if you want to share it.

Figma treats the SVG as vectors and text, not a flat bitmap. If you paste the rendered PNG instead, it will not be editable.

## Prompt pack

`prompts.txt` is a numbered, copy/paste prompt sequence for recreating the project: idea, scope, stack, data model, API, rules, UI, tests, deployment, docs, flow chart, verification and Git handoff. Use it top to bottom; prompt 28 exports the set to a text file.

## What is in the chart

- **Client · public/** — every page (`login`, `dashboard`, `profile`, `search`, `payment`, `recent`, `admin`) plus `app.js` and `styles.css`.
- **Server · server.js** — health/config, auth/sessions, profile/photos, members, reveal gate, entitlement, recent, payment proof, admin review, private photo serving and static page serving.
- **Storage / ops** — `data/store.json`, `uploads/photos/`, UPI proofs, Docker/Compose/env/Deploy files, smoke test and CI.

Solid arrows are app requests. Dashed arrows are rules or deployment links. Colours match `public/styles.css`.

## Edit the flow

- For quick layout/text edits: edit `project-flow.svg` directly.
- For text-first edits: edit `project-flow.mmd`, render it in Mermaid, then replace the SVG if you want the Figma version to match.

Example render command:

```bash
npx @mermaid-js/mermaid-cli -i docs/project-flow.mmd -o docs/project-flow-mermaid.svg
```
