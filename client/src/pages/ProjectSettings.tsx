import { useState } from "react";
import { useParams, useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { normaliseUrl } from "@/lib/url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { Loader2, ArrowLeft, Save, Trash2 } from "lucide-react";

const TONES = [
  { value: "professional", label: "Professional" },
  { value: "conversational", label: "Conversational" },
  { value: "energetic", label: "Energetic" },
  { value: "educational", label: "Educational" },
  { value: "authoritative", label: "Authoritative" },
] as const;

export default function ProjectSettings() {
  const params = useParams<{ projectId: string }>();
  const projectId = parseInt(params.projectId ?? "0", 10);
  const [, setLocation] = useLocation();

  const { data: project, isLoading } = trpc.projects.get.useQuery(
    { id: projectId },
    { enabled: !!projectId }
  );

  const [form, setForm] = useState<{
    name: string;
    websiteUrl: string;
    localFolderPath: string;
    brandPrimary: string;
    brandSecondary: string;
    tone: "professional" | "conversational" | "energetic" | "educational" | "authoritative";
    targetAudience: string;
    conversionGoal: string;
    description: string;
  } | null>(null);

  // Initialise form once project loads
  if (project && !form) {
    setForm({
      name: project.name,
      websiteUrl: project.websiteUrl ?? "",
      localFolderPath: project.localFolderPath ?? "",
      brandPrimary: project.brandPrimary ?? "#7C3AED",
      brandSecondary: project.brandSecondary ?? "#F59E0B",
      tone: (project.tone ?? "professional") as "professional" | "conversational" | "energetic" | "educational" | "authoritative",
      targetAudience: project.targetAudience ?? "",
      conversionGoal: project.conversionGoal ?? "",
      description: project.description ?? "",
    });
  }

  const utils = trpc.useUtils();
  const update = trpc.projects.update.useMutation({
    onSuccess: () => {
      utils.projects.list.invalidate();
      utils.projects.get.invalidate({ id: projectId });
      toast.success("Project settings saved");
    },
    onError: (e) => toast.error(e.message),
  });

  const deleteProject = trpc.projects.delete.useMutation({
    onSuccess: () => {
      utils.projects.list.invalidate();
      toast.success("Project archived");
      setLocation("/");
    },
    onError: (e) => toast.error(e.message),
  });

  if (isLoading || !form) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[50vh]">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  const set = (field: keyof typeof form, value: string) =>
    setForm(prev => prev ? { ...prev, [field]: value } : prev);

  const handleSave = () => {
    if (!form) return;
    update.mutate({
      id: projectId,
      name: form.name,
      websiteUrl: form.websiteUrl || undefined,
      localFolderPath: form.localFolderPath || undefined,
      brandPrimary: form.brandPrimary,
      brandSecondary: form.brandSecondary,
      tone: form.tone,
      targetAudience: form.targetAudience || undefined,
      conversionGoal: form.conversionGoal || undefined,
      description: form.description || undefined,
    });
  };

  return (
    <div className="p-8 max-w-2xl space-y-6">
      <div className="flex items-center gap-3 mb-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setLocation(`/projects/${projectId}`)}
          className="gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to project
        </Button>
      </div>

      <div>
        <h1 className="text-2xl font-bold">Project Settings</h1>
        <p className="text-sm text-muted-foreground mt-1">Manage your project configuration and brand settings.</p>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-sm">General</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Project name</Label>
            <Input value={form.name} onChange={e => set("name", e.target.value)} className="h-10" />
          </div>
          <div className="space-y-2">
            <Label>Description</Label>
            <Textarea value={form.description} onChange={e => set("description", e.target.value)} rows={2} className="resize-none" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-sm">Website & Source</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Website URL</Label>
            <Input
              value={form.websiteUrl}
              onChange={e => set("websiteUrl", e.target.value)}
              onBlur={e => set("websiteUrl", normaliseUrl(e.target.value))}
              placeholder="https://symaxx.com"
              className="h-10"
            />
          </div>
          <div className="space-y-2">
            <Label>Local folder path</Label>
            <Input value={form.localFolderPath} onChange={e => set("localFolderPath", e.target.value)} placeholder="/Users/maxx/Projects/Symaxx Website" className="h-10 font-mono text-sm" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-sm">Brand & Tone</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Primary colour</Label>
              <div className="flex gap-2 items-center">
                <input type="color" value={form.brandPrimary} onChange={e => set("brandPrimary", e.target.value)} className="w-10 h-10 rounded-lg border border-border cursor-pointer bg-transparent p-0.5" />
                <Input value={form.brandPrimary} onChange={e => set("brandPrimary", e.target.value)} className="h-10 font-mono text-sm flex-1" maxLength={7} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Accent colour</Label>
              <div className="flex gap-2 items-center">
                <input type="color" value={form.brandSecondary} onChange={e => set("brandSecondary", e.target.value)} className="w-10 h-10 rounded-lg border border-border cursor-pointer bg-transparent p-0.5" />
                <Input value={form.brandSecondary} onChange={e => set("brandSecondary", e.target.value)} className="h-10 font-mono text-sm flex-1" maxLength={7} />
              </div>
            </div>
          </div>
          <div className="space-y-2">
            <Label>Tone of voice</Label>
            <Select value={form.tone} onValueChange={v => set("tone", v)}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                {TONES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-sm">Audience & Goals</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Target audience</Label>
            <Textarea value={form.targetAudience} onChange={e => set("targetAudience", e.target.value)} rows={2} className="resize-none" />
          </div>
          <div className="space-y-2">
            <Label>Conversion goal</Label>
            <Textarea value={form.conversionGoal} onChange={e => set("conversionGoal", e.target.value)} rows={2} className="resize-none" />
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between pt-2">
        <Button
          variant="ghost"
          className="text-destructive hover:text-destructive gap-2"
          onClick={() => {
            if (confirm("Archive this project? You can restore it later.")) {
              deleteProject.mutate({ id: projectId });
            }
          }}
          disabled={deleteProject.isPending}
        >
          <Trash2 className="w-4 h-4" />
          Archive project
        </Button>
        <Button onClick={handleSave} disabled={update.isPending} className="gap-2">
          {update.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save changes
        </Button>
      </div>
    </div>
  );
}
