import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useLocation, useParams } from "wouter";
import { Zap, Plus, RefreshCw, Clock, CheckCircle2, XCircle, Loader2, Film, Monitor, Smartphone, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";

const FORMAT_OPTIONS = [
  { value: "16:9", label: "16:9 — YouTube / Website", icon: Monitor, desc: "1920×1080 Full HD" },
  { value: "9:16", label: "9:16 — Reels / TikTok", icon: Smartphone, desc: "1080×1920 Vertical" },
  { value: "1:1", label: "1:1 — Square / LinkedIn", icon: Square, desc: "1080×1080 Square" },
];

const QUALITY_OPTIONS = [
  { value: "high", label: "High", desc: "Production quality, slower" },
];

type StatusKey = "queued" | "rendering" | "complete" | "failed";
const STATUS_CONFIG: Record<StatusKey, { color: string; icon: React.ElementType; label: string }> = {
  queued:    { color: "text-sky-400",     icon: Clock,        label: "Queued" },
  rendering: { color: "text-amber-400",   icon: Loader2,      label: "Rendering" },
  complete:  { color: "text-emerald-400", icon: CheckCircle2, label: "Complete" },
  failed:    { color: "text-red-400",     icon: XCircle,      label: "Failed" },
};

export default function RenderQueue() {
  const params = useParams<{ projectId: string }>();
  const projectId = parseInt(params.projectId ?? "0", 10);
  const [, setLocation] = useLocation();
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ scriptId: "", format: "16:9", quality: "high" });

  const utils = trpc.useUtils();
  const { data: jobs = [], isLoading } = trpc.renderJobs.listByProject.useQuery(
    { projectId },
    { 
      enabled: !!projectId,
      refetchInterval: (query) => {
        const data = query.state.data;
        if (!data) return 0;
        return data.some((j: any) => j.status === "queued" || j.status === "rendering") ? 2000 : 0;
      }
    }
  );
  const { data: scripts = [] } = trpc.scripts.listByProject.useQuery(
    { projectId },
    { enabled: !!projectId }
  );

  const createMutation = trpc.renderJobs.create.useMutation({
    onSuccess: () => {
      utils.renderJobs.listByProject.invalidate({ projectId });
      setShowCreate(false);
      setForm({ scriptId: "", format: "16:9", quality: "high" });
      toast.success("Render job queued");
    },
    onError: (err: { message: string }) => toast.error(err.message),
  });

  const cancelMutation = trpc.renderJobs.cancel.useMutation({
    onSuccess: () => { utils.renderJobs.listByProject.invalidate({ projectId }); toast.success("Job cancelled"); },
    onError: (err: { message: string }) => toast.error(err.message),
  });

  const retryMutation = trpc.renderJobs.retry.useMutation({
    onSuccess: () => { utils.renderJobs.listByProject.invalidate({ projectId }); toast.success("Job re-queued"); },
    onError: (err: { message: string }) => toast.error(err.message),
  });

  const handleCreate = () => {
    if (!form.scriptId) { toast.error("Select a script"); return; }
    createMutation.mutate({
      projectId,
      scriptId: parseInt(form.scriptId),
      format: form.format as "16:9" | "9:16" | "1:1",
      quality: form.quality as "draft" | "high",
    });
  };

  const activeJobs = jobs.filter(j => j.status === "rendering" || j.status === "queued");
  const completedJobs = jobs.filter(j => j.status === "complete");
  const failedJobs = jobs.filter(j => j.status === "failed");

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Render Queue</h1>
          <p className="text-muted-foreground text-sm mt-1">Track and manage video render jobs for this project</p>
        </div>
        <Button onClick={() => setShowCreate(true)} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2">
          <Plus className="w-4 h-4" />
          New Render
        </Button>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "Active", value: activeJobs.length, color: "text-amber-400" },
          { label: "Complete", value: completedJobs.length, color: "text-emerald-400" },
          { label: "Failed", value: failedJobs.length, color: "text-red-400" },
        ].map(s => (
          <div key={s.label} className="metric-card">
            <div className={`text-2xl font-bold ${s.color}`}>{s.value}</div>
            <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Explanation Banner */}
      <div className="glass-card bg-primary/5 border border-primary/20 p-4 flex gap-4 items-start">
        <div className="bg-primary/10 p-2.5 rounded-xl shrink-0">
          <Zap className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h3 className="font-semibold text-sm text-foreground">What does the Render Queue do?</h3>
          <p className="text-sm text-muted-foreground mt-1">
            The Render Queue handles the heavy lifting of video production in the background. It analyzes your script, synthesizes the AI voice narration, renders the visual scenes, and encodes the final video so you don't have to wait with the app open.
          </p>
        </div>
      </div>

      {/* Jobs List */}
      {isLoading ? (
        <div className="space-y-3">{[...Array(3)].map((_, i) => <div key={i} className="h-20 shimmer rounded-xl" />)}</div>
      ) : jobs.length === 0 ? (
        <div className="glass-card p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
            <Zap className="w-7 h-7 text-primary" />
          </div>
          <div>
            <h3 className="font-bold text-lg">No render jobs yet</h3>
            <p className="text-sm text-muted-foreground mt-1">
              {scripts.length === 0
                ? "Create and approve a script first, then queue it for rendering."
                : "Select a script below to queue your first render."}
            </p>
          </div>
          <div className="flex gap-3 justify-center">
            {scripts.length === 0 ? (
              <Button variant="outline" onClick={() => setLocation(`/projects/${projectId}/scripts`)}>
                Go to Scripts
              </Button>
            ) : (
              <Button onClick={() => setShowCreate(true)} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2">
                <Plus className="w-4 h-4" /> New Render
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {jobs.map(job => {
            const cfg = STATUS_CONFIG[(job.status as StatusKey)] ?? STATUS_CONFIG.queued;
            const Icon = cfg.icon;
            const formatOpt = FORMAT_OPTIONS.find(f => f.value === job.format);
            const FormatIcon = formatOpt?.icon ?? Film;

            return (
              <div key={job.id} className="glass-card p-5">
                <div className="flex items-start gap-4">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    job.status === "complete" ? "bg-emerald-400/10" :
                    job.status === "rendering" ? "bg-amber-400/10" :
                    job.status === "failed" ? "bg-red-400/10" : "bg-sky-400/10"
                  }`}>
                    <Icon className={`w-5 h-5 ${cfg.color} ${job.status === "rendering" ? "animate-spin" : ""}`} />
                  </div>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="font-semibold text-sm">Render Job #{job.id}</span>
                      <span className={`status-badge status-${job.status}`}>{cfg.label}</span>
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <FormatIcon className="w-3.5 h-3.5" />
                        {job.format}
                      </div>
                      <span className="text-xs text-muted-foreground capitalize">{job.quality} quality</span>
                    </div>

                    {job.status === "rendering" && (
                      <div className="space-y-1.5 mt-2">
                        <div className="flex items-center justify-between text-xs font-medium">
                          <span className="text-amber-400 flex items-center gap-1.5 capitalize">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            {job.currentStage ? job.currentStage.replace(/_/g, " ") : "Rendering"}
                          </span>
                          <span>{job.progress ?? 0}%</span>
                        </div>
                        <Progress value={job.progress ?? 0} className="h-2" />
                        
                        <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
                          <span className="truncate pr-4">{job.stageMessage || "Processing..."}</span>
                          
                          {job.startedAt && (
                            <span className="shrink-0 font-medium text-foreground">
                              {Math.floor((Date.now() - new Date(job.startedAt).getTime()) / 1000)}s
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {job.errorMessage && (
                      <p className="text-xs text-red-400 bg-red-400/10 rounded-lg px-3 py-2">{job.errorMessage}</p>
                    )}

                    <p className="text-xs text-muted-foreground">
                      {job.createdAt ? formatDistanceToNow(new Date(job.createdAt), { addSuffix: true }) : ""}
                      {job.completedAt && ` · Completed ${formatDistanceToNow(new Date(job.completedAt), { addSuffix: true })}`}
                    </p>
                  </div>

                  <div className="flex gap-2 shrink-0">
                    {job.status === "failed" && (
                      <Button variant="outline" size="sm" onClick={() => retryMutation.mutate({ id: job.id })} className="gap-1.5 text-xs h-8 border-amber-400/30 text-amber-400 hover:bg-amber-400/10">
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retry
                      </Button>
                    )}
                    {(job.status === "queued") && (
                      <Button variant="outline" size="sm" onClick={() => cancelMutation.mutate({ id: job.id })} className="gap-1.5 text-xs h-8">
                        <XCircle className="w-3.5 h-3.5" />
                        Cancel
                      </Button>
                    )}
                    {job.status === "complete" && (
                      <Button variant="outline" size="sm" onClick={() => setLocation(`/projects/${projectId}/library`)} className="gap-1.5 text-xs h-8">
                        <Film className="w-3.5 h-3.5" />
                        View
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="bg-card border-border max-w-md">
          <DialogHeader>
            <DialogTitle>New Render Job</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Script</Label>
              <Select value={form.scriptId} onValueChange={v => setForm(f => ({ ...f, scriptId: v }))}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a script" />
                </SelectTrigger>
                <SelectContent>
                  {scripts.length === 0 ? (
                    <SelectItem value="_none" disabled>No scripts yet — create one first</SelectItem>
                  ) : (
                    scripts.map(s => (
                      <SelectItem key={s.id} value={s.id.toString()}>{s.title}</SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Output Format</Label>
              <div className="grid grid-cols-3 gap-2">
                {FORMAT_OPTIONS.map(opt => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.value}
                      onClick={() => setForm(f => ({ ...f, format: opt.value }))}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        form.format === opt.value ? "border-primary bg-primary/10" : "border-border hover:border-primary/30"
                      }`}
                    >
                      <Icon className={`w-5 h-5 mb-1.5 ${form.format === opt.value ? "text-primary" : "text-muted-foreground"}`} />
                      <p className="text-xs font-semibold">{opt.value}</p>
                      <p className="text-[10px] text-muted-foreground">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Quality</Label>
              <div className="space-y-2">
                {QUALITY_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => setForm(f => ({ ...f, quality: opt.value }))}
                    className={`w-full p-3 rounded-xl border text-left flex items-center gap-3 transition-all ${
                      form.quality === opt.value ? "border-primary bg-primary/10" : "border-border hover:border-primary/30"
                    }`}
                  >
                    <div className={`w-3 h-3 rounded-full border-2 ${form.quality === opt.value ? "border-primary bg-primary" : "border-muted-foreground"}`} />
                    <div>
                      <p className="text-sm font-semibold">{opt.label}</p>
                      <p className="text-xs text-muted-foreground">{opt.desc}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending || scripts.length === 0} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              {createMutation.isPending ? "Queuing..." : "Queue Render"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
