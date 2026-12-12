# Lucide app icons

The app icon atlas (`apps/mobile/src/components/app-icon-atlas.ts`) vendors a subset of the official **Lucide** SVGs, distributed as **`lucide-static` version `0.468.0`**. Upstream: https://github.com/lucide-icons/lucide (tag `0.468.0`). The upstream ISC license, including its attribution to Feather / Cole Bemis, is reproduced in `LUCIDE-LICENSE.txt`.

- Source archive: https://registry.npmjs.org/lucide-static/-/lucide-static-0.468.0.tgz
- Archive integrity: `sha512-JvpWui2umxRyEVMoETfMzb+qKqibV/sdoqJbKmW1JLdkuhXluJKoO6NqCbvCK/vAbUuH5bTEFD4T6uECsrNcnA==`

Each atlas key identifies `package/icons/<key>.svg` in the archive. The atlas strips each file's leading license comment (covered by this notice and the bundled license) and compacts whitespace. The SVG geometry is unchanged. The renderer sets size, color and stroke weight, and fills the selected heart. Ionicons-compatible names are aliases only; no Ionicons glyph data is vendored in the atlas.

## Migration

Use `import { AppIcon, type AppIconName } from '@/components/app-icon'`. Replace the component and narrow any Ionicons-derived name prop to `AppIconName`. Literal names, RTL pairs, and the checked/unchecked choices used by the app are supported; this is not the full Ionicons namespace. Type dynamic lookup tables with `satisfies` or `as const`; don’t cast unchecked strings from storage or the network. A glyph without a declared name must be added explicitly, not hidden behind a fallback. SVG `style` is for layout/opacity; use `size` and `color` rather than text `fontSize`/`color` styles. The icon is decorative unless supplied an `accessibilityLabel` (label the enclosing interactive element instead for ordinary icon buttons).

Mobile ESLint rejects direct imports and re-exports from `@expo/vector-icons` and its subpaths in `apps/mobile/src`, including string-literal `require()` and dynamic `import()` calls. Run `pnpm --filter @mvp/mobile lint` to check the mobile app.

Adding a glyph: use the pinned archive, copy the corresponding official SVG into the atlas, and update the compatibility tests if introducing an alias. Icons are distinct from product/fitness illustration assets, muscle maps, data charts, and scannable QR codes.
