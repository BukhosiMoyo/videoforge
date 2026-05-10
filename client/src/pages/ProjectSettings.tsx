import { useState, useRef, useCallback } from "react";
import { useParams, useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { normaliseUrl } from "@/lib/url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { toast } from "sonner";
import {
  Loader2,
  ArrowLeft,
  Save,
  Trash2,
  Upload,
  Globe,
  Palette,
  Music,
  Film,
  Plus,
  X,
  Instagram,
  Facebook,
  Linkedin,
  Youtube,
  Twitter,
  Link as LinkIcon,
} from "lucide-react";

// ─── Constants ──────────────────────────────────────────────────────────────

const TONES = [
  { value: "professional", label: "Professional" },
  { value: "conversational", label: "Conversational" },
  { value: "energetic", label: "Energetic" },
  { value: "educational", label: "Educational" },
  { value: "authoritative", label: "Authoritative" },
] as const;

const MUSIC_MOODS = [
  { value: "cinematic", label: "Cinematic" },
  { value: "uplifting", label: "Uplifting" },
  { value: "corporate", label: "Corporate" },
  { value: "motivational", label: "Motivational" },
  { value: "tech", label: "Tech" },
  { value: "minimal", label: "Minimal" },
] as const;

const QUALITY_OPTIONS = [
  { value: "preview", label: "Quick Layout Preview", description: "2 FPS — fastest, for checking layout and text placement" },
  { value: "draft", label: "Draft Video", description: "12 FPS — watchable internal review version" },
  { value: "high", label: "High Quality Export", description: "24 FPS — final export for posting or client delivery" },
] as const;

const FORMAT_OPTIONS = [
  { value: "16:9", label: "16:9 Landscape" },
  { value: "9:16", label: "9:16 Vertical" },
  { value: "1:1", label: "1:1 Square" },
] as const;

const SOCIAL_PLATFORMS = [
  { value: "instagram", label: "Instagram", icon: Instagram },
  { value: "facebook", label: "Facebook", icon: Facebook },
  { value: "linkedin", label: "LinkedIn", icon: Linkedin },
  { value: "tiktok", label: "TikTok", icon: Film },
  { value: "youtube", label: "YouTube", icon: Youtube },
  { value: "x", label: "X / Twitter", icon: Twitter },
  { value: "other", label: "Other", icon: LinkIcon },
] as const;

type SocialLink = { platform: string; label?: string; url: string };

// ─── Form State Type ────────────────────────────────────────────────────────

type FormState = {
  name: string;
  description: string;
  websiteUrl: string;
  ctaText: string;
  localFolderPath: string;
  brandPrimary: string;
  brandSecondary: string;
  brandBackground: string;
  tone: string;
  targetAudience: string;
  conversionGoal: string;
  socialLinks: SocialLink[];
  musicMood: string;
  defaultFormats: string[];
  defaultRenderQuality: string;
};

// ─── Brand Preview Card ─────────────────────────────────────────────────────

function BrandPreviewCard({
  name,
  logoUrl,
  projectId,
  primary,
  secondary,
  background,
  ctaText,
}: {
  name: string;
  logoUrl?: string | null;
  projectId: number;
  primary: string;
  secondary: string;
  background: string;
  ctaText: string;
}) {
  const hasLogo = Boolean(logoUrl);
  return (
    <div
      className="rounded-xl border overflow-hidden shadow-sm"
      style={{ backgroundColor: background }}
    >
      <div className="p-5 flex items-center gap-4">
        {hasLogo ? (
          <img
            src={`/api/projects/${projectId}/logo?t=${Date.now()}`}
            alt="Brand logo"
            className="w-12 h-12 rounded-lg object-contain bg-white/10 p-1"
          />
        ) : (
          <div
            className="w-12 h-12 rounded-lg flex items-center justify-center text-lg font-bold text-white"
            style={{ backgroundColor: primary }}
          >
            {name.charAt(0).toUpperCase()}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-white truncate">{name || "Brand Name"}</h3>
          <p className="text-xs mt-0.5" style={{ color: secondary }}>
            Preview
          </p>
        </div>
      </div>
      <div className="px-5 pb-4 flex items-center gap-3">
        <div className="flex gap-1.5">
          <div className="w-5 h-5 rounded-full border border-white/20" style={{ backgroundColor: primary }} title="Primary" />
          <div className="w-5 h-5 rounded-full border border-white/20" style={{ backgroundColor: secondary }} title="Secondary" />
          <div className="w-5 h-5 rounded-full border border-white/20" style={{ backgroundColor: background }} title="Background" />
        </div>
        <div className="flex-1" />
        {ctaText && (
          <span
            className="text-xs font-medium px-3 py-1 rounded-full text-white"
            style={{ backgroundColor: primary }}
          >
            {ctaText}
          </span>
        )}
      </div>
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────────────────────

export default function ProjectSettings() {
  const params = useParams<{ projectId: string }>();
  const projectId = parseInt(params.projectId ?? "0", 10);
  const [, setLocation] = useLocation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const { data: project, isLoading } = trpc.projects.get.useQuery(
    { id: projectId },
    { enabled: !!projectId }
  );

  const [form, setForm] = useState<FormState | null>(null);

  // Initialise form once project loads
  if (project && !form) {
    setForm({
      name: project.name,
      description: project.description ?? "",
      websiteUrl: project.websiteUrl ?? "",
      ctaText: project.ctaText ?? "",
      localFolderPath: project.localFolderPath ?? "",
      brandPrimary: project.brandPrimary ?? "#7C3AED",
      brandSecondary: project.brandSecondary ?? "#F59E0B",
      brandBackground: project.brandBackground ?? "#0F0F1A",
      tone: project.tone ?? "professional",
      targetAudience: project.targetAudience ?? "",
      conversionGoal: project.conversionGoal ?? "",
      socialLinks: (project.socialLinks as SocialLink[] | null) ?? [],
      musicMood: project.musicMood ?? "corporate",
      defaultFormats: (project.defaultFormats as string[] | null) ?? ["16:9", "9:16"],
      defaultRenderQuality: project.defaultRenderQuality ?? "draft",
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

  // ── Helpers ─────────────────────────────────────────────────────────────────

  const set = useCallback(
    (field: keyof FormState, value: FormState[keyof FormState]) =>
      setForm((prev) => (prev ? { ...prev, [field]: value } : prev)),
    []
  );

  const setString = useCallback(
    (field: keyof FormState, value: string) => set(field, value),
    [set]
  );

  const handleLogoUpload = async (file: File) => {
    const formData = new FormData();
    formData.append("logo", file);
    setUploading(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/logo`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) throw new Error("Upload failed");
      utils.projects.get.invalidate({ id: projectId });
      toast.success("Logo uploaded");
    } catch (e: any) {
      toast.error(e.message || "Failed to upload logo");
    } finally {
      setUploading(false);
    }
  };

  const addSocialLink = () => {
    if (!form) return;
    set("socialLinks", [...form.socialLinks, { platform: "instagram", url: "" }]);
  };

  const removeSocialLink = (index: number) => {
    if (!form) return;
    set(
      "socialLinks",
      form.socialLinks.filter((_, i) => i !== index)
    );
  };

  const updateSocialLink = (index: number, field: keyof SocialLink, value: string) => {
    if (!form) return;
    const updated = [...form.socialLinks];
    updated[index] = { ...updated[index], [field]: value };
    set("socialLinks", updated);
  };

  const toggleFormat = (format: string) => {
    if (!form) return;
    const current = form.defaultFormats;
    if (current.includes(format)) {
      if (current.length <= 1) return; // must keep at least one
      set("defaultFormats", current.filter((f) => f !== format));
    } else {
      set("defaultFormats", [...current, format]);
    }
  };

  const handleSave = () => {
    if (!form) return;
    update.mutate({
      id: projectId,
      name: form.name,
      description: form.description || undefined,
      websiteUrl: form.websiteUrl || undefined,
      ctaText: form.ctaText || undefined,
      localFolderPath: form.localFolderPath || undefined,
      brandPrimary: form.brandPrimary,
      brandSecondary: form.brandSecondary,
      brandBackground: form.brandBackground,
      tone: form.tone as any,
      targetAudience: form.targetAudience || undefined,
      conversionGoal: form.conversionGoal || undefined,
      socialLinks: form.socialLinks.length > 0
        ? form.socialLinks.filter((l) => l.url.trim()).map((l) => ({
            platform: l.platform as any,
            label: l.label,
            url: l.url,
          }))
        : undefined,
      musicMood: form.musicMood as any,
      defaultFormats: form.defaultFormats,
      defaultRenderQuality: form.defaultRenderQuality as any,
    });
  };

  // ── Loading State ───────────────────────────────────────────────────────────

  if (isLoading || !form) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[50vh]">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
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
        <p className="text-sm text-muted-foreground mt-1">
          Manage your project configuration, brand identity, and video defaults.
        </p>
      </div>

      {/* ── Brand Preview ──────────────────────────────────────────────────── */}
      <BrandPreviewCard
        name={form.name}
        logoUrl={project?.logoUrl}
        projectId={projectId}
        primary={form.brandPrimary}
        secondary={form.brandSecondary}
        background={form.brandBackground}
        ctaText={form.ctaText}
      />

      {/* ── Section 1: Brand Identity ──────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Palette className="w-4 h-4 text-primary" />
            Brand Identity
          </CardTitle>
          <CardDescription>Your brand name, logo, and tone of voice.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="brandName">Brand / Project name</Label>
            <Input
              id="brandName"
              value={form.name}
              onChange={(e) => setString("name", e.target.value)}
              className="h-10"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              value={form.description}
              onChange={(e) => setString("description", e.target.value)}
              rows={2}
              className="resize-none"
            />
          </div>
          <div className="space-y-2">
            <Label>Logo</Label>
            <div className="flex items-center gap-3">
              {project?.logoUrl ? (
                <img
                  src={`/api/projects/${projectId}/logo?t=${Date.now()}`}
                  alt="Logo"
                  className="w-14 h-14 rounded-lg object-contain bg-muted p-1 border"
                />
              ) : (
                <div className="w-14 h-14 rounded-lg bg-muted border flex items-center justify-center text-muted-foreground text-xs">
                  No logo
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleLogoUpload(file);
                }}
              />
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                {uploading ? "Uploading…" : "Upload logo"}
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="tone">Tone of voice</Label>
            <Select value={form.tone} onValueChange={(v) => setString("tone", v)}>
              <SelectTrigger id="tone" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TONES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* ── Section 2: Website & CTA ───────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Globe className="w-4 h-4 text-primary" />
            Website & CTA
          </CardTitle>
          <CardDescription>Your website URL and call-to-action text for video outros.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="websiteUrl">Website URL</Label>
            <Input
              id="websiteUrl"
              value={form.websiteUrl}
              onChange={(e) => setString("websiteUrl", e.target.value)}
              onBlur={(e) => setString("websiteUrl", normaliseUrl(e.target.value))}
              placeholder="https://example.com"
              className="h-10"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ctaText">CTA text</Label>
            <Input
              id="ctaText"
              value={form.ctaText}
              onChange={(e) => setString("ctaText", e.target.value)}
              placeholder="Book a Free Consultation"
              className="h-10"
              maxLength={255}
            />
            <p className="text-xs text-muted-foreground">
              This text appears in branded video outros and call-to-action screens.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="targetAudience">Target audience</Label>
              <Textarea
                id="targetAudience"
                value={form.targetAudience}
                onChange={(e) => setString("targetAudience", e.target.value)}
                rows={2}
                className="resize-none"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="conversionGoal">Conversion goal</Label>
              <Textarea
                id="conversionGoal"
                value={form.conversionGoal}
                onChange={(e) => setString("conversionGoal", e.target.value)}
                rows={2}
                className="resize-none"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Section 3: Social Links ────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <LinkIcon className="w-4 h-4 text-primary" />
            Social Links
          </CardTitle>
          <CardDescription>Add your social media profiles to branded videos.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {form.socialLinks.map((link, index) => {
            const platformInfo = SOCIAL_PLATFORMS.find((p) => p.value === link.platform);
            const PlatformIcon = platformInfo?.icon ?? LinkIcon;
            return (
              <div key={index} className="flex items-center gap-2">
                <Select
                  value={link.platform}
                  onValueChange={(v) => updateSocialLink(index, "platform", v)}
                >
                  <SelectTrigger className="h-9 w-[140px] shrink-0">
                    <div className="flex items-center gap-1.5">
                      <PlatformIcon className="w-3.5 h-3.5" />
                      <SelectValue />
                    </div>
                  </SelectTrigger>
                  <SelectContent>
                    {SOCIAL_PLATFORMS.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        <div className="flex items-center gap-2">
                          <p.icon className="w-3.5 h-3.5" />
                          {p.label}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={link.url}
                  onChange={(e) => updateSocialLink(index, "url", e.target.value)}
                  onBlur={(e) => updateSocialLink(index, "url", normaliseUrl(e.target.value))}
                  placeholder="https://..."
                  className="h-9 flex-1"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 w-9 p-0 text-muted-foreground hover:text-destructive"
                  onClick={() => removeSocialLink(index)}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            );
          })}
          <Button variant="outline" size="sm" className="gap-1.5" onClick={addSocialLink}>
            <Plus className="w-4 h-4" />
            Add social link
          </Button>
        </CardContent>
      </Card>

      {/* ── Section 4: Colors ──────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Palette className="w-4 h-4 text-primary" />
            Colors
          </CardTitle>
          <CardDescription>Brand colours used in video overlays, text, and backgrounds.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label>Primary</Label>
              <div className="flex gap-2 items-center">
                <input
                  type="color"
                  value={form.brandPrimary}
                  onChange={(e) => setString("brandPrimary", e.target.value)}
                  className="w-10 h-10 rounded-lg border border-border cursor-pointer bg-transparent p-0.5"
                />
                <Input
                  value={form.brandPrimary}
                  onChange={(e) => setString("brandPrimary", e.target.value)}
                  className="h-10 font-mono text-xs flex-1"
                  maxLength={7}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Secondary</Label>
              <div className="flex gap-2 items-center">
                <input
                  type="color"
                  value={form.brandSecondary}
                  onChange={(e) => setString("brandSecondary", e.target.value)}
                  className="w-10 h-10 rounded-lg border border-border cursor-pointer bg-transparent p-0.5"
                />
                <Input
                  value={form.brandSecondary}
                  onChange={(e) => setString("brandSecondary", e.target.value)}
                  className="h-10 font-mono text-xs flex-1"
                  maxLength={7}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Background</Label>
              <div className="flex gap-2 items-center">
                <input
                  type="color"
                  value={form.brandBackground}
                  onChange={(e) => setString("brandBackground", e.target.value)}
                  className="w-10 h-10 rounded-lg border border-border cursor-pointer bg-transparent p-0.5"
                />
                <Input
                  value={form.brandBackground}
                  onChange={(e) => setString("brandBackground", e.target.value)}
                  className="h-10 font-mono text-xs flex-1"
                  maxLength={7}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Section 5: Video Defaults ──────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Film className="w-4 h-4 text-primary" />
            Video Defaults
          </CardTitle>
          <CardDescription>Default export formats and render quality for new videos.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-3">
            <Label>Export Formats</Label>
            <div className="flex flex-wrap gap-3">
              {FORMAT_OPTIONS.map((fmt) => (
                <label
                  key={fmt.value}
                  className="flex items-center gap-2 cursor-pointer select-none"
                >
                  <Checkbox
                    checked={form.defaultFormats.includes(fmt.value)}
                    onCheckedChange={() => toggleFormat(fmt.value)}
                  />
                  <span className="text-sm">{fmt.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="renderQuality">Render Quality</Label>
            <Select
              value={form.defaultRenderQuality}
              onValueChange={(v) => setString("defaultRenderQuality", v)}
            >
              <SelectTrigger id="renderQuality" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {QUALITY_OPTIONS.map((q) => (
                  <SelectItem key={q.value} value={q.value}>
                    <div>
                      <span className="font-medium">{q.label}</span>
                      <span className="text-muted-foreground text-xs ml-2">— {q.description}</span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* ── Section 6: Music ───────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Music className="w-4 h-4 text-primary" />
            Background Music
          </CardTitle>
          <CardDescription>
            Preferred music mood for automatic background music selection.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <Label htmlFor="musicMood">Preferred mood</Label>
            <Select value={form.musicMood} onValueChange={(v) => setString("musicMood", v)}>
              <SelectTrigger id="musicMood" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MUSIC_MOODS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              The AI may override this based on the visual strategy. This sets a preferred default.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* ── Danger Zone & Save ──────────────────────────────────────────────── */}
      <div className="flex items-center justify-between pt-2 pb-8">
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
          {update.isPending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          Save changes
        </Button>
      </div>
    </div>
  );
}
