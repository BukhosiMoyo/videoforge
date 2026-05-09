import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useLocation, useParams } from "wouter";
import { ArrowLeft, Clapperboard, Film, Plus, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { normaliseUrl } from "@/lib/url";

type ToneValue = "professional" | "conversational" | "energetic" | "educational" | "authoritative";

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const projectId = parseInt(id || "0");

  const utils = trpc.useUtils();
  const { data: project, isLoading } = trpc.projects.get.useQuery({ id: projectId });
  const { data: scripts = [] } = trpc.scripts.listByProject.useQuery({ projectId });
  const { data: videos = [] } = trpc.videos.listByProject.useQuery({ projectId });

  const [form, setForm] = useState<{
    name: string; pageUrl: string; pageSlug: string; description: string;
    brandPrimary: string; brandSecondary: string; brandBackground: string;
    tone: ToneValue; targetAudience: string; conversionGoal: string;
  } | null>(null);

  const updateMutation = trpc.projects.update.useMutation({
    onSuccess: () => { utils.projects.get.invalidate({ id: projectId }); toast.success("Project saved"); },
    onError: (e) => toast.error(e.message),
  });

  const createScriptMutation = trpc.scripts.create.useMutation({
    onSuccess: (data) => {
      utils.scripts.listByProject.invalidate({ projectId });
      // Navigate to the new script — we need the insertId
      toast.success("Script created");
    },
    onError: (e) => toast.error(e.message),
  });

  if (isLoading) return <div className="p-6 space-y-4">{[...Array(4)].map((_, i) => <div key={i} className="h-10 shimmer rounded-lg" />)}</div>;
  if (!project) return <div className="p-6 text-muted-foreground">Project not found.</div>;

  const f = form ?? {
    name: project.name ?? "",
    pageUrl: project.pageUrl ?? "",
    pageSlug: project.pageSlug ?? "",
    description: project.description ?? "",
    brandPrimary: project.brandPrimary ?? "#7C3AED",
    brandSecondary: project.brandSecondary ?? "#F59E0B",
    brandBackground: project.brandBackground ?? "#0A0A14",
    tone: (project.tone ?? "professional") as ToneValue,
    targetAudience: project.targetAudience ?? "",
    conversionGoal: project.conversionGoal ?? "",
  };

  const setF = (updates: Partial<typeof f>) => setForm(prev => ({ ...f, ...(prev ?? {}), ...updates }));

  const handleSave = () => updateMutation.mutate({ id: projectId, ...f });

  return (
    <div className="p-6 space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/projects")} className="h-8 w-8">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold tracking-tight truncate">{project.name}</h1>
          {project.pageSlug && <p className="text-xs text-muted-foreground font-mono">/{project.pageSlug}</p>}
        </div>
        <Button onClick={handleSave} disabled={updateMutation.isPending} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2">
          <Save className="w-4 h-4" />
          {updateMutation.isPending ? "Saving..." : "Save"}
        </Button>
      </div>

      <Tabs defaultValue="settings">
        <TabsList className="bg-muted/50">
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="scripts">Scripts ({scripts.length})</TabsTrigger>
          <TabsTrigger value="videos">Videos ({videos.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="settings" className="space-y-5 mt-5">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Project Name</Label>
              <Input value={f.name} onChange={e => setF({ name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Tone of Voice</Label>
              <Select value={f.tone} onValueChange={v => setF({ tone: v as ToneValue })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {["professional","conversational","energetic","educational","authoritative"].map(t => (
                    <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Page Slug</Label>
              <Input value={f.pageSlug} onChange={e => setF({ pageSlug: e.target.value })} placeholder="ai-automation" />
            </div>
            <div className="space-y-1.5">
              <Label>Page URL</Label>
              <Input
                value={f.pageUrl}
                onChange={e => setF({ pageUrl: e.target.value })}
                onBlur={e => setF({ pageUrl: normaliseUrl(e.target.value) })}
                placeholder="symaxx.com/ai-automation"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Description</Label>
            <Textarea value={f.description} onChange={e => setF({ description: e.target.value })} rows={2} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Target Audience</Label>
              <Input value={f.targetAudience} onChange={e => setF({ targetAudience: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Conversion Goal</Label>
              <Input value={f.conversionGoal} onChange={e => setF({ conversionGoal: e.target.value })} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Brand Colours</Label>
            <div className="flex gap-6">
              {[
                { key: "brandPrimary" as const, label: "Primary" },
                { key: "brandSecondary" as const, label: "Accent" },
                { key: "brandBackground" as const, label: "Background" },
              ].map(({ key, label }) => (
                <div key={key} className="flex items-center gap-2">
                  <input type="color" value={f[key]} onChange={e => setF({ [key]: e.target.value })}
                    className="w-9 h-9 rounded-lg cursor-pointer border border-border bg-transparent p-0.5" />
                  <div>
                    <p className="text-xs font-medium">{label}</p>
                    <p className="text-[10px] text-muted-foreground font-mono">{f[key]}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="scripts" className="mt-5 space-y-3">
          <div className="flex justify-end">
            <Button
              onClick={() => createScriptMutation.mutate({ projectId, title: `Script for ${project.name}` })}
              disabled={createScriptMutation.isPending}
              className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2"
            >
              <Plus className="w-4 h-4" />
              New Script
            </Button>
          </div>
          {scripts.length === 0 ? (
            <div className="glass-card p-8 text-center">
              <Clapperboard className="w-8 h-8 text-muted-foreground/30 mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No scripts yet. Create one to get started.</p>
            </div>
          ) : (
            scripts.map(script => (
              <div key={script.id} className="glass-card p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium text-sm">{script.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    <span className={`status-badge status-${script.status}`}>{script.status}</span>
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setLocation(`/scripts/${script.id}`)}>
                  Open
                </Button>
              </div>
            ))
          )}
        </TabsContent>

        <TabsContent value="videos" className="mt-5 space-y-3">
          {videos.length === 0 ? (
            <div className="glass-card p-8 text-center">
              <Film className="w-8 h-8 text-muted-foreground/30 mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No videos yet for this project.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {videos.map(video => (
                <div key={video.id} className="glass-card p-4 space-y-2">
                  <div className="aspect-video bg-muted rounded-lg flex items-center justify-center">
                    <Film className="w-6 h-6 text-muted-foreground/30" />
                  </div>
                  <p className="text-sm font-medium truncate">{video.title}</p>
                  <p className="text-xs text-muted-foreground">{video.format} · {video.durationSeconds ? `${Math.round(video.durationSeconds)}s` : "—"}</p>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
