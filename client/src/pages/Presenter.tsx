import { useState, useRef } from "react";
import { trpc } from "@/lib/trpc";
import { User, Upload, Image as ImageIcon, Check, Layers, Cpu, CheckCircle2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { useParams } from "wouter";

const VIRTUAL_BACKGROUNDS = [
  { id: "original",  label: "Keep Original",     preview: null,   desc: "Use your real background as-is" },
  { id: "office",    label: "Modern Office",      preview: "🏢",   desc: "Clean corporate workspace" },
  { id: "studio",    label: "Dark Studio",        preview: "🎬",   desc: "Professional broadcast studio" },
  { id: "gradient",  label: "Brand Gradient",     preview: "🎨",   desc: "Project brand gradient background" },
  { id: "blur",      label: "Blurred Background", preview: "🌫️",   desc: "Subtle blur of your real background" },
];

export default function Presenter() {
  const params = useParams<{ projectId: string }>();
  const projectId = parseInt(params.projectId ?? "0", 10);
  const [selectedBg, setSelectedBg] = useState("original");
  const [profileName, setProfileName] = useState("");
  const [notes, setNotes] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const utils = trpc.useUtils();
  const { data: profiles = [] } = trpc.presenter.list.useQuery();

  const createMutation = trpc.presenter.create.useMutation();
  const deleteMutation = trpc.presenter.update.useMutation({
    onSuccess: () => utils.presenter.list.invalidate(),
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      toast.error("File must be under 50MB");
      return;
    }
    setSelectedFile(file);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
  };

  const handleSave = async () => {
    if (!profileName.trim()) { toast.error("Profile name is required"); return; }
    if (!selectedFile) { toast.error("Please select a photo or video first"); return; }

    setIsSaving(true);
    try {
      // Step 1: Create the presenter profile record
      const profile = await createMutation.mutateAsync({
        name: profileName,
        backgroundChoice: selectedBg as "original" | "office" | "studio" | "gradient" | "custom",
        projectId: projectId || undefined,
      });

      // Step 2: Upload the image file to the server
      const formData = new FormData();
      formData.append("image", selectedFile);
      const uploadRes = await fetch(`/api/presenters/${profile.id}/upload`, {
        method: "POST",
        body: formData,
      });
      if (!uploadRes.ok) {
        const err = await uploadRes.json().catch(() => ({ error: "Upload failed" }));
        throw new Error(err.error ?? "Upload failed");
      }

      utils.presenter.list.invalidate();
      setProfileName("");
      setNotes("");
      setPreviewUrl(null);
      setSelectedFile(null);
      toast.success("Presenter profile saved with image — ready for AI avatar videos!");
    } catch (err: any) {
      toast.error(err.message ?? "Failed to save presenter");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Presenter Setup</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Upload your photo and configure your on-screen AI avatar presenter
        </p>
      </div>

      {/* SadTalker Status Banner */}
      <div className="glass-card p-4 flex items-start gap-3 border-emerald-400/20 bg-emerald-400/5">
        <Cpu className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
        <div className="space-y-1 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-emerald-400">SadTalker AI Avatar Engine</p>
            <Badge variant="outline" className="text-xs border-emerald-400/40 text-emerald-400">Installing</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            SadTalker is being installed on your machine. Once ready, uploading a photo here will allow VideoForge
            to animate your face to lip-sync with the generated voiceover — creating a realistic talking-head video.
            No external API needed — runs entirely on your M2 Pro using Metal acceleration.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Upload Panel */}
        <div className="space-y-5">
          <div className="glass-card p-5 space-y-4">
            <h2 className="font-semibold text-sm">Upload Presenter Photo</h2>

            {/* Drop Zone */}
            <div
              className="border-2 border-dashed border-border/50 hover:border-primary/40 rounded-xl p-8 text-center cursor-pointer transition-all"
              onClick={() => fileInputRef.current?.click()}
            >
              {previewUrl ? (
                <div className="space-y-3">
                  <img src={previewUrl} alt="Preview" className="w-32 h-32 object-cover rounded-xl mx-auto ring-2 ring-primary/30" />
                  <p className="text-xs text-muted-foreground">Click to change</p>
                  {selectedFile && (
                    <p className="text-xs text-primary font-medium">{selectedFile.name}</p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
                    <Upload className="w-7 h-7 text-primary" />
                  </div>
                  <div>
                    <p className="font-semibold text-sm">Drop your photo here</p>
                    <p className="text-xs text-muted-foreground mt-1">JPG, PNG, WEBP · Max 50MB · Clear face shot works best</p>
                  </div>
                </div>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="space-y-1.5">
              <Label>Profile Name</Label>
              <Input
                placeholder="e.g. Maxx — Professional Headshot"
                value={profileName}
                onChange={e => setProfileName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Notes <span className="text-muted-foreground">(optional)</span></Label>
              <Textarea
                placeholder="Any notes about this presenter setup..."
                value={notes}
                onChange={e => setNotes(e.target.value)}
                rows={2}
              />
            </div>

            <Button
              onClick={handleSave}
              disabled={isSaving || !selectedFile}
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground gap-2"
            >
              {isSaving ? (
                <span className="flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                  Saving & uploading...
                </span>
              ) : (
                <><User className="w-4 h-4" /> Save Presenter Profile</>
              )}
            </Button>
          </div>
        </div>

        {/* Right Column */}
        <div className="space-y-5">
          {/* Background Selection */}
          <div className="glass-card p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-primary" />
              <h2 className="font-semibold text-sm">Virtual Background</h2>
            </div>

            <div className="space-y-2">
              {VIRTUAL_BACKGROUNDS.map(bg => (
                <button
                  key={bg.id}
                  onClick={() => setSelectedBg(bg.id)}
                  className={`w-full p-3 rounded-xl border text-left flex items-center gap-3 transition-all ${
                    selectedBg === bg.id ? "border-primary bg-primary/10" : "border-border hover:border-primary/30"
                  }`}
                >
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center text-xl shrink-0 ${
                    selectedBg === bg.id ? "bg-primary/20" : "bg-muted"
                  }`}>
                    {bg.preview ?? <ImageIcon className="w-5 h-5 text-muted-foreground" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm">{bg.label}</p>
                    <p className="text-xs text-muted-foreground">{bg.desc}</p>
                  </div>
                  {selectedBg === bg.id && (
                    <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3 text-primary-foreground" />
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Saved Profiles */}
          {profiles.length > 0 && (
            <div className="glass-card p-4 space-y-3">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Saved Profiles</h3>
              {profiles.map(profile => (
                <div key={profile.id} className="flex items-center gap-3 py-1">
                  {/* Avatar: show uploaded image if available, else placeholder */}
                  <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center shrink-0 overflow-hidden">
                    <img
                      src={`/api/presenters/${profile.id}/image`}
                      alt={profile.name}
                      className="w-full h-full object-cover"
                      onError={e => { (e.target as HTMLImageElement).style.display = "none"; }}
                    />
                    <User className="w-4 h-4 text-muted-foreground absolute" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium truncate">{profile.name}</p>
                      {(profile as any).localImagePath && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground capitalize">
                      {profile.backgroundChoice ?? "original"} background
                      {(profile as any).localImagePath ? " · Image ready" : " · No image yet"}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
