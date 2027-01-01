import React from "react";
import { createRoot } from "react-dom/client";
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { Workspace } from "./app/Workspace";
import { TooltipProvider } from "./ui/Tooltip";
import "./style.css";

const rootRoute = createRootRoute({ component: Workspace });
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/$page",
});
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
});
const router = createRouter({
  routeTree: rootRoute.addChildren([appRoute, indexRoute]),
});
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>
  </React.StrictMode>,
);
