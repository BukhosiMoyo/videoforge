import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { ProjectProvider } from "./contexts/ProjectContext";
import DashboardLayout from "./components/DashboardLayout";

// Global pages
import Dashboard from "./pages/Dashboard";

// Project-scoped pages
import ProjectOverview from "./pages/ProjectOverview";
import ScriptStudio from "./pages/ScriptStudio";
import ScriptEditor from "./pages/ScriptEditor";
import Voices from "./pages/Voices";
import RenderQueue from "./pages/RenderQueue";
import VideoLibrary from "./pages/VideoLibrary";
import Roadmap from "./pages/Roadmap";
import Presenter from "./pages/Presenter";
import ProjectSettings from "./pages/ProjectSettings";
import LegacyRedirect from "./components/LegacyRedirect";

/**
 * Wrap every project-scoped page in ProjectProvider so context is always
 * available regardless of which sub-route is matched.
 */
function WithProject({ component: Component }: { component: React.ComponentType }) {
  return (
    <ProjectProvider>
      <Component />
    </ProjectProvider>
  );
}

function Router() {
  return (
    <DashboardLayout>
      {/*
        Flat route list — wouter matches the FIRST route whose pattern fits the
        current URL. All project sub-routes are listed explicitly so they are
        found before the catch-all NotFound.
      */}
      <Switch>
        {/* Global dashboard */}
        <Route path="/" component={Dashboard} />

        {/* Project sub-routes — must come BEFORE the bare /projects/:projectId route */}
        <Route path="/projects/:projectId/scripts/:scriptId">
          {() => <WithProject component={ScriptEditor} />}
        </Route>
        <Route path="/projects/:projectId/scripts">
          {() => <WithProject component={ScriptStudio} />}
        </Route>
        <Route path="/projects/:projectId/voices">
          {() => <WithProject component={Voices} />}
        </Route>
        <Route path="/projects/:projectId/render">
          {() => <WithProject component={RenderQueue} />}
        </Route>
        <Route path="/projects/:projectId/library">
          {() => <WithProject component={VideoLibrary} />}
        </Route>
        <Route path="/projects/:projectId/roadmap">
          {() => <WithProject component={Roadmap} />}
        </Route>
        <Route path="/projects/:projectId/presenter">
          {() => <WithProject component={Presenter} />}
        </Route>
        <Route path="/projects/:projectId/settings">
          {() => <WithProject component={ProjectSettings} />}
        </Route>

        {/* Project overview — bare /projects/:id */}
        <Route path="/projects/:projectId">
          {() => <WithProject component={ProjectOverview} />}
        </Route>

        {/*
          Legacy bare paths — redirect to the most recent project's scoped path.
          Catches stale bookmarks, the WebDev preview's default landing URL,
          and any external links from before routes became project-scoped.
        */}
        <Route path="/scripts">{() => <LegacyRedirect subpath="/scripts" />}</Route>
        <Route path="/voices">{() => <LegacyRedirect subpath="/voices" />}</Route>
        <Route path="/render">{() => <LegacyRedirect subpath="/render" />}</Route>
        <Route path="/library">{() => <LegacyRedirect subpath="/library" />}</Route>
        <Route path="/roadmap">{() => <LegacyRedirect subpath="/roadmap" />}</Route>
        <Route path="/presenter">{() => <LegacyRedirect subpath="/presenter" />}</Route>
        <Route path="/settings">{() => <LegacyRedirect subpath="/settings" />}</Route>
        <Route path="/render-queue">{() => <LegacyRedirect subpath="/render" />}</Route>

        {/* Fallbacks */}
        <Route path="/404" component={NotFound} />
        <Route component={NotFound} />
      </Switch>
    </DashboardLayout>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
