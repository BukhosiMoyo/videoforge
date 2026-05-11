import { useEffect, useState } from "react";
import { useParams, useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Clapperboard,
  Film,
  FileText,
  Mic2,
  Zap,
  Map,
  Globe,
  FolderOpen,
  ArrowRight,
  Plus,
  Settings,
  Loader2,
  Lightbulb,
  CheckCircle2,
  Clock,
  Sparkles,
} from "lucide-react";
import CreateVideoWizard from "@/components/CreateVideoWizard";

export default function ProjectOverview() {
  const params = useParams<{ projectId: string }>();
  const projectId = parseInt(params.projectId ?? "0", 10);
  const [, setLocation] = useLocation();
  const [showWizard, setShowWizard] = useState(false);

  const { data: project, isLoading: projectLoading } = trpc.projects.get.useQuery(
    { id: projectId },
    { enabled: !!projectId }
  );
  const { data: scripts = [] } = trpc.scripts.listByProject.useQuery(
    { projectId },
    { enabled: !!projectId }
  );
  const { data: videos = [] } = trpc.videos.listByProject.useQuery(
    { projectId },
    { enabled: !!projectId }
  );
  const { data: renderJobs = [] } = trpc.renderJobs.listByProject.useQuery(
    { projectId },
    { enabled: !!projectId }
  );
  const { data: roadmap = [] } = trpc.roadmap.listByProject.useQuery(
    { projectId },
    { enabled: !!projectId }
  );

  const go = (subpath: string) => setLocation(`/projects/${projectId}${subpath}`);

  if (projectLoading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[50vh]">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="p-8 text-center">
        <p className="text-muted-foreground">Project not found.</p>
        <Button variant="ghost" onClick={() => setLocation("/")} className="mt-4">
          Back to Dashboard
        </Button>
      </div>
    );
  }

  const brandColor = project.brandPrimary ?? "#7C3AED";
  const activeRenders = renderJobs.filter(j => j.status === "rendering" || j.status === "queued").length;
  const roadmapComplete = roadmap.filter(p => p.renderStatus === "complete").length;

  const quickActions = [
    { icon: FileText, label: "Script Studio", desc: `${scripts.length} script${scripts.length !== 1 ? "s" : ""}`, path: "/scripts", color: "text-primary" },
    { icon: Mic2, label: "Voices", desc: "Voice settings", path: "/voices", color: "text-emerald-400" },
    { icon: Zap, label: "Render Queue", desc: `${activeRenders} active`, path: "/render", color: "text-amber-400" },
    { icon: Film, label: "Video Library", desc: `${videos.length} video${videos.length !== 1 ? "s" : ""}`, path: "/library", color: "text-sky-400" },
    { icon: Map, label: "Roadmap", desc: `${roadmapComplete}/${roadmap.length} complete`, path: "/roadmap", color: "text-violet-400" },
    { icon: Clapperboard, label: "Presenter", desc: "Upload & configure", path: "/presenter", color: "text-rose-400" },
  ];

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Project header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-4">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: `${brandColor}20` }}
          >
            <FolderOpen className="w-7 h-7" style={{ color: brandColor }} />
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <h1 className="text-2xl font-bold tracking-tight">{project.name}</h1>
              <Badge
                variant="outline"
                className={project.status === "active" ? "border-green-500/30 text-green-400 text-xs" : "text-xs"}
              >
                {project.status ?? "active"}
              </Badge>
            </div>
            {project.description && (
              <p className="text-sm text-muted-foreground">{project.description}</p>
            )}
            <div className="flex items-center gap-4 mt-1.5">
              {project.websiteUrl && (
                <a
                  href={project.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
                  onClick={e => e.stopPropagation()}
                >
                  <Globe className="w-3 h-3" />
                  {project.websiteUrl.replace(/^https?:\/\//, "")}
                </a>
              )}
              {project.tone && (
                <span className="text-xs text-muted-foreground capitalize">{project.tone} tone</span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            onClick={() => setShowWizard(true)}
            className="gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-md shadow-blue-500/20"
          >
            <Sparkles className="w-4 h-4" />
            Create Video
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => go("/settings")}
            className="gap-2"
          >
            <Settings className="w-4 h-4" />
            Settings
          </Button>
        </div>
        <CreateVideoWizard open={showWizard} onOpenChange={setShowWizard} projectId={projectId} />
      </div>

      {/* Quick action grid */}
      <div>
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-4">Production Tools</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {quickActions.map(action => (
            <button
              key={action.path}
              onClick={() => go(action.path)}
              className="group glass-card p-4 text-left hover:border-blue-500/30 hover:bg-blue-500/5 hover:shadow-md hover:shadow-blue-500/10 transition-all flex flex-col gap-2"
            >
              <action.icon className={`w-5 h-5 ${action.color}`} />
              <div>
                <p className="text-xs font-semibold group-hover:text-blue-300 transition-colors">{action.label}</p>
                <p className="text-[11px] text-muted-foreground">{action.desc}</p>
              </div>
              <ArrowRight className="w-3 h-3 text-muted-foreground/40 group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all mt-auto self-end" />
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Roadmap */}
        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-sm font-semibold">Video Roadmap</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => go("/roadmap")} className="text-xs gap-1 h-7">
              View all <ArrowRight className="w-3 h-3" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {roadmap.length === 0 ? (
              <div className="text-sm text-muted-foreground py-4 text-center">
                No roadmap pages yet.{" "}
                <button onClick={() => go("/roadmap")} className="text-primary hover:underline">
                  Set up your roadmap
                </button>
              </div>
            ) : (
              roadmap.slice(0, 5).map(page => (
                <div key={page.id} className="flex items-center gap-3 py-1.5">
                  <span className="text-xs text-muted-foreground w-4 shrink-0">{page.priority}</span>
                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-medium truncate block">{page.pageName}</span>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <RoadmapBadge status={page.scriptStatus ?? "none"} type="script" />
                    <RoadmapBadge status={page.renderStatus ?? "none"} type="render" />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Recent scripts */}
        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-sm font-semibold">Scripts</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => go("/scripts")} className="text-xs gap-1 h-7">
              View all <ArrowRight className="w-3 h-3" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {scripts.length === 0 ? (
              <div className="flex flex-col items-center py-6 gap-3">
                <FileText className="w-8 h-8 text-muted-foreground/30" />
                <p className="text-sm text-muted-foreground">No scripts yet</p>
                <Button size="sm" onClick={() => go("/scripts")} className="text-xs gap-1">
                  <Plus className="w-3 h-3" />
                  Create first script
                </Button>
              </div>
            ) : (
              scripts.slice(0, 5).map(script => (
                <div
                  key={script.id}
                  className="flex items-center gap-3 py-1.5 cursor-pointer hover:bg-accent/30 rounded-lg px-2 -mx-2 transition-colors"
                  onClick={() => setLocation(`/projects/${projectId}/scripts/${script.id}`)}
                >
                  <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span className="text-sm font-medium flex-1 truncate">{script.title}</span>
                  <ScriptStatusBadge status={script.status ?? "draft"} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Content suggestions panel (shown when websiteUrl is set) */}
      {project.websiteUrl && (
        <ContentSuggestionsPanel projectId={projectId} websiteUrl={project.websiteUrl} onCreateScript={() => go("/scripts")} />
      )}
    </div>
  );
}

function RoadmapBadge({ status, type }: { status: string; type: "script" | "render" }) {
  const label = status === "none"
    ? type === "script" ? "No script" : "No video"
    : status;
  const cls =
    status === "complete" || status === "approved" ? "status-badge status-complete" :
    status === "draft" || status === "rendering" ? "status-badge status-rendering" :
    status === "queued" ? "status-badge status-queued" :
    "status-badge status-draft";
  return <span className={cls}>{label}</span>;
}

function ScriptStatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    approved: "bg-emerald-500/15 text-emerald-400 border-emerald-500/20",
    enhanced: "bg-sky-500/15 text-sky-400 border-sky-500/20",
    draft: "bg-amber-500/15 text-amber-400 border-amber-500/20",
    archived: "bg-muted text-muted-foreground border-border",
  };
  return (
    <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${map[status] ?? map.draft}`}>
      {status}
    </Badge>
  );
}

function ContentSuggestionsPanel({
  projectId,
  websiteUrl,
  onCreateScript,
}: {
  projectId: number;
  websiteUrl: string;
  onCreateScript: () => void;
}) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [suggestions, setSuggestions] = useState<Array<{ page: string; title: string; hook: string }>>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSuggestions([]);
    setError(null);
    setIsGenerating(false);
  }, [projectId]);

  const generateSuggestions = trpc.projects.suggestVideoIdeas.useMutation({
    onMutate: () => { setIsGenerating(true); setError(null); },
    onSuccess: (data) => {
      setSuggestions(data);
      setIsGenerating(false);
    },
    onError: (e) => {
      setError(e.message);
      setIsGenerating(false);
    },
  });

  return (
    <Card className="bg-card border-blue-500/20 bg-gradient-to-br from-blue-950/20 to-transparent">
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-gradient-to-br from-blue-500/20 to-indigo-500/10 border border-blue-500/20 flex items-center justify-center">
            <Lightbulb className="w-3.5 h-3.5 text-blue-400" />
          </div>
          <CardTitle className="text-sm font-semibold">AI Video Suggestions</CardTitle>
        </div>
        {suggestions.length === 0 && !isGenerating && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => generateSuggestions.mutate({ projectId })}
            className="text-xs gap-1 h-7"
          >
            <Zap className="w-3 h-3" />
            Analyse website
          </Button>
        )}
        {suggestions.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => generateSuggestions.mutate({ projectId })}
            className="text-xs gap-1 h-7"
          >
            Refresh
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {isGenerating && (
          <div className="flex items-center gap-3 py-4 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
            Analysing {websiteUrl.replace(/^https?:\/\//, "")} and generating video ideas…
          </div>
        )}
        {error && (
          <p className="text-sm text-destructive py-2">{error}</p>
        )}
        {!isGenerating && suggestions.length === 0 && !error && (
          <div className="text-sm text-muted-foreground py-2">
            Click <strong>Analyse website</strong> to let the AI scan your sitemap and suggest the best pages to create videos for.
          </div>
        )}
        {suggestions.length > 0 && (
          <div className="space-y-3">
            {suggestions.map((s, i) => (
              <div key={i} className="flex items-start gap-3 p-3 rounded-lg bg-accent/20 hover:bg-accent/30 transition-colors">
                <div className="w-6 h-6 rounded-full bg-gradient-to-br from-blue-500/25 to-indigo-500/15 border border-blue-500/20 flex items-center justify-center shrink-0 mt-0.5">
                  <span className="text-[10px] font-bold text-blue-400">{i + 1}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold">{s.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{s.hook}</p>
                  <p className="text-[11px] text-muted-foreground/60 mt-1 font-mono">{s.page}</p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={onCreateScript}
                  className="text-xs gap-1 h-7 shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  Script
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
