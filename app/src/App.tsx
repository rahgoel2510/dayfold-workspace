import { MotionConfig } from "framer-motion";
import ErrorBoundary from "./components/ErrorBoundary";
import { CelebrationProvider } from "./components/fx/Celebration";
import AppShell from "./components/shell/AppShell";

export default function App() {
  return (
    <ErrorBoundary>
      {/* Honour the OS "reduce motion" setting for every animation. */}
      <MotionConfig reducedMotion="user">
        <CelebrationProvider>
          <AppShell />
        </CelebrationProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
