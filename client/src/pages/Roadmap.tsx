import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { useLocation, useParams } from "wouter";
import { Map, CheckCircle2, Circle, Clock, Clapperboard, Film, ArrowRight, Zap, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import AIScriptGenerationDialog from "@/components/AIScriptGenerationDialog";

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

  // Auto-seed roadmap pages for this project on first visit (idempotent — skips if already seeded)
  const seedMutation = trpc.roadmap.seedForProject.useMutation({
    onSuccess: () => utils.roadmap.listByProject.invalidate({ projectId }),
  });
  const [seedTriggered, setSeedTriggered] = useState(false);
  const [aiDialogPage, setAiDialogPage] = useState<{ id: number; pageName: string; pageUrl: string | null } | null>(null);
  if (!isLoading && pages.length === 0 && projectId > 0 && !seedTriggered && !seedMutation.isPending) {
    setSeedTriggered(true);
    seedMutation.mutate({ projectId });
  }

  const complete = pages.filter(p => p.renderStatus === "complete").length;
  const total = pages.length || 10;
  const pct = Math.round((complete / total) * 100);

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">10-Page Roadmap</h1>
          <p className="text-muted-foreground text-sm mt-1">Track video production progress across all priority pages</p>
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

      {/* Pages List */}
      {isLoading ? (
        <div className="space-y-3">{[...Array(5)].map((_, i) => <div key={i} className="h-20 shimmer rounded-xl" />)}</div>
      ) : pages.length === 0 ? (
        <div className="glass-card p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
            <Map className="w-7 h-7 text-primary" />
          </div>
          <div>
            <h3 className="font-bold text-lg">Roadmap not initialised</h3>
            <p className="text-sm text-muted-foreground mt-1">Click the button above to load the 10 priority pages for Symaxx.</p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {pages.map((page, index) => {
            const scriptCfg = SCRIPT_STATUS_CONFIG[page.scriptStatus as keyof typeof SCRIPT_STATUS_CONFIG] ?? SCRIPT_STATUS_CONFIG.none;
            const renderCfg = RENDER_STATUS_CONFIG[page.renderStatus as keyof typeof RENDER_STATUS_CONFIG] ?? RENDER_STATUS_CONFIG.none;
            const isComplete = page.renderStatus === "complete";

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
                      {page.pageSlug && (
                        <span className="text-[10px] font-mono text-muted-foreground">/{page.pageSlug}</span>
                      )}
                    </div>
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
