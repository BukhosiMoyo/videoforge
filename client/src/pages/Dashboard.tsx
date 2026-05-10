import { useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ProjectWizard from "@/components/ProjectWizard";
import {
  Plus,
  FolderOpen,
  Film,
  FileText,
  Globe,
  ArrowRight,
  Clapperboard,
  Zap,
} from "lucide-react";

export default function Dashboard() {
  const [, setLocation] = useLocation();
  const [showWizard, setShowWizard] = useState(false);
  const { data: projects, isLoading } = trpc.projects.list.useQuery();

  if (isLoading) {
    return (
      <div className="p-8">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-48 bg-muted rounded" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-40 bg-muted rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const hasProjects = projects && projects.length > 0;

  return (
    <div className={hasProjects ? "p-6 md:p-8 space-y-6 max-w-6xl mx-auto" : "flex flex-col min-h-screen"}>
      {/* Header — only shown when projects exist */}
      {hasProjects && (
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Studio Dashboard</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {`${projects.length} project${projects.length !== 1 ? "s" : ""} — select one to start producing`}
            </p>
          </div>
          <Button onClick={() => setShowWizard(true)} className="gap-2">
            <Plus className="w-4 h-4" />
            New Project
          </Button>
        </div>
      )}

      {/* Empty state — perfectly centred in the full available viewport */}
      {!hasProjects && (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-16 relative overflow-hidden">
          {/* Background blue glow orbs */}
          <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 rounded-full bg-blue-600/8 blur-3xl pointer-events-none" />
          <div className="absolute top-1/3 left-1/3 w-64 h-64 rounded-full bg-indigo-600/6 blur-3xl pointer-events-none" />
          <div className="absolute top-1/3 right-1/4 w-48 h-48 rounded-full bg-violet-600/5 blur-3xl pointer-events-none" />

          {/* Icon cluster */}
          <div className="relative mb-10 z-10">
            <div className="w-28 h-28 rounded-3xl bg-gradient-to-br from-blue-600/25 to-indigo-600/10 border border-blue-500/25 flex items-center justify-center shadow-2xl shadow-blue-500/15">
              <Clapperboard className="w-14 h-14 text-blue-400" />
            </div>
            <div className="absolute -top-3 -right-3 w-9 h-9 rounded-full bg-indigo-500/25 border border-indigo-400/30 flex items-center justify-center shadow-md">
              <Zap className="w-4 h-4 text-indigo-300" />
            </div>
          </div>

          {/* Copy */}
          <h2 className="text-3xl font-bold tracking-tight mb-4">Create your first project</h2>
          <p className="text-muted-foreground max-w-lg mb-3 leading-relaxed text-base">
            Everything in VideoForge is organised around projects. A project represents one website or brand you are creating videos for.
          </p>
          <p className="text-muted-foreground max-w-md mb-10 leading-relaxed text-sm">
            Once you create a project, VideoForge can analyse your website, suggest video ideas for each page, and keep all your scripts, voices, and rendered videos organised in one place.
          </p>

          {/* CTA */}
          <Button
            size="lg"
            onClick={() => setShowWizard(true)}
            className="gap-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white border-0 px-10 h-13 text-base font-semibold shadow-xl shadow-blue-500/25 hover:shadow-blue-500/40 transition-all"
          >
            <Plus className="w-5 h-5" />
            Create your first project
          </Button>
          <p className="text-xs text-muted-foreground mt-4 opacity-70">Takes about 2 minutes to set up</p>

          {/* Feature hints */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-14 max-w-2xl w-full">
            {[
              { icon: Globe, title: "Sitemap analysis", desc: "Paste your website URL and VideoForge maps every page automatically" },
              { icon: FileText, title: "AI script writing", desc: "Generate scene-by-scene scripts tailored to each page and audience" },
              { icon: Film, title: "Local video renders", desc: "Render 16:9, 9:16, and 1:1 videos locally — no cloud upload needed" },
            ].map(({ icon: Icon, title, desc }) => (
              <div key={title} className="rounded-xl border border-blue-500/15 bg-blue-500/5 p-5 text-left hover:border-blue-500/30 hover:bg-blue-500/10 transition-all">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500/20 to-indigo-500/10 border border-blue-500/20 flex items-center justify-center mb-3">
                  <Icon className="w-4 h-4 text-blue-400" />
                </div>
                <p className="text-sm font-semibold mb-1">{title}</p>
                <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Project grid */}
      {hasProjects && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map(project => (
            <ProjectCard
              key={project.id}
              project={project}
              onClick={() => setLocation(`/projects/${project.id}`)}
            />
          ))}

          {/* Add project card */}
          <button
            onClick={() => setShowWizard(true)}
            className="group border-2 border-dashed border-border/50 rounded-xl p-6 flex flex-col items-center justify-center gap-3 hover:border-blue-500/50 hover:bg-blue-500/5 transition-all min-h-[160px] text-muted-foreground hover:text-blue-400"
          >
            <div className="w-10 h-10 rounded-full border-2 border-current flex items-center justify-center group-hover:scale-110 transition-transform">
              <Plus className="w-5 h-5" />
            </div>
            <span className="text-sm font-medium">New Project</span>
          </button>
        </div>
      )}

      {/* Project creation wizard */}
      <Dialog open={showWizard} onOpenChange={setShowWizard}>
        <DialogContent className="w-screen h-screen sm:w-[95vw] sm:h-[90vh] sm:max-w-5xl sm:max-h-[820px] sm:rounded-xl rounded-none p-0 overflow-hidden gap-0 border-0 sm:border sm:border-border/60 shadow-2xl shadow-black/40 translate-x-0 translate-y-0 top-0 left-0 sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2">
          <DialogTitle className="sr-only">Create a new project</DialogTitle>
          <ProjectWizard onClose={() => setShowWizard(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ProjectCard({
  project,
  onClick,
}: {
  project: {
    id: number;
    name: string;
    websiteUrl?: string | null;
    brandPrimary?: string | null;
    status?: string | null;
    description?: string | null;
  };
  onClick: () => void;
}) {
  const { data: scripts } = trpc.scripts.listByProject.useQuery({ projectId: project.id });
  const { data: videos } = trpc.videos.listByProject.useQuery({ projectId: project.id });

  const brandColor = project.brandPrimary ?? "#7C3AED";

  return (
    <Card
      className="group cursor-pointer hover:border-blue-500/40 transition-all hover:shadow-xl hover:shadow-blue-500/10 overflow-hidden"
      onClick={onClick}
    >
      {/* Brand colour bar */}
      <div className="h-1.5 w-full" style={{ background: brandColor }} />

      <CardContent className="p-5">
        <div className="flex items-start justify-between mb-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: `${brandColor}20` }}
          >
            <FolderOpen className="w-5 h-5" style={{ color: brandColor }} />
          </div>
          <Badge
            variant="outline"
            className={`text-xs ${project.status === "active" ? "border-green-500/30 text-green-400" : "border-muted text-muted-foreground"}`}
          >
            {project.status ?? "active"}
          </Badge>
        </div>

        <h3 className="font-semibold text-base mb-1 group-hover:text-blue-400 transition-colors truncate">
          {project.name}
        </h3>

        {project.description && (
          <p className="text-xs text-muted-foreground line-clamp-2 mb-3">
            {project.description}
          </p>
        )}

        {project.websiteUrl && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-3">
            <Globe className="w-3 h-3 shrink-0" />
            <span className="truncate">{project.websiteUrl.replace(/^https?:\/\//, "")}</span>
          </div>
        )}

        <div className="flex items-center gap-4 pt-3 border-t border-border/50">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <FileText className="w-3.5 h-3.5" />
            <span>{scripts?.length ?? 0} scripts</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Film className="w-3.5 h-3.5" />
            <span>{videos?.length ?? 0} videos</span>
          </div>
          <div className="ml-auto">
            <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
