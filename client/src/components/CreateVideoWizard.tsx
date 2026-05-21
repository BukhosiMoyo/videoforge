import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import {
  Sparkles,
  Loader2,
  ArrowLeft,
  ArrowRight,
  Check,
  Lightbulb,
  FileText,
  Mic2,
  UserSquare2,
  Zap,
  Clock,
  Wand2,
  Monitor,
  Smartphone,
  Square,
  ChevronRight,
  Film,
  Map,
  Cpu,
  Cloud,
  AlertCircle,
  Palette,
  Play,
  Volume2,
  Upload,
  ImageIcon,
  Video,
  X,
} from "lucide-react";

// ─── Types ───────────────────────────────────────────────────────────────────

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: number;
}

type IdeaSource = "scratch" | "roadmap";

type FormatValue = "16:9" | "9:16" | "1:1";
type QualityValue = "preview" | "draft" | "high";
type ProjectIndustry =
  | "dental"
  | "real_estate"
  | "saas"
  | "ecommerce"
  | "local_service"
  | "professional_services"
  | "agency"
  | "generic";

type VideoContext = {
  name: string;
  websiteUrl?: string;
  inferredIndustry: ProjectIndustry;
  targetAudience?: string;
  conversionGoal?: string;
  neutralAudienceFallback: string;
  neutralGoalFallback: string;
  brand?: {
    ctaText?: string;
  };
};

type RoadmapOption = {
  id: number;
  pageName: string;
  pageUrl?: string | null;
  videoGoal?: string | null;
  audience?: string | null;
  reason?: string | null;
  priorityLevel?: string | null;
};

type LocalMediaAsset = {
  id: number;
  type: "image" | "video";
  originalName: string;
  fileSizeMb?: number | null;
};

interface WizardData {
  ideaSource: IdeaSource;
  roadmapPageId: number | null;
  roadmapPageName: string;
  videoTitle: string;
  videoIdea: string;
  duration: number;
  extraInstructions: string;
  scriptId: number | null;
  voiceId: string;
  voiceName: string;
  voiceSpeed: number;
  presenterId: number | null;
  presenterName: string;
  avatarEngine: "animated" | "sadtalker" | "heygen";
  theme: "agency" | "tech" | "cinematic" | "bold" | "educational" | "neon" | "minimal" | "auto";
  websiteUrl: string;
  formats: FormatValue[];
  quality: QualityValue;
  localMediaAssetIds: number[];
}

const INITIAL_DATA: WizardData = {
  ideaSource: "scratch",
  roadmapPageId: null,
  roadmapPageName: "",
  videoTitle: "",
  videoIdea: "",
  duration: 60,
  extraInstructions: "",
  scriptId: null,
  voiceId: "coral",
  voiceName: "Coral",
  voiceSpeed: 1.0,
  presenterId: null,
  presenterName: "",
  avatarEngine: "animated",
  theme: "auto",
  websiteUrl: "",
  formats: ["16:9", "9:16"],
  quality: "high",
  localMediaAssetIds: [],
};

const STEPS = [
  { id: 1, label: "Idea",      icon: Lightbulb,   color: "from-amber-500 to-orange-500" },
  { id: 2, label: "Script",    icon: FileText,     color: "from-blue-500 to-indigo-600" },
  { id: 3, label: "Voice",     icon: Mic2,         color: "from-violet-500 to-purple-600" },
  { id: 4, label: "Presenter", icon: UserSquare2,  color: "from-emerald-500 to-teal-600" },
  { id: 5, label: "Render",    icon: Zap,          color: "from-rose-500 to-pink-600" },
];

const LENGTH_PRESETS = [
  { value: 30,  label: "30s",  sub: "Hook & CTA" },
  { value: 60,  label: "60s",  sub: "Snappy" },
  { value: 90,  label: "90s",  sub: "Standard" },
  { value: 120, label: "2m",   sub: "In-depth" },
  { value: 180, label: "3m",   sub: "Full pitch" },
];

const FORMAT_OPTIONS: { value: FormatValue; label: string; desc: string; icon: typeof Monitor; optional?: boolean }[] = [
  { value: "16:9", label: "16:9 Landscape", desc: "YouTube / Website",   icon: Monitor },
  { value: "9:16", label: "9:16 Vertical",  desc: "Reels / TikTok / Shorts", icon: Smartphone },
  { value: "1:1",  label: "1:1 Square",     desc: "LinkedIn / Feed",    icon: Square, optional: true },
];

