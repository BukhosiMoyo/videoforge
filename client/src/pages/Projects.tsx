import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { Plus, FolderOpen, MoreHorizontal, Pencil, Trash2, Film, Clapperboard, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";

const TONE_OPTIONS = [
  { value: "professional", label: "Professional" },
  { value: "conversational", label: "Conversational" },
  { value: "energetic", label: "Energetic" },
  { value: "educational", label: "Educational" },
  { value: "authoritative", label: "Authoritative" },
];

type ToneValue = "professional" | "conversational" | "energetic" | "educational" | "authoritative";

export default function Projects() {
  const [, setLocation] = useLocation();
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    name: "", pageUrl: "", pageSlug: "", description: "",
    brandPrimary: "#7C3AED", brandSecondary: "#F59E0B", brandBackground: "#0A0A14",
    tone: "professional" as ToneValue, targetAudience: "", conversionGoal: "",
  });

  const utils = trpc.useUtils();
  const { data: projects = [], isLoading } = trpc.projects.list.useQuery();

  const createMutation = trpc.projects.create.useMutation({
    onSuccess: () => {
      utils.projects.list.invalidate();
      setShowCreate(false);
      setForm({ name: "", pageUrl: "", pageSlug: "", description: "", brandPrimary: "#7C3AED", brandSecondary: "#F59E0B", brandBackground: "#0A0A14", tone: "professional", targetAudience: "", conversionGoal: "" });
      toast.success("Project created");
    },
    onError: (e) => toast.error(e.message),
  });

  const deleteMutation = trpc.projects.delete.useMutation({
    onSuccess: () => { utils.projects.list.invalidate(); toast.success("Project archived"); },
    onError: (e) => toast.error(e.message),
  });

  const handleCreate = () => {
    if (!form.name.trim()) { toast.error("Project name is required"); return; }
    createMutation.mutate(form);
  };

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Projects</h1>
          <p className="text-muted-foreground text-sm mt-1">One project per website page</p>
        </div>
        <Button onClick={() => setShowCreate(true)} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2">
          <Plus className="w-4 h-4" />
          New Project
        </Button>
      </div>

      {/* Projects Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-48 rounded-xl shimmer" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="glass-card p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
            <FolderOpen className="w-7 h-7 text-primary" />
          </div>
          <div>
            <h3 className="font-bold text-lg">No projects yet</h3>
            <p className="text-sm text-muted-foreground mt-1">Create a project for each website page you want to make a video for.</p>
          </div>
          <Button onClick={() => setShowCreate(true)} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2">
            <Plus className="w-4 h-4" />
            Create First Project
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map(project => (
            <Card
              key={project.id}
              className="bg-card border-border hover:border-primary/30 transition-all cursor-pointer group"
              onClick={() => setLocation(`/projects/${project.id}`)}
            >
              <CardContent className="p-5 space-y-4">
                {/* Brand colours */}
                <div className="flex items-center gap-2">
                  <div className="flex gap-1.5">
                    <div className="w-4 h-4 rounded-full border border-border/50" style={{ background: project.brandPrimary || "#7C3AED" }} />
                    <div className="w-4 h-4 rounded-full border border-border/50" style={{ background: project.brandSecondary || "#F59E0B" }} />
                    <div className="w-4 h-4 rounded-full border border-border/50" style={{ background: project.brandBackground || "#0A0A14" }} />
                  </div>
                  <div className="ml-auto">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild onClick={e => e.stopPropagation()}>
                        <Button variant="ghost" size="icon" className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity">
                          <MoreHorizontal className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={e => { e.stopPropagation(); setLocation(`/projects/${project.id}`); }}>
                          <Pencil className="mr-2 h-4 w-4" /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={e => { e.stopPropagation(); setLocation(`/scripts?project=${project.id}`); }}>
                          <Clapperboard className="mr-2 h-4 w-4" /> Scripts
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={e => { e.stopPropagation(); deleteMutation.mutate({ id: project.id }); }}
                        >
                          <Trash2 className="mr-2 h-4 w-4" /> Archive
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                <div>
                  <h3 className="font-bold text-base leading-tight">{project.name}</h3>
                  {project.pageSlug && (
                    <p className="text-xs text-muted-foreground mt-1 font-mono">/{project.pageSlug}</p>
                  )}
                  {project.description && (
                    <p className="text-xs text-muted-foreground mt-2 line-clamp-2">{project.description}</p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-border/50">
                  <div className="flex gap-2">
                    {project.tone && (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary capitalize">
                        {project.tone}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-muted-foreground">
                    {project.createdAt ? formatDistanceToNow(new Date(project.createdAt), { addSuffix: true }) : ""}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="bg-card border-border max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New Project</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Project Name *</Label>
              <Input placeholder="e.g. AI Automation Hub" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Page Slug</Label>
                <Input placeholder="ai-automation" value={form.pageSlug} onChange={e => setForm(f => ({ ...f, pageSlug: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Page URL</Label>
                <Input placeholder="https://symaxx.com/..." value={form.pageUrl} onChange={e => setForm(f => ({ ...f, pageUrl: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea placeholder="What this page is about..." value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} rows={2} />
            </div>
            <div className="space-y-1.5">
              <Label>Tone of Voice</Label>
              <Select value={form.tone} onValueChange={v => setForm(f => ({ ...f, tone: v as ToneValue }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TONE_OPTIONS.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Target Audience</Label>
              <Input placeholder="e.g. South African business owners" value={form.targetAudience} onChange={e => setForm(f => ({ ...f, targetAudience: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Conversion Goal</Label>
              <Input placeholder="e.g. Book a free consultation" value={form.conversionGoal} onChange={e => setForm(f => ({ ...f, conversionGoal: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>Brand Colours</Label>
              <div className="flex gap-4">
                {[
                  { key: "brandPrimary", label: "Primary" },
                  { key: "brandSecondary", label: "Accent" },
                  { key: "brandBackground", label: "Background" },
                ].map(({ key, label }) => (
                  <div key={key} className="flex items-center gap-2">
                    <input
                      type="color"
                      value={form[key as keyof typeof form] as string}
                      onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                      className="w-8 h-8 rounded cursor-pointer border-0 p-0 bg-transparent"
                    />
                    <span className="text-xs text-muted-foreground">{label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              {createMutation.isPending ? "Creating..." : "Create Project"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
