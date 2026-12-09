import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "motion/react";
import { App } from "@/app/App";
import { StoreProvider } from "@/app/store";
import { Locked } from "@/components/common";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "@/styles/globals.css";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={300}>
        <StoreProvider locked={<Locked />} loading={null}>
          <App />
        </StoreProvider>
        <Toaster position="bottom-center" />
      </TooltipProvider>
    </MotionConfig>
  </StrictMode>,
);