const QUALITY_OPTIONS: { value: QualityValue; label: string; desc: string; tag: string; tagColor: string; warning?: string }[] = [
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

const THEME_OPTIONS = [
  { value: "auto",        label: "Auto",        desc: "AI picks the best theme for your content",  tag: "AI" },
  { value: "agency",      label: "Agency",      desc: "Professional, polished, B2B",               tag: "PRO" },
  { value: "tech",        label: "Tech",        desc: "SaaS, AI, developer tools",                 tag: "DEV" },
  { value: "cinematic",   label: "Cinematic",   desc: "Brand film, emotional storytelling",        tag: "ART" },
  { value: "bold",        label: "Bold",        desc: "Gen-Z, social media, lifestyle",            tag: "HOT" },
  { value: "educational", label: "Educational", desc: "Explainers, tutorials, how-to",             tag: "EDU" },
  { value: "neon",        label: "Neon",        desc: "Cyberpunk, futuristic, Web3",               tag: "FX" },
  { value: "minimal",     label: "Minimal",     desc: "Luxury, high-end consulting",               tag: "LUX" },
];

const VOICE_OPTIONS = [
  { id: "coral",   name: "Coral",   desc: "Warm, conversational", gender: "F" },
  { id: "marin",   name: "Marin",   desc: "Natural, premium",      gender: "M" },
  { id: "cedar",   name: "Cedar",   desc: "Calm, polished",        gender: "M" },
  { id: "verse",   name: "Verse",   desc: "Expressive, modern",    gender: "M" },
  { id: "nova",    name: "Nova",    desc: "Bright, friendly",      gender: "F" },
  { id: "sage",    name: "Sage",    desc: "Calm, measured",        gender: "F" },
  { id: "onyx",    name: "Onyx",    desc: "Deep, authoritative",   gender: "M" },
  { id: "shimmer", name: "Shimmer", desc: "Light, polished",       gender: "F" },
];

const INDUSTRY_LABELS: Record<ProjectIndustry, string> = {
  dental: "Dental",
  real_estate: "Real estate",
  saas: "SaaS",
  ecommerce: "Ecommerce",
  local_service: "Local service",
  professional_services: "Professional services",
  agency: "Agency",
  generic: "Generic",
};

const PLACEHOLDER_SETS: Record<ProjectIndustry, string[]> = {
  dental: [
    "Teeth whitening patient explainer",
    "What to expect during a dental checkup",
    "Emergency dentist trust video",
  ],
  real_estate: [
    "Property listing walkthrough",
    "Buyer neighborhood guide",
    "Seller trust video",
  ],
  saas: [
    "Product onboarding walkthrough",
    "Workflow automation explainer",
    "Dashboard value demo",
  ],
  ecommerce: [
    "Family-safe kitchen cleaning demo",
    "How to choose the right cleaning product",
    "Bathroom deep clean explainer",
  ],
  local_service: [
    "Service process explainer",
    "Local customer trust video",
    "Before and after service demo",
  ],
  professional_services: [
    "Service overview video",
    "Client trust explainer",
    "How the process works",
  ],
  agency: [
    "Service overview video",
    "Client results explainer",
    "Campaign strategy walkthrough",
  ],
  generic: [
    "Product overview video",
    "Service explainer",
    "Customer trust video",
  ],
};

function titlePlaceholder(context?: VideoContext) {
  const examples = PLACEHOLDER_SETS[context?.inferredIndustry ?? "generic"];
  return `e.g. ${examples[0]}`;
}

function briefPlaceholder(context?: VideoContext) {
  const examples = PLACEHOLDER_SETS[context?.inferredIndustry ?? "generic"];
  return examples.join("\n");
}

function roadmapBrief(page: RoadmapOption) {
  return [
    page.videoGoal,
    page.audience ? `Audience: ${page.audience}` : null,
    page.reason ? `Reason: ${page.reason}` : null,
  ].filter(Boolean).join("\n");
}

function ProjectContextCard({ context }: { context: VideoContext }) {
  const rows = [
    { label: "Creating for", value: context.name },
    context.inferredIndustry !== "generic"
      ? { label: "Industry", value: INDUSTRY_LABELS[context.inferredIndustry] }
      : null,
    context.targetAudience ? { label: "Audience", value: context.targetAudience } : null,
    context.conversionGoal ? { label: "Goal", value: context.conversionGoal } : null,
  ].filter((row): row is { label: string; value: string } => !!row?.value);

  return (
    <div className="p-4 rounded-xl border border-border/50 bg-muted/20 space-y-2">
      {rows.map((row) => (
        <div key={row.label} className="grid gap-2 sm:grid-cols-[92px_1fr] text-xs">
          <span className="font-semibold text-muted-foreground">{row.label}</span>
          <span className="text-foreground">{row.value}</span>
        </div>
      ))}
    </div>
  );
}

const slideVariants = {
  enter:  (dir: number) => ({ x: dir > 0 ? 40 : -40, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit:   (dir: number) => ({ x: dir > 0 ? -40 : 40, opacity: 0 }),
};

// ─── Main Component ──────────────────────────────────────────────────────────

export default function CreateVideoWizard({ open, onOpenChange, projectId }: Props) {
  const [, setLocation] = useLocation();
  const [step, setStep] = useState(1);
  const [direction, setDirection] = useState(1);
  const [data, setData] = useState<WizardData>(INITIAL_DATA);
  const [isGenerating, setIsGenerating] = useState(false);
  const utils = trpc.useUtils();

  const update = (partial: Partial<WizardData>) => setData(prev => ({ ...prev, ...partial }));

  // Reset on open or project switch.
  useEffect(() => {
    if (open) {
      setStep(1);
      setDirection(1);
      setData(INITIAL_DATA);
      setIsGenerating(false);
    }
  }, [open, projectId]);

  const goNext = () => { setDirection(1); setStep(s => Math.min(s + 1, STEPS.length)); };
  const goPrev = () => { setDirection(-1); setStep(s => Math.max(s - 1, 1)); };

  // tRPC mutations
  const generateFromIdeaMutation = trpc.scripts.generateFromIdea.useMutation({
    onSuccess: (result) => {
      update({ scriptId: result.scriptId });
      setIsGenerating(false);
      goNext();
    },
    onError: (err) => {
      toast.error(`Script generation failed: ${err.message}`);
      setIsGenerating(false);
    },
  });

  const createBatchMutation = trpc.renderJobs.createBatch.useMutation({
    onSuccess: (result) => {
      const count = result.count;
      toast.success(`${count} render job${count > 1 ? "s" : ""} queued! Check the Render Queue for progress.`);
      utils.renderJobs.listByProject.invalidate({ projectId });
      onOpenChange(false);
      setLocation(`/projects/${projectId}/render`);
    },
    onError: (err) => {
      toast.error(`Failed to queue render: ${err.message}`);
    },
  });

  // Roadmap pages for step 1
  const { data: roadmapPages } = trpc.roadmap.listByProject.useQuery(
    { projectId },
    { enabled: open }
  );
  const { data: videoContext } = trpc.projects.getVideoContext.useQuery(
    { projectId },
    { enabled: open }
  );

  useEffect(() => {
    if (open && videoContext?.websiteUrl) {
      update({ websiteUrl: videoContext.websiteUrl });
    }
  }, [open, videoContext?.websiteUrl]);

  // Presenters for step 4
  const { data: presenters } = trpc.presenter.list.useQuery(
    undefined,
    { enabled: open && step >= 4 }
  );

  // ── Step handlers ─────────────────────────────────────────────────────────

  const handleStep1Next = () => {
    if (data.ideaSource === "scratch" && !data.videoTitle.trim()) {
      toast.error("Please enter a video title or idea");
      return;
    }
    if (data.ideaSource === "roadmap" && !data.roadmapPageId) {
      toast.error("Please select a roadmap page");
      return;
    }
    goNext();
  };

  const handleGenerateScript = () => {
    const title = data.videoTitle || data.roadmapPageName;
    if (!title.trim()) {
      toast.error("Please enter a video title");
      return;
    }
    setIsGenerating(true);
    generateFromIdeaMutation.mutate({
      projectId,
      videoTitle: title,
      videoIdea: data.videoIdea || undefined,
      durationSeconds: data.duration,
      extraInstructions: data.extraInstructions,
    });
  };

  const handleStep3Next = () => {
    goNext();
  };

  const handleStep4Next = () => {
    goNext();
  };

  const handleQueueRender = () => {
    if (!data.scriptId) {
      toast.error("No script found — please go back and generate one");
      return;
    }
    if (data.formats.length === 0) {
      toast.error("Select at least one output format");
      return;
    }
    createBatchMutation.mutate({
      projectId,
      scriptId: data.scriptId,
      voiceId: data.voiceId || undefined,
      voiceSpeed: data.voiceSpeed,
      formats: data.formats,
      quality: data.quality,
      presenterId: data.presenterId ?? undefined,
      avatarEngine: data.avatarEngine,
      theme: data.theme,
      websiteUrl: data.websiteUrl || undefined,
      localMediaAssetIds: data.localMediaAssetIds.length ? data.localMediaAssetIds : undefined,
    });
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  const progressPct = ((step - 1) / (STEPS.length - 1)) * 100;

  return (
    <Dialog open={open} onOpenChange={(v) => !isGenerating && onOpenChange(v)}>
      <DialogContent className="w-[95vw] max-w-3xl gap-0 p-0 overflow-hidden max-h-[90vh] flex flex-col">
        {/* ── Header ── */}
        <div className="bg-gradient-to-br from-blue-600/15 via-indigo-600/10 to-violet-600/15 border-b border-white/5 p-5 shrink-0">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
              <Film className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base font-bold">Create Video</h2>
              <p className="text-xs text-muted-foreground">AI-powered video production</p>
            </div>
          </div>
          {/* Step indicators */}
          <div className="flex items-center gap-1.5">
            {STEPS.map((s, i) => {
              const Icon = s.icon;
              const isActive = s.id === step;
              const isDone = s.id < step;
              return (
                <div key={s.id} className="flex items-center gap-1.5 flex-1">
                  <div className={cn(
                    "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all",
                    isActive ? `bg-gradient-to-r ${s.color} text-white shadow-md` : isDone ? "bg-white/10 text-white/70" : "text-muted-foreground"
                  )}>
                    {isDone ? <Check className="w-3 h-3" /> : <Icon className="w-3 h-3" />}
                    <span className="text-[11px] font-semibold">{s.label}</span>
                  </div>
                  {i < STEPS.length - 1 && (
                    <ChevronRight className="w-3 h-3 text-muted-foreground/40 shrink-0" />
                  )}
                </div>
              );
            })}
          </div>
          <Progress value={progressPct} className="h-0.5 mt-3 bg-white/10" />
        </div>

        {/* ── Step Content ── */}
        <div className="flex-1 overflow-y-auto p-5">
          <AnimatePresence mode="wait" custom={direction}>
            <motion.div
              key={step}
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2, ease: "easeInOut" }}
            >
              {step === 1 && <Step1Idea data={data} update={update} roadmapPages={roadmapPages} videoContext={videoContext} />}
              {step === 2 && <Step2Script data={data} update={update} isGenerating={isGenerating} onGenerate={handleGenerateScript} />}
              {step === 3 && <Step3Voice data={data} update={update} />}
              {step === 4 && <Step4Presenter data={data} update={update} presenters={presenters} />}
              {step === 5 && <Step5Render projectId={projectId} data={data} update={update} />}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* ── Footer ── */}
        <div className="border-t border-white/5 p-4 flex items-center justify-between shrink-0 bg-background/50">
          <Button
            variant="ghost"
            size="sm"
            onClick={goPrev}
            disabled={step === 1 || isGenerating}
            className="gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </Button>

          <div className="flex items-center gap-2">
            {step < STEPS.length && (
              <Button
                size="sm"
                onClick={
                  step === 1 ? handleStep1Next :
                  step === 2 ? (data.scriptId ? goNext : handleGenerateScript) :
                  step === 3 ? handleStep3Next :
                  step === 4 ? handleStep4Next :
                  goNext
                }
                disabled={isGenerating || createBatchMutation.isPending}
                className="gap-1.5 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white border-0"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Generating...
                  </>
                ) : step === 2 && !data.scriptId ? (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Generate Script
                  </>
                ) : (
                  <>
                    Next
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </Button>
            )}

            {step === STEPS.length && (
              <Button
                size="sm"
                onClick={handleQueueRender}
                disabled={createBatchMutation.isPending || !data.scriptId || data.formats.length === 0}
                className="gap-1.5 bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-600 hover:to-pink-700 text-white border-0"
              >
                {createBatchMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Queuing...
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4" />
                    Queue Render
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Step 1: Idea ─────────────────────────────────────────────────────────────

function Step1Idea({ data, update, roadmapPages, videoContext }: {
  data: WizardData;
  update: (p: Partial<WizardData>) => void;
  roadmapPages?: RoadmapOption[];
  videoContext?: VideoContext;
}) {
  const hasRoadmap = !!roadmapPages?.length;
  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-bold text-lg">What's this video about?</h3>
        <p className="text-sm text-muted-foreground mt-1">Start from a fresh idea or pick a page from your roadmap.</p>
      </div>

      {videoContext && (
        <ProjectContextCard context={videoContext} />
      )}

      {/* Source selector */}
      <div className="grid grid-cols-2 gap-2">
        {[
          { value: "scratch" as const, label: "Fresh Idea", desc: "Write from scratch", icon: Lightbulb },
          { value: "roadmap" as const, label: "From Roadmap", desc: hasRoadmap ? `${roadmapPages.length} item${roadmapPages.length === 1 ? "" : "s"}` : "Use a roadmap item", icon: Map },
        ].map(opt => {
          const Icon = opt.icon;
          const active = data.ideaSource === opt.value;
          return (
            <button
              key={opt.value}
              onClick={() => update({ ideaSource: opt.value })}
              className={cn(
                "p-3.5 rounded-xl border flex items-center gap-3 transition-all text-left",
                active ? "border-amber-500/60 bg-amber-500/10 shadow-md shadow-amber-500/10" : "border-border/50 hover:border-amber-500/30"
              )}
            >
              <Icon className={cn("w-5 h-5 shrink-0", active ? "text-amber-400" : "text-muted-foreground")} />
              <div>
                <p className={cn("font-semibold text-sm", active ? "text-amber-300" : "text-foreground")}>{opt.label}</p>
                <p className="text-xs text-muted-foreground">{opt.desc}</p>
              </div>
            </button>
          );
        })}
      </div>

      {data.ideaSource === "scratch" ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Video Title</Label>
            <Input
              value={data.videoTitle}
              onChange={e => update({ videoTitle: e.target.value })}
              placeholder={titlePlaceholder(videoContext)}
              className="bg-muted/20 border-border/50"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Key Idea / Brief (optional)</Label>
            <Textarea
              value={data.videoIdea}
              onChange={e => update({ videoIdea: e.target.value })}
              placeholder={briefPlaceholder(videoContext)}
              rows={3}
              className="bg-muted/20 border-border/50 resize-none"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Select Roadmap Page</Label>
          {!roadmapPages || roadmapPages.length === 0 ? (
            <div className="p-4 rounded-xl border border-border/50 bg-muted/10 text-center">
              <p className="text-sm text-muted-foreground">No roadmap items found. Add items in the Roadmap section first.</p>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {roadmapPages.map(page => (
                <button
                  key={page.id}
                  onClick={() => update({
                    roadmapPageId: page.id,
                    roadmapPageName: page.pageName,
                    videoTitle: page.pageName,
                    videoIdea: roadmapBrief(page),
                  })}
                  className={cn(
                    "w-full p-3 rounded-lg border flex items-center justify-between transition-all text-left",
                    data.roadmapPageId === page.id ? "border-amber-500/60 bg-amber-500/10" : "border-border/50 hover:border-amber-500/30"
                  )}
                >
                  <span className="min-w-0">
                    <span className="text-sm font-medium block truncate">{page.pageName}</span>
                    {page.videoGoal && (
                      <span className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{page.videoGoal}</span>
                    )}
                  </span>
                  {data.roadmapPageId === page.id && <Check className="w-4 h-4 text-amber-400" />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Duration */}
      <div className="space-y-2.5">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Target Duration</Label>
        <div className="flex gap-2">
          {LENGTH_PRESETS.map(p => (
            <button
              key={p.value}
              onClick={() => update({ duration: p.value })}
              className={cn(
                "flex-1 py-2.5 px-2 rounded-xl border flex flex-col items-center gap-0.5 transition-all",
                data.duration === p.value ? "border-amber-500/60 bg-amber-500/10" : "border-border/50 hover:border-amber-500/30"
              )}
            >
              <span className={cn("font-bold text-sm", data.duration === p.value ? "text-amber-300" : "text-foreground")}>{p.label}</span>
              <span className="text-[10px] text-muted-foreground">{p.sub}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Extra instructions */}
      <div className="space-y-2">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Extra Instructions (optional)</Label>
        <Textarea
          value={data.extraInstructions}
          onChange={e => update({ extraInstructions: e.target.value })}
          placeholder="Any specific tone, style, or content requirements..."
          rows={2}
          className="bg-muted/20 border-border/50 resize-none"
        />
      </div>
    </div>
  );
}

// ─── Step 2: Script ───────────────────────────────────────────────────────────

function Step2Script({ data, update, isGenerating, onGenerate }: {
  data: WizardData;
  update: (p: Partial<WizardData>) => void;
  isGenerating: boolean;
  onGenerate: () => void;
}) {
  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-bold text-lg">Generate Script</h3>
        <p className="text-sm text-muted-foreground mt-1">GPT-4.1 will write a professional video script with scenes, narration, and visual notes.</p>
      </div>

      {/* Summary card */}
      <div className="p-4 rounded-xl border border-border/50 bg-muted/20">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Video Brief</p>
        <p className="font-semibold text-sm">{data.videoTitle || data.roadmapPageName || "Untitled"}</p>
        {data.videoIdea && <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{data.videoIdea}</p>}
        <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{data.duration}s target</span>
        </div>
      </div>

      {data.scriptId ? (
        <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center">
              <Check className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <p className="font-semibold text-sm text-emerald-300">Script Generated!</p>
              <p className="text-xs text-muted-foreground">Script #{data.scriptId} is ready. Click Next to continue.</p>
            </div>
          </div>
        </div>
      ) : isGenerating ? (
        <div className="p-6 rounded-xl border border-blue-500/30 bg-blue-500/10 flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-blue-500/20 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-blue-400 animate-spin" />
          </div>
          <div className="text-center">
            <p className="font-semibold text-sm text-blue-300">Generating Script...</p>
            <p className="text-xs text-muted-foreground mt-1">GPT-4.1 is writing your video script. This takes about 15-30 seconds.</p>
          </div>
        </div>
      ) : (
        <div className="p-5 rounded-xl border border-border/50 bg-muted/10 flex flex-col items-center gap-4 text-center">
          <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
            <Wand2 className="w-6 h-6 text-white" />
          </div>
          <div>
            <p className="font-semibold text-sm">Ready to generate</p>
            <p className="text-xs text-muted-foreground mt-1">GPT-4.1 will create a full script with scenes, narration, and visual direction notes.</p>
          </div>
          <Button
            onClick={onGenerate}
            className="gap-2 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white border-0"
          >
            <Sparkles className="w-4 h-4" />
            Generate with GPT-4.1
          </Button>
        </div>
      )}
    </div>
  );
}

// ─── Step 3: Voice ────────────────────────────────────────────────────────────

function Step3Voice({ data, update }: {
  data: WizardData;
  update: (p: Partial<WizardData>) => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const requestedPreviewRef = useRef<{ voiceId: string; speed: number } | null>(null);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [loadingVoiceId, setLoadingVoiceId] = useState<string | null>(null);

  const stopCurrentPreview = () => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
      audio.src = "";
      audioRef.current = null;
    }
    setPlayingVoiceId(null);
  };

  useEffect(() => {
    return () => {
      requestedPreviewRef.current = null;
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.src = "";
      }
      audioRef.current = null;
    };
  }, []);

  const previewMutation = trpc.voices.preview.useMutation({
    onSuccess: ({ url }, variables) => {
      const requested = requestedPreviewRef.current;
      if (!requested || requested.voiceId !== variables.voiceId || requested.speed !== variables.speed) return;

      const audio = new Audio(`${window.location.origin}${url}`);
      audioRef.current = audio;
      setLoadingVoiceId(null);
      setPlayingVoiceId(variables.voiceId);

      audio.onended = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingVoiceId(null);
        }
      };
      audio.onerror = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingVoiceId(null);
        }
      };
      audio.play().catch(() => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingVoiceId(null);
        }
        toast.error("Could not play voice preview");
      });
    },
    onError: (err, variables) => {
      const requested = requestedPreviewRef.current;
      if (requested?.voiceId === variables?.voiceId) {
        setLoadingVoiceId(null);
      }
      toast.error(err.message);
    },
  });

  const playPreview = (voiceId: string) => {
    if (loadingVoiceId === voiceId || playingVoiceId === voiceId) return;
    stopCurrentPreview();
    requestedPreviewRef.current = { voiceId, speed: data.voiceSpeed };
    setLoadingVoiceId(voiceId);
    previewMutation.mutate({ voiceId, speed: data.voiceSpeed });
  };

  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-bold text-lg">Choose Voice</h3>
        <p className="text-sm text-muted-foreground mt-1">Select the AI voice for your video narration.</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {VOICE_OPTIONS.map(voice => {
          const active = data.voiceId === voice.id;
          const isLoading = loadingVoiceId === voice.id;
          const isPlaying = playingVoiceId === voice.id;
          return (
            <button
              key={voice.id}
              onClick={() => update({ voiceId: voice.id, voiceName: voice.name })}
              className={cn(
                "p-3.5 rounded-xl border flex items-center gap-3 transition-all text-left",
                active ? "border-violet-500/60 bg-violet-500/10 shadow-md shadow-violet-500/10" : "border-border/50 hover:border-violet-500/30"
              )}
            >
              <div className={cn(
                "w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0",
                active ? "bg-violet-500/30 text-violet-300" : "bg-muted/40 text-muted-foreground"
              )}>
                {voice.gender}
              </div>
              <div className="min-w-0">
                <p className={cn("font-semibold text-sm", active ? "text-violet-300" : "text-foreground")}>{voice.name}</p>
                <p className="text-xs text-muted-foreground">{voice.desc}</p>
              </div>
              <span
                role="button"
                tabIndex={0}
                onClick={(event) => {
                  event.stopPropagation();
                  playPreview(voice.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    playPreview(voice.id);
                  }
                }}
                className={cn(
                  "ml-auto h-8 w-8 rounded-lg border border-border/50 bg-muted/20 hover:bg-violet-500/10 hover:border-violet-500/40 flex items-center justify-center shrink-0",
                  (isLoading || isPlaying) && "border-violet-500/60 bg-violet-500/15 text-violet-300"
                )}
                aria-disabled={isLoading || isPlaying}
                aria-label={isPlaying ? `${voice.name} preview playing` : `Play ${voice.name} preview`}
              >
                {isLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isPlaying ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
              </span>
              {active && <Check className="w-4 h-4 text-violet-400" />}
            </button>
          );
        })}
      </div>

      {/* Speed */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Speed</Label>
          <span className="text-xs font-mono text-violet-400">{data.voiceSpeed.toFixed(1)}x</span>
        </div>
        <input
          type="range"
          min="0.8"
          max="1.5"
          step="0.1"
          value={data.voiceSpeed}
          onChange={e => update({ voiceSpeed: parseFloat(e.target.value) })}
          className="w-full accent-violet-500"
        />
        <div className="flex justify-between text-[10px] text-muted-foreground">
          <span>0.8x Slow</span>
          <span>1.0x Normal</span>
          <span>1.5x Fast</span>
        </div>
      </div>
    </div>
  );
}

// ─── Step 4: Presenter ────────────────────────────────────────────────────────

function Step4Presenter({ data, update, presenters }: {
  data: WizardData;
  update: (p: Partial<WizardData>) => void;
  presenters?: Array<{ id: number; name: string; localImagePath?: string | null }>;
}) {
  const ENGINE_OPTIONS = [
    {
      value: "animated" as const,
      label: "Animated Slides",
      desc: "AI-generated cinematic HTML slides with animations",
      icon: Sparkles,
      badge: "Recommended",
      locked: false,
    },
    {
      value: "sadtalker" as const,
      label: "SadTalker",
      desc: "Lip-synced talking head from a photo (local AI)",
      icon: Cpu,
      badge: "Local AI",
      locked: false,
    },
    {
      value: "heygen" as const,
      label: "HeyGen",
      desc: "Professional AI avatar (requires API key)",
      icon: Cloud,
      badge: "API Key Required",
      locked: true,
    },
  ];

  const needsPresenter = data.avatarEngine === "sadtalker" || data.avatarEngine === "heygen";

  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-bold text-lg">Presenter Mode</h3>
        <p className="text-sm text-muted-foreground mt-1">Choose how your video will be presented.</p>
      </div>

      {/* Engine selector */}
      <div className="space-y-2">
        {ENGINE_OPTIONS.map(opt => {
          const Icon = opt.icon;
          const active = data.avatarEngine === opt.value;
          return (
            <button
              key={opt.value}
              onClick={() => {
                if (opt.locked) {
                  toast.error("HeyGen requires an API key. Add HEYGEN_API_KEY to your .env file.");
                  return;
                }
                update({ avatarEngine: opt.value, ...(opt.value === "animated" ? { presenterId: null, presenterName: "" } : {}) });
              }}
              className={cn(
                "w-full p-3.5 rounded-xl border flex items-center gap-3 transition-all text-left",
                opt.locked ? "opacity-50 cursor-not-allowed border-border/30" :
                active ? "border-emerald-500/60 bg-emerald-500/10 shadow-md shadow-emerald-500/10" : "border-border/50 hover:border-emerald-500/30"
              )}
            >
              <div className={cn(
                "w-9 h-9 rounded-xl flex items-center justify-center shrink-0",
                active ? "bg-emerald-500/20" : "bg-muted/30"
              )}>
                <Icon className={cn("w-5 h-5", active ? "text-emerald-400" : "text-muted-foreground")} />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <p className={cn("font-semibold text-sm", active ? "text-emerald-300" : "text-foreground")}>{opt.label}</p>
                  <span className={cn(
                    "text-[10px] px-1.5 py-0.5 rounded-full font-medium",
                    opt.locked ? "bg-orange-500/20 text-orange-400" :
                    opt.value === "animated" ? "bg-blue-500/20 text-blue-400" : "bg-muted/40 text-muted-foreground"
                  )}>{opt.badge}</span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{opt.desc}</p>
              </div>
              {active && !opt.locked && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
              {opt.locked && <AlertCircle className="w-4 h-4 text-orange-400 shrink-0" />}
            </button>
          );
        })}
      </div>

      {/* Presenter picker (for SadTalker/HeyGen) */}
      {needsPresenter && (
        <div className="space-y-2">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Select Presenter</Label>
          {!presenters || presenters.length === 0 ? (
            <div className="p-4 rounded-xl border border-border/50 bg-muted/10 text-center">
              <p className="text-sm text-muted-foreground">No presenters found. Add one in the Presenters section first.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {presenters.map(p => (
                <button
                  key={p.id}
                  onClick={() => update({ presenterId: p.id, presenterName: p.name })}
                  className={cn(
                    "p-3 rounded-xl border flex items-center gap-2.5 transition-all text-left",
                    data.presenterId === p.id ? "border-emerald-500/60 bg-emerald-500/10" : "border-border/50 hover:border-emerald-500/30"
                  )}
                >
                  <div className="w-8 h-8 rounded-full bg-muted/40 flex items-center justify-center text-xs font-bold shrink-0">
                    {p.name[0]}
                  </div>
                  <span className="text-sm font-medium truncate">{p.name}</span>
                  {data.presenterId === p.id && <Check className="w-4 h-4 text-emerald-400 ml-auto shrink-0" />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Step 5: Render ───────────────────────────────────────────────────────────

function Step5Render({ projectId, data, update }: {
  projectId: number;
  data: WizardData;
  update: (p: Partial<WizardData>) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const utils = trpc.useUtils();
  const { data: mediaAssets = [] } = trpc.mediaAssets.listByProject.useQuery({ projectId });
  const deleteMediaMutation = trpc.mediaAssets.delete.useMutation({
    onSuccess: (_result, variables) => {
      update({ localMediaAssetIds: data.localMediaAssetIds.filter(id => id !== variables.id) });
      utils.mediaAssets.listByProject.invalidate({ projectId });
      toast.success("Media removed");
    },
    onError: (err) => toast.error(err.message),
  });

  const toggleFormat = (value: FormatValue) => {
    const current = data.formats;
    if (current.includes(value)) {
      if (current.length <= 1) return; // must keep at least one
      update({ formats: current.filter(f => f !== value) });
    } else {
      update({ formats: [...current, value] });
    }
  };

  const toggleLocalMedia = (id: number) => {
    const selected = data.localMediaAssetIds.includes(id);
    update({
      localMediaAssetIds: selected
        ? data.localMediaAssetIds.filter(assetId => assetId !== id)
        : [...data.localMediaAssetIds, id],
    });
  };

  const handleLocalMediaUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    try {
      const formData = new FormData();
      Array.from(files).forEach(file => formData.append("media", file));
      const response = await fetch(`/api/projects/${projectId}/media`, {
        method: "POST",
        body: formData,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Upload failed");
      const uploaded = (payload.assets ?? []) as LocalMediaAsset[];
      const uploadedIds = uploaded.map(asset => asset.id).filter(Boolean);
      update({ localMediaAssetIds: [...data.localMediaAssetIds, ...uploadedIds] });
      await utils.mediaAssets.listByProject.invalidate({ projectId });
      toast.success(`${uploadedIds.length} media file${uploadedIds.length === 1 ? "" : "s"} added`);
    } catch (err: any) {
      toast.error(err.message || "Upload failed");
    } finally {
      setUploadingMedia(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-bold text-lg">Ready to render</h3>
        <p className="text-sm text-muted-foreground mt-1">Choose your visual theme, output formats, and render quality.</p>
      </div>

      {/* Summary */}
      <div className="p-4 rounded-xl border border-border/50 bg-muted/20 space-y-2.5">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Summary</p>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div>
            <span className="text-muted-foreground text-xs">Video</span>
            <p className="font-medium truncate">{data.videoTitle || data.roadmapPageName || "Untitled"}</p>
          </div>
          <div>
            <span className="text-muted-foreground text-xs">Voice</span>
            <p className="font-medium">{data.voiceName} ({data.voiceSpeed.toFixed(1)}x)</p>
          </div>
          <div>
            <span className="text-muted-foreground text-xs">Script</span>
            <p className="font-medium">{data.scriptId ? `Script #${data.scriptId}` : "None"}</p>
          </div>
          <div>
            <span className="text-muted-foreground text-xs">Presenter</span>
            <p className="font-medium">{data.presenterName || "Animated slides"}</p>
          </div>
        </div>
      </div>

      {/* Theme selector */}
      <div className="space-y-2.5">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold flex items-center gap-1.5">
          <Palette className="w-3 h-3" />
          Visual Theme
        </Label>
        <div className="grid grid-cols-4 gap-1.5">
          {THEME_OPTIONS.map(opt => {
            const active = data.theme === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => update({ theme: opt.value as WizardData["theme"] })}
                className={cn(
                  "p-2.5 rounded-xl border flex flex-col items-center gap-1 transition-all text-center",
                  active ? "border-violet-500/60 bg-violet-500/10 shadow-md shadow-violet-500/10" : "border-border/50 hover:border-violet-500/30"
                )}
              >
                <span className={cn(
                  "text-[9px] font-bold px-1.5 py-0.5 rounded-full",
                  active ? "bg-violet-500/30 text-violet-300" : "bg-muted/40 text-muted-foreground"
                )}>{opt.tag}</span>
                <span className={cn("font-semibold text-xs", active ? "text-violet-300" : "text-foreground")}>{opt.label}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">{THEME_OPTIONS.find(t => t.value === data.theme)?.desc}</p>
      </div>

      {/* Website URL for color extraction */}
      <div className="space-y-2">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Website URL (optional)</Label>
        <input
          type="url"
          value={data.websiteUrl}
          onChange={e => update({ websiteUrl: e.target.value })}
          placeholder="https://yourwebsite.com — extract brand colors automatically"
          className="w-full px-3 py-2 rounded-lg border border-border/50 bg-muted/20 text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-violet-500/50"
        />
      </div>

      {/* Local media */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Local Media</Label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={uploadingMedia}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploadingMedia ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Add files
          </Button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          className="hidden"
          onChange={event => handleLocalMediaUpload(event.target.files)}
        />
        {mediaAssets.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {(mediaAssets as LocalMediaAsset[]).map(asset => {
              const selected = data.localMediaAssetIds.includes(asset.id);
              const MediaIcon = asset.type === "video" ? Video : ImageIcon;
              return (
                <div
                  key={asset.id}
                  className={cn(
                    "group relative overflow-hidden rounded-xl border bg-muted/10",
                    selected ? "border-rose-500/60 shadow-md shadow-rose-500/10" : "border-border/50"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => toggleLocalMedia(asset.id)}
                    className="block w-full text-left"
                  >
                    <div className="aspect-video bg-muted/30 overflow-hidden">
                      {asset.type === "image" ? (
                        <img
                          src={`/api/project-media/${asset.id}/file`}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <video
                          src={`/api/project-media/${asset.id}/file`}
                          muted
                          playsInline
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="p-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <MediaIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span className="text-xs font-medium truncate">{asset.originalName}</span>
                      </div>
                      {asset.fileSizeMb != null && (
                        <span className="text-[10px] text-muted-foreground">{asset.fileSizeMb} MB</span>
                      )}
                    </div>
                    {selected && (
                      <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-rose-500 flex items-center justify-center">
                        <Check className="w-3 h-3 text-white" />
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    className="absolute top-2 left-2 w-5 h-5 rounded-full bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                    onClick={() => deleteMediaMutation.mutate({ id: asset.id })}
                    aria-label="Remove media"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Export Formats — multi-select checkboxes */}
      <div className="space-y-2.5">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Export Formats</Label>
        <p className="text-xs text-muted-foreground -mt-1">Select one or more. A separate render job is created for each.</p>
        <div className="grid grid-cols-3 gap-2">
          {FORMAT_OPTIONS.map(opt => {
            const Icon = opt.icon;
            const checked = data.formats.includes(opt.value);
            return (
              <button
                key={opt.value}
                onClick={() => toggleFormat(opt.value)}
                className={cn(
                  "p-3 rounded-xl border flex flex-col items-center gap-1.5 transition-all relative",
                  checked ? "border-rose-500/60 bg-rose-500/10 shadow-md shadow-rose-500/10" : "border-border/50 hover:border-rose-500/30"
                )}
              >
                {/* Checkbox indicator */}
                <div className={cn(
                  "absolute top-2 right-2 w-4 h-4 rounded border flex items-center justify-center transition-all",
                  checked ? "bg-rose-500 border-rose-500" : "border-muted-foreground/40"
                )}>
                  {checked && <Check className="w-3 h-3 text-white" />}
                </div>
                <Icon className={cn("w-5 h-5", checked ? "text-rose-400" : "text-muted-foreground")} />
                <span className={cn("font-bold text-sm", checked ? "text-rose-300" : "text-foreground")}>{opt.label}</span>
                <span className="text-[10px] text-muted-foreground text-center">{opt.desc}</span>
                {opt.optional && <span className="text-[9px] text-muted-foreground/60 italic">Optional</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Render Quality — radio cards */}
      <div className="space-y-2.5">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Render Quality</Label>
        <div className="space-y-2">
          {QUALITY_OPTIONS.map(opt => {
            const active = data.quality === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => update({ quality: opt.value })}
                className={cn(
                  "w-full p-3.5 rounded-xl border text-left transition-all",
                  active
                    ? opt.tagColor === "sky" ? "border-sky-500/60 bg-sky-500/10 shadow-md shadow-sky-500/10"
                    : opt.tagColor === "amber" ? "border-amber-500/60 bg-amber-500/10 shadow-md shadow-amber-500/10"
                    : "border-emerald-500/60 bg-emerald-500/10 shadow-md shadow-emerald-500/10"
                    : "border-border/50 hover:border-white/20"
                )}
              >
                <div className="flex items-center gap-2.5">
                  <div className={cn(
                    "w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0",
                    active
                      ? opt.tagColor === "sky" ? "border-sky-400 bg-sky-400"
                      : opt.tagColor === "amber" ? "border-amber-400 bg-amber-400"
                      : "border-emerald-400 bg-emerald-400"
                      : "border-muted-foreground/40"
                  )}>
                    {active && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <p className={cn("font-semibold text-sm", active ? "text-foreground" : "text-foreground")}>{opt.label}</p>
                      <span className={cn(
                        "text-[9px] font-bold px-1.5 py-0.5 rounded-full",
                        opt.tagColor === "sky" ? "bg-sky-500/20 text-sky-400"
                        : opt.tagColor === "amber" ? "bg-amber-500/20 text-amber-400"
                        : "bg-emerald-500/20 text-emerald-400"
                      )}>{opt.tag}</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">{opt.desc}</p>
                  </div>
                </div>
                {opt.warning && active && (
                  <div className="mt-2.5 flex items-center gap-2 text-xs text-amber-400 bg-amber-500/10 rounded-lg px-3 py-2">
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
  );
}
