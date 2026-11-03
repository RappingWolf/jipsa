# Jipsa

Package, folder and file names show what owns what. `npm run check` enforces the package boundaries and test names state the behavior.

- Do not add Markdown documents. This file and README.md are the only ones; `npm run check` fails on any other.
- Keep README.md true to what the app does and how to build it. Update it in the same commit as the change that makes it wrong.
- Never overwrite a running app bundle or force-quit user CLI processes. Replace the whole bundle only after its owning process stops, and keep the previous one for rollback.
- Test with isolated data (`JIPSA_DATA_DIR`). Open the production database read-only.
- Sample data in tests, checks and examples is made up (`PROJ-1`, `acme`, `example.com`). Never a real company, person, ticket key, repository or address.
