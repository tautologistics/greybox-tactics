# Notes

- `/mnt/project-files` is a network mount: keep `node_modules` and `dist` out of it.
- Headless Chromium isn't available in the cloud sandbox, so UI checks run in
  jsdom with WebGL stubbed (`tools/smoke.mjs`). Real rendering still needs a
  browser check.
- Stress check (seed 7, 12 agents, 120 civilians, an order every 10 s):
  about 0.12 ms per tick on average, worst tick about 2 ms when 12 agents
  path at once. Budget is 50 ms per tick.
- `window.graybox` exposes the world, camera rig and selection for debugging.
