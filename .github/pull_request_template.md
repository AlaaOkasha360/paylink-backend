## Summary

<!-- Describe the change and its purpose. -->

## Change type

- [ ] Feature (`feat:`)
- [ ] Bug fix (`fix:`)
- [ ] Tests / TDD (`test:`)
- [ ] Refactor (`refactor:`)
- [ ] Documentation (`docs:`)
- [ ] CI / Chore (`ci:` / `chore:`)

## Dependency rules check

```text
controller  -> service, dto
service     -> repository, domain, other modules' interface/ (via DI tokens), lib, pkg
repository  -> model, lib/db
domain      -> lib/utils only (pure)
lib         -> nothing from app or pkg
pkg         -> lib only
```

- [ ] No module imports another module's `service`, `repository`, or `model` (only `interface/` ports via `src/lib/di/tokens.ts`)
- [ ] All biller-specific code lives only inside `src/app/biller-integration/adapter/<biller>/`
- [ ] Money uses exact decimals (`src/lib/utils/money.ts`), zero floating point

## Verification & Team Rules

- [ ] `npm run lint` passes
- [ ] `npm run build` passes
- [ ] `npm test` passes (and coverage remains >= 70% on domain & services)
- [ ] Use **Merge commit** or **Rebase merge** — **DO NOT Squash** (preserves TDD commit history)
- [ ] AI tool named in commit message if AI wrote >50% of the change, and `docs/prompt-log.md` updated if applicable

## Notes for reviewers

<!-- Include anything reviewers should pay special attention to. -->
