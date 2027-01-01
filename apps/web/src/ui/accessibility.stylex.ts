import * as stylex from "@stylexjs/stylex";
/** Keep labels and live announcements accessible without affecting layout. */
export const accessibility = stylex.create({
  visuallyHidden: {
    position: "absolute",
    width: 1,
    height: 1,
    paddingBlock: 0,
    paddingInline: 0,
    marginBlock: -1,
    marginInline: -1,
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
    borderWidth: 0,
  },
});
