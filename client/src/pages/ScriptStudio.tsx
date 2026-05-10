import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useLocation, useParams } from "wouter";
import { Clapperboard, Plus, ArrowRight, Clock, CheckCircle2, FileText, Zap, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";

export default function ScriptStudio() {
  const params = useParams<{ projectId: string }>();
  const projectId = parseInt(params.projectId ?? "0", 10);
  const [, setLocation] = useLocation();

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");

  const utils = trpc.useUtils();
  const { data: project } = trpc.projects.get.useQuery({ id: projectId }, { enabled: !!projectId });
  const { data: scripts = [], isLoading } = trpc.scripts.listByProject.useQuery(
    { projectId },
    { enabled: !!projectId }
  );

  const createMutation = trpc.scripts.create.useMutation({
    onSuccess: (newScript) => {
      toast.success("Script created — opening editor...");
      setShowCreate(false);
      setTitle("");
      utils.scripts.listByProject.invalidate({ projectId });
      setLocation(`/projects/${projectId}/scripts/${newScript.id}`);
    },
    onError: (e) => toast.error(e.message),
  });

  const handleCreate = () => {
    if (!title.trim()) { toast.error("Title is required"); return; }
    createMutation.mutate({ projectId, title });
  };

  const statusIcon = (status: string) => {
    if (status === "approved") return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />;
    if (status === "enhanced") return <Zap className="w-3.5 h-3.5 text-amber-400" />;
    return <FileText className="w-3.5 h-3.5 text-muted-foreground" />;
  };

  if (isLoading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[40vh]">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Script Studio</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {project ? `${project.name} — ` : ""}
            {scripts.length} script{scripts.length !== 1 ? "s" : ""}
          </p>
        </div>
        <Button onClick={() => setShowCreate(true)} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2">
          <Plus className="w-4 h-4" />
          New Script
        </Button>
      </div>

      {/* Scripts */}
      {scripts.length === 0 ? (
        <div className="glass-card p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
            <Clapperboard className="w-7 h-7 text-primary" />
          </div>
          <div>
            <h3 className="font-bold text-lg">No scripts yet</h3>
            <p className="text-sm text-muted-foreground mt-1">
              Create your first script to start building your video for this project.
            </p>
          </div>
          <Button onClick={() => setShowCreate(true)} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2">
            <Plus className="w-4 h-4" /> New Script
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {scripts.map(script => (
            <Card
              key={script.id}
              className="bg-card border-border hover:border-primary/30 transition-all cursor-pointer group"
              onClick={() => setLocation(`/projects/${projectId}/scripts/${script.id}`)}
            >
              <CardContent className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {statusIcon(script.status ?? "draft")}
                    <span className={`status-badge status-${script.status ?? "draft"}`}>
                      {script.status ?? "draft"}
                    </span>
                  </div>
                  <ArrowRight className="w-4 h-4 text-muted-foreground/40 group-hover:text-muted-foreground transition-colors shrink-0 mt-0.5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm leading-tight">{script.title}</h3>
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground pt-1 border-t border-border/50">
                  {script.totalDurationEstimate && (
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      ~{Math.round(script.totalDurationEstimate)}s
                    </span>
                  )}
                  <span className="ml-auto">
                    {script.createdAt ? formatDistanceToNow(new Date(script.createdAt), { addSuffix: true }) : ""}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="bg-card border-border max-w-md">
          <DialogHeader>
            <DialogTitle>New Script</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Script Title</Label>
              <Input
                placeholder="e.g. AI Automation Hub — Main Script"
                value={title}
                onChange={e => setTitle(e.target.value)}
                onKeyDown={e => e.key === "Enter" && handleCreate()}
                autoFocus
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              {createMutation.isPending ? "Creating..." : "Create Script"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
