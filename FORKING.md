# Forking notes: pi-subagents model-concurrency fork

This fork lives at `github.com/Lknechtli/pi-subagents`, branch `feat/model-concurrency`,
based on upstream tag `v0.90.0`. Upstream is `github.com/nicobailon/pi-subagents`
(remote name: `upstream`).

## What the fork changes

Per-model dispatch concurrency for subagent launches. Upstream builds one global
semaphore from `config.globalConcurrencyLimit` (package default 20). This fork
keeps that key as the per-lane cap and adds two config keys:

- `serializedProviders`: providers whose models run one child at a time per model.
- `parallelModels`: models that run ungated even when their provider is serialized.

With `serializedProviders: ["llama-swap"]` and
`parallelModels: ["llama-swap/qwen4-35b-a3b-nvfp4"]`, all non-llama-swap models
and that one llama-swap model dispatch in parallel; every other llama-swap model
gets its own lane with capacity `globalConcurrencyLimit`. If `serializedProviders`
is absent, behavior falls back to the pre-patch single global semaphore.

A `:thinking` suffix on a model ref is stripped before matching and lane keying.

Files the fork touches (all under `src/`):

- `runs/shared/model-concurrency.ts` (new: the gate)
- `runs/shared/parallel-utils.ts` (`mapConcurrent` accepts a per-item semaphore resolver)
- `runs/background/subagent-runner.ts` (runner gate; `SubagentRunConfig` fields)
- `runs/background/async-execution.ts` (runner-config passthrough; `AsyncChainParams` fields)
- `runs/foreground/subagent-executor.ts` (passthrough into workflow options and runner config)
- `workflows/scripted-workflow.ts` (workflow launch gate)
- `extension/config.ts` (validation; fail-closed keys)
- `shared/types.ts` (`ExtensionConfig` fields)

## Pulling in upstream

1. `git fetch upstream --tags`
2. `git checkout feat/model-concurrency && git merge v0.X.Y` (or rebase the branch onto the tag).
3. Resolve conflicts. The gate module is additive; conflicts concentrate in the
   eight files listed above. Re-apply the same edits against the new code.
4. `npm install`
5. `npm run typecheck` and `npm run test:unit`. Note: `npm run lint` fails on
   pristine v0.90.0 with thousands of pre-existing anti-slop errors, and the
   release workflow does not run it. Use typecheck and tests as the gates.
6. `npm run build:pkg`, then confirm the gate is in the bundle:
   `grep -l createModelGate dist-pkg/bundle/*.js`
7. `npm pack ./dist-pkg` (produces `pi-subagents-<version>.tgz` at the repo root;
   `*.tgz` is gitignored).
8. Install into pi: `cd ~/.pi/agent/npm && npm install ~/.pi/agent/forks/pi-subagents/pi-subagents-<version>.tgz`
9. Restart pi. Smoke test: dispatch two children on different llama-swap models
   (they should overlap), then two on the same serialized model (they should
   queue).

## How pi loads this fork

`~/.pi/agent/settings.json` lists `npm:pi-subagents`. pi resolves it to
`~/.pi/agent/npm/node_modules/pi-subagents`. The dependency in
`~/.pi/agent/npm/package.json` is a `file:` spec pointing at the tarball packed
in step 7. pi's version check treats a spec without a version as "any installed
version matches", so pi will not reinstall from the registry on its own. If the
install directory ever disappears, rerun step 8.

When merging an upstream tag that changes the version, update the tarball
filename in step 8 and the `file:` spec accordingly.

## Known gaps (accepted in review)

- The workflow gate reads the raw `model` param at dispatch time. Children that
  inherit the parent model, use an agent-definition model, a bare id, or a
  response alias bypass the gate. The background/chain path resolves models
  concretely before dispatch, so it is not affected.
- Gate scope is per run, as upstream's semaphore was: two concurrent runs can
  each run one child of the same serialized model at the same time.

## Upstreaming

The feature is config-driven and fits the package's existing config surface.
If the maintainer accepts it, a PR built from this branch would make the fork
unnecessary. Until then, re-run steps 1-9 after each upstream release you want.