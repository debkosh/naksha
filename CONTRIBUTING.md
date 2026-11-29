# Contributing

- Sign off each commit (`git commit -s`) to certify the [Developer Certificate of Origin](https://developercertificate.org/).
- Run `pnpm build && pnpm test && pnpm defcheck` before opening a pull request.
- All lengths in the model are whole millimetres. Records carry stable ids; never key anything by index.
- Changes to the file format (`naksha/1`) need an RFC in `docs/rfc/` first: the format is a public promise.
- New items are definitions in `packages/defs`, not code. Run the checker and look at its drawings.
- Do not copy code from GPL projects (Sweet Home 3D included). Interop is from published formats only.
