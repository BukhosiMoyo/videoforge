import { useEffect } from "react";
import { useLocation } from "wouter";
import { Loader2 } from "lucide-react";
import { trpc } from "@/lib/trpc";

/**
 * Legacy bare-path redirect.
 *
 * Some external entry points (the WebDev preview, old bookmarks, search
 * engines) may land on bare paths like `/scripts` or `/roadmap` — paths that
 * existed before we made everything project-scoped. To avoid a hard 404 we
 * pick the most recent project and forward the user to the scoped equivalent
 * (e.g. `/projects/1/scripts`). If no projects exist yet, we send them to
 * the dashboard so they can create one.
 *
 * Query strings and hashes are preserved verbatim.
 */
export default function LegacyRedirect({ subpath }: { subpath: string }) {
  const [, setLocation] = useLocation();
  const { data: projects, isLoading } = trpc.projects.list.useQuery();

  useEffect(() => {
    if (isLoading) return;
    const search = window.location.search;
    const hash = window.location.hash;
    if (projects && projects.length > 0) {
      // Pick the most recently updated project (the list endpoint returns them sorted)
      const target = projects[0];
      setLocation(`/projects/${target.id}${subpath}${search}${hash}`);
    } else {
      // No projects — fall back to the dashboard
      setLocation(`/${search}${hash}`);
    }
  }, [isLoading, projects, subpath, setLocation]);

  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <Loader2 className="w-6 h-6 animate-spin text-primary" />
    </div>
  );
}
