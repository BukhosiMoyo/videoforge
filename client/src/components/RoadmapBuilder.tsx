import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { FileUp, Globe, ListChecks, Loader2, PencilLine, Sparkles } from "lucide-react";
import { toast } from "sonner";
import type { RoadmapFormat, RoadmapPriority, RoadmapSuggestion } from "@shared/roadmap";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type Source = "website" | "sitemap" | "ideas" | "manual";
type ManualStatus = "none" | "draft" | "approved";

const formats: RoadmapFormat[] = ["16:9", "9:16", "1:1"];

const emptyManualItem: RoadmapSuggestion = {
  title: "",
  pageUrl: "",
  videoGoal: "",
  audience: "",
  priority: "high",
  recommendedFormats: ["16:9"],
  reason: "",
  selected: true,
};

export default function RoadmapBuilder({ projectId }: { projectId: number }) {
  const utils = trpc.useUtils();
  const [source, setSource] = useState<Source | null>(null);
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [sitemapXml, setSitemapXml] = useState("");
  const [sitemapFileName, setSitemapFileName] = useState("");
  const [ideasText, setIdeasText] = useState("");
  const [suggestions, setSuggestions] = useState<RoadmapSuggestion[]>([]);
  const [manualItem, setManualItem] = useState<RoadmapSuggestion>(emptyManualItem);
  const [manualStatus, setManualStatus] = useState<ManualStatus>("none");

  useEffect(() => {
    setSource(null);
    setWebsiteUrl("");
    setSitemapXml("");
    setSitemapFileName("");
    setIdeasText("");
    setSuggestions([]);
    setManualItem(emptyManualItem);
    setManualStatus("none");
  }, [projectId]);

  const refreshRoadmap = () => utils.roadmap.listByProject.invalidate({ projectId });

  const websiteMutation = trpc.roadmap.suggestFromWebsite.useMutation({
    onSuccess: setSuggestions,
    onError: (error) => toast.error(error.message),
  });
  const sitemapMutation = trpc.roadmap.suggestFromSitemapUpload.useMutation({
    onSuccess: setSuggestions,
    onError: (error) => toast.error(error.message),
  });
  const ideasMutation = trpc.roadmap.suggestFromIdeas.useMutation({
    onSuccess: setSuggestions,
    onError: (error) => toast.error(error.message),
  });
  const saveSuggestions = trpc.roadmap.createFromSuggestions.useMutation({
    onSuccess: () => {
      toast.success("Roadmap created");
      void refreshRoadmap();
    },
    onError: (error) => toast.error(error.message),
  });
  const saveManual = trpc.roadmap.createManualItem.useMutation({
    onSuccess: () => {
      toast.success("Roadmap item created");
      void refreshRoadmap();
    },
    onError: (error) => toast.error(error.message),
  });

  const isGenerating = websiteMutation.isPending || sitemapMutation.isPending || ideasMutation.isPending;
  const selectedCount = suggestions.filter((suggestion) => suggestion.selected).length;

  function resetSource(nextSource: Source) {
    setSource(nextSource);
    setSuggestions([]);
  }

  async function readSitemapFile(file: File | undefined) {
    if (!file) {
      setSitemapXml("");
      setSitemapFileName("");
      return;
    }
    try {
      setSitemapXml(await file.text());
      setSitemapFileName(file.name);
    } catch {
      toast.error("Could not read sitemap");
    }
  }

  function updateSuggestion(index: number, patch: Partial<RoadmapSuggestion>) {
    setSuggestions((current) => current.map((suggestion, itemIndex) => (
      itemIndex === index ? { ...suggestion, ...patch } : suggestion
    )));
  }

  function updateSuggestionFormat(index: number, format: RoadmapFormat, checked: boolean) {
    const suggestion = suggestions[index];
    if (!suggestion) return;
    const nextFormats = checked
      ? Array.from(new Set([...suggestion.recommendedFormats, format]))
      : suggestion.recommendedFormats.filter((item) => item !== format);
    updateSuggestion(index, { recommendedFormats: nextFormats.length > 0 ? nextFormats : ["16:9"] });
  }

  function updateManualFormat(format: RoadmapFormat, checked: boolean) {
    const nextFormats = checked
      ? Array.from(new Set([...manualItem.recommendedFormats, format]))
      : manualItem.recommendedFormats.filter((item) => item !== format);
    setManualItem({ ...manualItem, recommendedFormats: nextFormats.length > 0 ? nextFormats : ["16:9"] });
  }

  function generateSuggestions() {
    if (source === "website") {
      websiteMutation.mutate({ projectId, websiteUrl: websiteUrl.trim() || undefined });
    }
    if (source === "sitemap") {
      sitemapMutation.mutate({ projectId, sitemapXml, websiteUrl: websiteUrl.trim() || undefined });
    }
    if (source === "ideas") {
      ideasMutation.mutate({ projectId, ideasText });
    }
  }

  function canGenerate() {
    if (source === "website") return true;
    if (source === "sitemap") return sitemapXml.trim().length > 0;
    if (source === "ideas") return ideasText.trim().length > 0;
    return false;
  }

  return (
    <div className="glass-card p-6 md:p-8 space-y-6">
      <div className="text-center space-y-2">
        <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
          <Sparkles className="w-6 h-6 text-primary" />
        </div>
        <div>
          <h3 className="font-bold text-lg">Create your video roadmap</h3>
          <p className="text-sm text-muted-foreground mt-1">Choose how you want to start:</p>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <SourceButton
          active={source === "website"}
          icon={<Globe className="w-4 h-4" />}
          label="Scan my website"
          onClick={() => resetSource("website")}
        />
        <SourceButton
          active={source === "sitemap"}
          icon={<FileUp className="w-4 h-4" />}
          label="Upload sitemap"
          onClick={() => resetSource("sitemap")}
        />
        <SourceButton
          active={source === "ideas"}
          icon={<ListChecks className="w-4 h-4" />}
          label="Paste my ideas"
          onClick={() => resetSource("ideas")}
        />
        <SourceButton
          active={source === "manual"}
          icon={<PencilLine className="w-4 h-4" />}
          label="Start manually"
          onClick={() => resetSource("manual")}
        />
      </div>

      {source === "website" && suggestions.length === 0 && (
        <div className="space-y-3 max-w-xl mx-auto">
          <Label htmlFor="roadmap-website">Website URL</Label>
          <Input
            id="roadmap-website"
            value={websiteUrl}
            onChange={(event) => setWebsiteUrl(event.target.value)}
            placeholder="https://example.com"
          />
          <Button onClick={generateSuggestions} disabled={isGenerating || !canGenerate()} className="w-full gap-2">
            {isGenerating && <Loader2 className="w-4 h-4 animate-spin" />}
            Generate suggestions
          </Button>
        </div>
      )}

      {source === "sitemap" && suggestions.length === 0 && (
        <div className="space-y-3 max-w-xl mx-auto">
          <Label htmlFor="roadmap-sitemap">XML sitemap</Label>
          <Input
            id="roadmap-sitemap"
            type="file"
            accept=".xml,application/xml,text/xml"
            onChange={(event) => void readSitemapFile(event.target.files?.[0])}
          />
          {sitemapFileName && (
            <p className="text-xs text-muted-foreground truncate">{sitemapFileName}</p>
          )}
          <Button onClick={generateSuggestions} disabled={isGenerating || !canGenerate()} className="w-full gap-2">
            {isGenerating && <Loader2 className="w-4 h-4 animate-spin" />}
            Generate suggestions
          </Button>
        </div>
      )}

      {source === "ideas" && suggestions.length === 0 && (
        <div className="space-y-3 max-w-2xl mx-auto">
          <Label htmlFor="roadmap-ideas">Ideas</Label>
          <Textarea
            id="roadmap-ideas"
            value={ideasText}
            onChange={(event) => setIdeasText(event.target.value)}
            rows={7}
            placeholder={"Website Homepage Video\nService Explainer\nCustomer Trust Video"}
          />
          <Button onClick={generateSuggestions} disabled={isGenerating || !canGenerate()} className="w-full gap-2">
            {isGenerating && <Loader2 className="w-4 h-4 animate-spin" />}
            Generate suggestions
          </Button>
        </div>
      )}

      {source === "manual" && (
        <ManualForm
          item={manualItem}
          status={manualStatus}
          onChange={setManualItem}
          onStatusChange={setManualStatus}
          onFormatChange={updateManualFormat}
          onSave={() => saveManual.mutate({ projectId, item: manualItem, scriptStatus: manualStatus })}
          isSaving={saveManual.isPending}
        />
      )}

      {suggestions.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{selectedCount} selected</p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setSuggestions([])} disabled={saveSuggestions.isPending}>
                Back
              </Button>
              <Button
                onClick={() => saveSuggestions.mutate({
                  projectId,
                  source: source === "ideas" ? "ideas" : "website",
                  suggestions,
                })}
                disabled={selectedCount === 0 || saveSuggestions.isPending}
                className="gap-2"
              >
                {saveSuggestions.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                Save roadmap
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            {suggestions.map((suggestion, index) => (
              <SuggestionEditor
                key={index}
                suggestion={suggestion}
                index={index}
                onChange={(patch) => updateSuggestion(index, patch)}
                onFormatChange={(format, checked) => updateSuggestionFormat(index, format, checked)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function SourceButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-lg border border-border bg-card/60 p-4 text-sm font-semibold flex items-center justify-center gap-2 hover:border-primary/40 transition-colors",
        active && "border-primary/50 bg-primary/10 text-primary"
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function SuggestionEditor({
  suggestion,
  index,
  onChange,
  onFormatChange,
}: {
  suggestion: RoadmapSuggestion;
  index: number;
  onChange: (patch: Partial<RoadmapSuggestion>) => void;
  onFormatChange: (format: RoadmapFormat, checked: boolean) => void;
}) {
  return (
    <div className={cn("rounded-lg border border-border p-4 space-y-3", !suggestion.selected && "opacity-60")}>
      <div className="flex items-center gap-3">
        <Checkbox
          checked={suggestion.selected}
          onCheckedChange={(checked) => onChange({ selected: checked === true })}
        />
        <span className="text-xs text-muted-foreground w-5">{index + 1}</span>
        <Input
          value={suggestion.title}
          onChange={(event) => onChange({ title: event.target.value })}
          className="font-semibold"
        />
      </div>
      <Input
        value={suggestion.pageUrl ?? ""}
        onChange={(event) => onChange({ pageUrl: event.target.value })}
        placeholder="Page URL"
        className="font-mono text-xs"
      />
      <div className="grid gap-3 md:grid-cols-[1fr_160px]">
        <Textarea
          value={suggestion.videoGoal}
          onChange={(event) => onChange({ videoGoal: event.target.value })}
          rows={2}
          placeholder="Video goal"
        />
        <PrioritySelect
          value={suggestion.priority}
          onChange={(priority) => onChange({ priority })}
        />
      </div>
      <Textarea
        value={suggestion.reason}
        onChange={(event) => onChange({ reason: event.target.value })}
        rows={2}
        placeholder="Reason"
      />
      <FormatPicker value={suggestion.recommendedFormats} onChange={onFormatChange} />
    </div>
  );
}

function ManualForm({
  item,
  status,
  onChange,
  onStatusChange,
  onFormatChange,
  onSave,
  isSaving,
}: {
  item: RoadmapSuggestion;
  status: ManualStatus;
  onChange: (item: RoadmapSuggestion) => void;
  onStatusChange: (status: ManualStatus) => void;
  onFormatChange: (format: RoadmapFormat, checked: boolean) => void;
  onSave: () => void;
  isSaving: boolean;
}) {
  const canSave = item.title.trim() && item.videoGoal.trim() && item.reason.trim();
  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="manual-title">Title</Label>
          <Input
            id="manual-title"
            value={item.title}
            onChange={(event) => onChange({ ...item, title: event.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="manual-url">Page URL</Label>
          <Input
            id="manual-url"
            value={item.pageUrl ?? ""}
            onChange={(event) => onChange({ ...item, pageUrl: event.target.value })}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="manual-goal">Video goal</Label>
        <Textarea
          id="manual-goal"
          value={item.videoGoal}
          onChange={(event) => onChange({ ...item, videoGoal: event.target.value })}
          rows={3}
        />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <PrioritySelect value={item.priority} onChange={(priority) => onChange({ ...item, priority })} />
        <StatusSelect value={status} onChange={onStatusChange} />
        <FormatPicker value={item.recommendedFormats} onChange={onFormatChange} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="manual-reason">Reason</Label>
        <Textarea
          id="manual-reason"
          value={item.reason}
          onChange={(event) => onChange({ ...item, reason: event.target.value })}
          rows={2}
        />
      </div>
      <Button onClick={onSave} disabled={!canSave || isSaving} className="w-full gap-2">
        {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
        Save roadmap item
      </Button>
    </div>
  );
}

function StatusSelect({
  value,
  onChange,
}: {
  value: ManualStatus;
  onChange: (value: ManualStatus) => void;
}) {
  return (
    <div className="space-y-2">
      <Label>Status</Label>
      <Select value={value} onValueChange={(next) => onChange(next as ManualStatus)}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">No Script</SelectItem>
          <SelectItem value="draft">Draft</SelectItem>
          <SelectItem value="approved">Approved</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function PrioritySelect({
  value,
  onChange,
}: {
  value: RoadmapPriority;
  onChange: (value: RoadmapPriority) => void;
}) {
  return (
    <div className="space-y-2">
      <Label>Priority</Label>
      <Select value={value} onValueChange={(next) => onChange(next as RoadmapPriority)}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="high">High</SelectItem>
          <SelectItem value="medium">Medium</SelectItem>
          <SelectItem value="low">Low</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function FormatPicker({
  value,
  onChange,
}: {
  value: RoadmapFormat[];
  onChange: (format: RoadmapFormat, checked: boolean) => void;
}) {
  return (
    <div className="space-y-2">
      <Label>Formats</Label>
      <div className="flex flex-wrap gap-3">
        {formats.map((format) => (
          <label key={format} className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={value.includes(format)}
              onCheckedChange={(checked) => onChange(format, checked === true)}
            />
            {format}
          </label>
        ))}
      </div>
    </div>
  );
}
