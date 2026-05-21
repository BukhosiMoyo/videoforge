import { trpc } from "@/lib/trpc";
import { useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { CheckCircle2, Clapperboard, Film, ArrowRight, Zap, Sparkles, Play, Loader2, ExternalLink, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import AIScriptGenerationDialog from "@/components/AIScriptGenerationDialog";
import RoadmapBuilder from "@/components/RoadmapBuilder";

const SCRIPT_STATUS_CONFIG = {
  none:     { label: "No Script",  color: "text-muted-foreground", bg: "bg-muted/50" },
  draft:    { label: "Draft",      color: "text-amber-400",        bg: "bg-amber-400/10" },
  enhanced: { label: "Enhanced",   color: "text-sky-400",          bg: "bg-sky-400/10" },
  approved: { label: "Approved",   color: "text-emerald-400",      bg: "bg-emerald-400/10" },
};

const RENDER_STATUS_CONFIG = {
  none:      { label: "No Video",  color: "text-muted-foreground", bg: "bg-muted/50" },
  queued:    { label: "Queued",    color: "text-sky-400",          bg: "bg-sky-400/10" },
  rendering: { label: "Rendering", color: "text-amber-400",        bg: "bg-amber-400/10" },
  complete:  { label: "Complete",  color: "text-emerald-400",      bg: "bg-emerald-400/10" },
};

export default function Roadmap() {
  const params = useParams<{ projectId: string }>();
  const projectId = parseInt(params.projectId ?? "0", 10);
  const [, setLocation] = useLocation();
  const { data: pages = [], isLoading } = trpc.roadmap.listByProject.useQuery(
    { projectId },
    { enabled: !!projectId }
  );
  const utils = trpc.useUtils();
  const { data: batchStatus } = trpc.batchRenders.symaxxRoadmapStatus.useQuery(
    { projectId },
    {
      enabled: projectId === 1,
      refetchInterval: 10_000,
    }
  );
  const startBatchMutation = trpc.batchRenders.startSymaxxRoadmap.useMutation({
    onSuccess: () => {
      utils.batchRenders.symaxxRoadmapStatus.invalidate({ projectId });
    },
  });
  const [aiDialogPage, setAiDialogPage] = useState<{ id: number; pageName: string; pageUrl: string | null } | null>(null);
  const [showBuilder, setShowBuilder] = useState(false);

  useEffect(() => {
    setAiDialogPage(null);
    setShowBuilder(false);
  }, [projectId]);

  const complete = pages.filter(p => p.renderStatus === "complete" || p.video).length;
  const total = pages.length;
  const pct = total > 0 ? Math.round((complete / total) * 100) : 0;

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Video Roadmap</h1>
          <p className="text-muted-foreground text-sm mt-1">Plan and track video production for this project</p>
        </div>

      </div>

      {/* Progress Overview */}
      {pages.length > 0 && (
        <div className="glass-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-bold text-lg">{complete} of {total} videos complete</p>
              <p className="text-sm text-muted-foreground">{pct}% of roadmap done</p>
            </div>
            <div className="text-right">
              <p className="text-3xl font-bold text-primary">{pct}%</p>
            </div>
          </div>
          <Progress value={pct} className="h-2" />
          <div className="grid grid-cols-3 gap-4 pt-1">
            {[
              { label: "Scripts Ready", value: pages.filter(p => p.scriptStatus === "approved" || p.scriptStatus === "draft").length, color: "text-sky-400" },
              { label: "Rendering", value: pages.filter(p => p.renderStatus === "rendering" || p.renderStatus === "queued").length, color: "text-amber-400" },
              { label: "Complete", value: complete, color: "text-emerald-400" },
            ].map(s => (
              <div key={s.label} className="text-center">
                <p className={`text-xl font-bold ${s.color}`}>{s.value}</p>
                <p className="text-xs text-muted-foreground">{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {batchStatus?.enabled && (
        <div className="glass-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="font-bold text-lg">Roadmap batch</p>
                {batchStatus.running && <Loader2 className="w-4 h-4 text-primary animate-spin" />}
              </div>
              <p className="text-sm text-muted-foreground">
                {batchStatus.current
                  ? `${batchStatus.current.title} · ${batchStatus.current.jobProgress ?? 0}%`
                  : batchStatus.running
                    ? "Running"
                    : "Idle"}
              </p>
            </div>
            <Button
              size="sm"
              className="shrink-0 gap-1.5 text-xs h-8"
              disabled={batchStatus.running || startBatchMutation.isPending}
              onClick={() => startBatchMutation.mutate({ projectId })}
            >
              {batchStatus.running || startBatchMutation.isPending
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : <Play className="w-3.5 h-3.5" />}
              Create all
            </Button>
          </div>
          <Progress value={batchStatus.percent} className="h-2" />
          <div className="grid grid-cols-4 gap-4 pt-1">
            {[
              { label: "Done", value: batchStatus.completed + batchStatus.skipped, color: "text-emerald-400" },
              { label: "Rendering", value: batchStatus.current ? 1 : 0, color: "text-amber-400" },
              { label: "Failed", value: batchStatus.failed, color: "text-destructive" },
              { label: "Total", value: batchStatus.total, color: "text-sky-400" },
            ].map(s => (
              <div key={s.label} className="text-center">
                <p className={`text-xl font-bold ${s.color}`}>{s.value}</p>
                <p className="text-xs text-muted-foreground">{s.label}</p>
              </div>
            ))}
          </div>
          {batchStatus.current?.stageMessage && (
            <p className="text-xs text-muted-foreground truncate">
              {batchStatus.current.stageMessage}
            </p>
          )}
        </div>
      )}

      {/* Pages List */}
      {isLoading ? (
        <div className="space-y-3">{[...Array(5)].map((_, i) => <div key={i} className="h-20 shimmer rounded-xl" />)}</div>
      ) : pages.length === 0 ? (
        <RoadmapBuilder projectId={projectId} />
      ) : (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs h-8"
              onClick={() => setShowBuilder((current) => !current)}
            >
              <Plus className="w-3.5 h-3.5" />
              Add pages
            </Button>
          </div>
          {showBuilder && <RoadmapBuilder projectId={projectId} />}
          {pages.map((page, index) => {
            const scriptCfg = SCRIPT_STATUS_CONFIG[page.scriptStatus as keyof typeof SCRIPT_STATUS_CONFIG] ?? SCRIPT_STATUS_CONFIG.none;
            const renderCfg = page.video
              ? RENDER_STATUS_CONFIG.complete
              : RENDER_STATUS_CONFIG[page.renderStatus as keyof typeof RENDER_STATUS_CONFIG] ?? RENDER_STATUS_CONFIG.none;
            const isComplete = page.renderStatus === "complete" || !!page.video;
            const videoHref = page.video
              ? page.video.localPath
                ? `/api/videos/stream/${page.video.id}`
                : page.video.storageKey
                  ? `/manus-storage/${page.video.storageKey}`
                  : `/projects/${projectId}/library`
              : null;

            return (
              <div key={page.id} className={`glass-card p-5 transition-all ${isComplete ? "border-emerald-400/20" : ""}`}>
                <div className="flex items-center gap-4">
                  {/* Priority */}
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isComplete ? "bg-emerald-400/10" : "bg-muted/50"
                  }`}>
                    {isComplete
                      ? <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                      : <span className="text-sm font-bold text-muted-foreground">{page.priority}</span>
                    }
                  </div>

                  {/* Page Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-sm">{page.pageName}</h3>
                      {!page.pageUrl && page.pageSlug && (
                        <span className="text-[10px] font-mono text-muted-foreground">/{page.pageSlug}</span>
                      )}
                    </div>
                    {page.pageUrl && (
                      <a
                        href={page.pageUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 flex items-center gap-1 text-xs font-mono text-muted-foreground hover:text-primary break-all"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        {page.pageUrl}
                      </a>
                    )}
                    {page.notes && (
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{page.notes}</p>
                    )}
                  </div>

                  {/* Status Badges */}
                  <div className="flex items-center gap-2 shrink-0">
                    <div className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full ${scriptCfg.bg} ${scriptCfg.color}`}>
                      <Clapperboard className="w-3 h-3" />
                      {scriptCfg.label}
                    </div>
                    <div className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full ${renderCfg.bg} ${renderCfg.color}`}>
                      <Film className="w-3 h-3" />
                      {renderCfg.label}
                    </div>
                    {videoHref && (
                      <a
                        href={videoHref}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-400/10 text-emerald-400 hover:bg-emerald-400/15"
                      >
                        <Play className="w-3 h-3" />
                        Video
                      </a>
                    )}
                  </div>

                  {/* Action */}
                  <Button
                    variant={page.scriptStatus === "none" ? "default" : "ghost"}
                    size="sm"
                    className={
                      page.scriptStatus === "none"
                        ? "shrink-0 gap-1.5 text-xs h-8 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-sm shadow-blue-500/20"
                        : "shrink-0 gap-1.5 text-xs h-8"
                    }
                    onClick={() => {
                      if (page.scriptStatus === "none") {
                        setAiDialogPage({ id: page.id, pageName: page.pageName, pageUrl: page.pageUrl ?? null });
                      } else if (page.renderStatus === "none" || page.renderStatus === "queued") {
                        setLocation(`/projects/${projectId}/render`);
                      } else {
                        setLocation(`/projects/${projectId}/library`);
                      }
                    }}
                  >
                    {page.scriptStatus === "none" ? (
                      <><Sparkles className="w-3.5 h-3.5" /> Generate Script</>
                    ) : page.renderStatus === "none" ? (
                      <><Zap className="w-3.5 h-3.5" /> Queue Render</>
                    ) : (
                      <><ArrowRight className="w-3.5 h-3.5" /> View</>
                    )}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* AI Script Generation Dialog */}
      {aiDialogPage && (
        <AIScriptGenerationDialog
          open={!!aiDialogPage}
          onOpenChange={(v) => { if (!v) setAiDialogPage(null); }}
          projectId={projectId}
          roadmapPageId={aiDialogPage.id}
          pageName={aiDialogPage.pageName}
          pageUrl={aiDialogPage.pageUrl}
        />
      )}
    </div>
  );
}
