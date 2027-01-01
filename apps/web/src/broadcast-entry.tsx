import * as stylex from "@stylexjs/stylex";
import React from "react";
import { createRoot } from "react-dom/client";
import { BroadcastOverlay } from "./broadcast/Overlay";

const styles = stylex.create({
  document: {
    backgroundColor: "transparent",
    marginBlock: 0,
    marginInline: 0,
    width: "100vw",
    height: "100vh",
    overflow: "hidden",
  },
});
const root = document.getElementById("root")!;
const classes = stylex.props(styles.document).className!.split(" ");
document.body.classList.add(...classes);
root.classList.add(...classes);
createRoot(root).render(
  <React.StrictMode>
    <BroadcastOverlay />
  </React.StrictMode>,
);
