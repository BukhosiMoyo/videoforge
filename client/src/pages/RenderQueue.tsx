import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useLocation, useParams } from "wouter";
import { Zap, Plus, RefreshCw, Clock, CheckCircle2, XCircle, Loader2, Film, Monitor, Smartphone, Square, Check, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils";

type FormatValue = "16:9" | "9:16" | "1:1";

const FORMAT_OPTIONS: { value: FormatValue; label: string; icon: typeof Monitor; desc: string; optional?: boolean }[] = [
  { value: "16:9", label: "16:9 Landscape", icon: Monitor, desc: "1920×1080 Full HD" },
  { value: "9:16", label: "9:16 Vertical", icon: Smartphone, desc: "1080×1920 Vertical" },
  { value: "1:1", label: "1:1 Square", icon: Square, desc: "1080×1080 Square", optional: true },
];

const QUALITY_OPTIONS: { value: string; label: string; desc: string; tag: string; tagColor: string; warning?: string }[] = [
  {
    value: "preview",
    label: "Quick Layout Preview",
    desc: "2 FPS — fastest render for checking layout and text placement",
    tag: "FAST",
    tagColor: "sky",
    warning: "Not a watchable video — layout check only",
  },
  {
    value: "draft",
    label: "Draft Video",
    desc: "12 FPS — watchable internal review version",
    tag: "REVIEW",
    tagColor: "amber",
  },
  {
    value: "high",
    label: "High Quality Export",
    desc: "24 FPS — final export for posting or client delivery",
    tag: "FINAL",
    tagColor: "emerald",
  },
];

const QUALITY_LABEL_MAP: Record<string, string> = {
  preview: "Layout Preview",
  draft: "Draft",
  high: "High Quality",
};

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
  const [form, setForm] = useState<{ scriptId: string; formats: FormatValue[]; quality: string }>({
    scriptId: "",
    formats: ["16:9", "9:16"],
    quality: "high",
  });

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

  const createBatchMutation = trpc.renderJobs.createBatch.useMutation({
    onSuccess: (result) => {
      utils.renderJobs.listByProject.invalidate({ projectId });
      setShowCreate(false);
      setForm({ scriptId: "", formats: ["16:9", "9:16"], quality: "high" });
      const count = result.count;
      toast.success(`${count} render job${count > 1 ? "s" : ""} queued`);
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

  const toggleFormat = (value: FormatValue) => {
    setForm(f => {
      if (f.formats.includes(value)) {
        if (f.formats.length <= 1) return f;
        return { ...f, formats: f.formats.filter(v => v !== value) };
      }
      return { ...f, formats: [...f.formats, value] };
    });
  };

  const handleCreate = () => {
    if (!form.scriptId) { toast.error("Select a script"); return; }
    if (form.formats.length === 0) { toast.error("Select at least one format"); return; }
    createBatchMutation.mutate({
      projectId,
      scriptId: parseInt(form.scriptId),
      formats: form.formats,
      quality: form.quality as "preview" | "draft" | "high",
    });
  };

  const activeJobs = jobs.filter(j => j.status === "rendering" || j.status === "queued");
  const completedJobs = jobs.filter(j => j.status === "complete");
  const failedJobs = jobs.filter(j => j.status === "failed");

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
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
            const qualityLabel = QUALITY_LABEL_MAP[job.quality ?? "high"] ?? job.quality;
            const isPreview = job.quality === "preview";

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
                        {formatOpt?.label ?? job.format}
                      </div>
                      <span className={cn(
                        "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                        isPreview ? "bg-sky-500/20 text-sky-400" :
                        job.quality === "draft" ? "bg-amber-500/20 text-amber-400" :
                        "bg-emerald-500/20 text-emerald-400"
                      )}>
                        {qualityLabel}
                      </span>
                      {isPreview && (
                        <span className="text-[10px] text-amber-400/80 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" />
                          Layout only
                        </span>
                      )}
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
        <DialogContent className="bg-card border-border max-w-lg">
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

            {/* Multi-format checkboxes */}
            <div className="space-y-1.5">
              <Label>Export Formats</Label>
              <p className="text-xs text-muted-foreground">Select one or more. A separate render job is created for each.</p>
              <div className="grid grid-cols-3 gap-2">
                {FORMAT_OPTIONS.map(opt => {
                  const FmtIcon = opt.icon;
                  const checked = form.formats.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      onClick={() => toggleFormat(opt.value)}
                      className={cn(
                        "p-3 rounded-xl border text-left transition-all relative",
                        checked ? "border-primary bg-primary/10" : "border-border hover:border-primary/30"
                      )}
                    >
                      <div className={cn(
                        "absolute top-2 right-2 w-4 h-4 rounded border flex items-center justify-center transition-all",
                        checked ? "bg-primary border-primary" : "border-muted-foreground/40"
                      )}>
                        {checked && <Check className="w-3 h-3 text-white" />}
                      </div>
                      <FmtIcon className={cn("w-5 h-5 mb-1.5", checked ? "text-primary" : "text-muted-foreground")} />
                      <p className="text-xs font-semibold">{opt.label}</p>
                      <p className="text-[10px] text-muted-foreground">{opt.desc}</p>
                      {opt.optional && <p className="text-[9px] text-muted-foreground/60 italic mt-0.5">Optional</p>}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quality radio cards */}
            <div className="space-y-1.5">
              <Label>Render Quality</Label>
              <div className="space-y-2">
                {QUALITY_OPTIONS.map(opt => {
                  const active = form.quality === opt.value;
                  return (
                    <button
                      key={opt.value}
                      onClick={() => setForm(f => ({ ...f, quality: opt.value }))}
                      className={cn(
                        "w-full p-3 rounded-xl border text-left flex flex-col gap-1 transition-all",
                        active
                          ? opt.tagColor === "sky" ? "border-sky-500/60 bg-sky-500/10"
                          : opt.tagColor === "amber" ? "border-amber-500/60 bg-amber-500/10"
                          : "border-emerald-500/60 bg-emerald-500/10"
                          : "border-border hover:border-white/20"
                      )}
                    >
                      <div className="flex items-center gap-2.5">
                        <div className={cn(
                          "w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center shrink-0",
                          active
                            ? opt.tagColor === "sky" ? "border-sky-400 bg-sky-400"
                            : opt.tagColor === "amber" ? "border-amber-400 bg-amber-400"
                            : "border-emerald-400 bg-emerald-400"
                            : "border-muted-foreground/40"
                        )}>
                          {active && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold">{opt.label}</p>
                          <span className={cn(
                            "text-[9px] font-bold px-1.5 py-0.5 rounded-full",
                            opt.tagColor === "sky" ? "bg-sky-500/20 text-sky-400"
                            : opt.tagColor === "amber" ? "bg-amber-500/20 text-amber-400"
                            : "bg-emerald-500/20 text-emerald-400"
                          )}>{opt.tag}</span>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground ml-6">{opt.desc}</p>
                      {opt.warning && active && (
                        <div className="flex items-center gap-2 text-xs text-amber-400 bg-amber-500/10 rounded-lg px-3 py-1.5 mt-1 ml-6">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          {opt.warning}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button
              onClick={handleCreate}
              disabled={createBatchMutation.isPending || scripts.length === 0 || form.formats.length === 0}
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {createBatchMutation.isPending ? "Queuing..." : `Queue ${form.formats.length} Render${form.formats.length > 1 ? "s" : ""}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
