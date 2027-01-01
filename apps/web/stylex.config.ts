import type { UserOptions } from "@stylexjs/unplugin";

// The document reset must precede StyleX in both development injection and
// extracted production CSS. Feature CSS is removed as its owners migrate.
export const stylexOptions = {
  useCSSLayers: { before: ["reset"] },
} satisfies Partial<UserOptions>;
