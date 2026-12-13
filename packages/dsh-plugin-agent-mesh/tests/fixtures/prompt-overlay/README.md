# Prompt overlay fixtures

Each `.md` file is one prompt block. The file stem is the block id; the optional
frontmatter only accepts `disabled: true` to whiten/suppress the inherited block.
Resolution order is built-in defaults -> user-global prompts -> repository prompts:
a nearer layer overrides the same block id, and an explicit `disabled: true` in any
nearer layer suppresses all upper layers (including the built-in default).

- `user/review_contract.md` — user-global layer fixture.
- `project/*.md` — repository layer fixtures that override the user-global and built-in blocks.
- `disabled/review_contract.md` — whitening marker for the review contract.
- `corrupt/review_contract.md` — invalid boolean that must fail closed with a diagnostic.