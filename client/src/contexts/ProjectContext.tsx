import { createContext, useContext, ReactNode } from "react";
import { useLocation, useParams } from "wouter";
import { trpc } from "@/lib/trpc";

interface Project {
  id: number;
  name: string;
  pageUrl: string | null;
  pageSlug: string | null;
  brandPrimary: string | null;
  brandSecondary: string | null;
  brandBackground: string | null;
  tone: string | null;
  targetAudience: string | null;
  conversionGoal: string | null;
  description: string | null;
  status: string | null;
}

interface ProjectContextValue {
  /** The currently active project, or null if none selected */
  activeProject: Project | null;
  /** The active project id (from URL params) */
  activeProjectId: number | null;
  /** Whether the active project is loading */
  isLoading: boolean;
  /** Navigate to a project-scoped route */
  navigateTo: (subpath: string) => void;
}

const ProjectContext = createContext<ProjectContextValue>({
  activeProject: null,
  activeProjectId: null,
  isLoading: false,
  navigateTo: () => {},
});

export function ProjectProvider({ children }: { children: ReactNode }) {
  const params = useParams<{ projectId?: string }>();
  const [, setLocation] = useLocation();

  const projectId = params.projectId ? parseInt(params.projectId, 10) : null;

  const { data: project, isLoading } = trpc.projects.get.useQuery(
    { id: projectId ?? 0 },
    { enabled: !!projectId && !isNaN(projectId) }
  );

  const navigateTo = (subpath: string) => {
    if (!projectId) return;
    setLocation(`/projects/${projectId}${subpath}`);
  };

  return (
    <ProjectContext.Provider
      value={{
        activeProject: project ?? null,
        activeProjectId: projectId,
        isLoading,
        navigateTo,
      }}
    >
      {children}
    </ProjectContext.Provider>
  );
}

export function useProject() {
  return useContext(ProjectContext);
}
