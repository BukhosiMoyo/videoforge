import { useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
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
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { normaliseUrl } from "@/lib/url";
import {
  ArrowRight,
  ArrowLeft,
  Globe,
  FolderOpen,
  Palette,
  Target,
  CheckCircle2,
  Loader2,
  Sparkles,
  Film,
  Mic,
  BarChart3,
} from "lucide-react";

const TONES = [
  { value: "professional", label: "Professional", desc: "Polished, authoritative, business-ready" },
  { value: "conversational", label: "Conversational", desc: "Warm, approachable, like talking to a friend" },
  { value: "energetic", label: "Energetic", desc: "Fast-paced, exciting, high-energy" },
  { value: "educational", label: "Educational", desc: "Clear, informative, step-by-step" },
  { value: "authoritative", label: "Authoritative", desc: "Expert, confident, industry-leading" },
] as const;

const STEPS = [
  {
    id: 1,
    label: "Project Name",
    sublabel: "Name & describe your project",
    icon: Target,
    color: "from-blue-600 to-blue-500",
  },
  {
    id: 2,
    label: "Website & Source",
    sublabel: "Connect your website",
    icon: Globe,
    color: "from-indigo-600 to-blue-500",
  },
  {
    id: 3,
    label: "Brand & Tone",
    sublabel: "Colours and voice style",
    icon: Palette,
    color: "from-violet-600 to-indigo-500",
  },
  {
    id: 4,
    label: "Audience & Goals",
    sublabel: "Who you're talking to",
    icon: Target,
    color: "from-purple-600 to-violet-500",
  },
];

const FEATURES = [
  { icon: Film, label: "Multi-format renders", desc: "16:9, 9:16, 1:1" },
  { icon: Mic, label: "AI voiceover", desc: "8 natural voices" },
  { icon: Sparkles, label: "Script generation", desc: "Scene-by-scene AI" },
  { icon: BarChart3, label: "Roadmap tracker", desc: "10-page video plan" },
];

interface WizardData {
  name: string;
  websiteUrl: string;
  localFolderPath: string;
  brandPrimary: string;
  brandSecondary: string;
  tone: "professional" | "conversational" | "energetic" | "educational" | "authoritative";
  targetAudience: string;
  conversionGoal: string;
  description: string;
}

interface ProjectWizardProps {
  onClose?: () => void;
}

export default function ProjectWizard({ onClose }: ProjectWizardProps) {
  const [step, setStep] = useState(1);
  const [direction, setDirection] = useState(1); // 1 = forward, -1 = back
  const [isGeneratingDesc, setIsGeneratingDesc] = useState(false);
  const [, setLocation] = useLocation();
  const [data, setData] = useState<WizardData>({
    name: "",
    websiteUrl: "",
    localFolderPath: "",
    brandPrimary: "#3B82F6",
    brandSecondary: "#8B5CF6",
    tone: "professional",
    targetAudience: "",
    conversionGoal: "",
    description: "",
  });

  const utils = trpc.useUtils();

  const generateDescription = trpc.projects.generateDescription.useMutation({
    onMutate: () => setIsGeneratingDesc(true),
    onSettled: () => setIsGeneratingDesc(false),
    onSuccess: ({ description }) => {
      if (description) {
        set("description", description);
        toast.success("Description generated!");
      }
    },
    onError: (e) => toast.error(`AI failed: ${e.message}`),
  });

  const createProject = trpc.projects.create.useMutation({
    onSuccess: async (result) => {
      await utils.projects.list.invalidate();
      const id = (result as unknown as { insertId?: number })?.insertId ?? 0;
      toast.success(`Project "${data.name}" created!`);
      if (id) {
        setLocation(`/projects/${id}`);
      } else {
        const projects = await utils.projects.list.fetch();
        const latest = projects?.[projects.length - 1];
        if (latest) setLocation(`/projects/${latest.id}`);
      }
      onClose?.();
    },
    onError: (e) => toast.error(e.message),
  });

  const set = (field: keyof WizardData, value: string) =>
    setData(prev => ({ ...prev, [field]: value }));

  const canNext = () => {
    if (step === 1) return data.name.trim().length > 0;
    return true;
  };

  const goNext = () => {
    if (!canNext()) return;
    setDirection(1);
    setStep(s => s + 1);
  };

  const goBack = () => {
    setDirection(-1);
    setStep(s => s - 1);
  };

  const handleSubmit = () => {
    createProject.mutate({
      name: data.name,
      websiteUrl: data.websiteUrl || undefined,
      localFolderPath: data.localFolderPath || undefined,
      brandPrimary: data.brandPrimary,
      brandSecondary: data.brandSecondary,
      tone: data.tone,
      targetAudience: data.targetAudience || undefined,
      conversionGoal: data.conversionGoal || undefined,
      description: data.description || undefined,
    });
  };

  const currentStep = STEPS[step - 1];
  const progress = ((step - 1) / (STEPS.length - 1)) * 100;

  const slideVariants = {
    enter: (dir: number) => ({ x: dir > 0 ? 48 : -48, opacity: 0 }),
    center: { x: 0, opacity: 1 },
    exit: (dir: number) => ({ x: dir > 0 ? -48 : 48, opacity: 0 }),
  };

  return (
    /* Outer wrapper fills the entire dialog */
    <div className="flex w-full h-full overflow-hidden">

      {/* ── Left panel — hidden on small screens ── */}
      <div className="relative hidden sm:flex w-64 lg:w-72 shrink-0 flex-col bg-gradient-to-b from-blue-950 via-blue-900 to-indigo-950 p-6 overflow-hidden">
        {/* Decorative orbs */}
        <div className="absolute -top-10 -left-10 w-48 h-48 rounded-full bg-blue-500/20 blur-3xl pointer-events-none" />
        <div className="absolute bottom-10 -right-10 w-36 h-36 rounded-full bg-indigo-500/20 blur-3xl pointer-events-none" />

        {/* Logo / brand */}
        <div className="flex items-center gap-2.5 mb-8 relative z-10">
          <div className="w-8 h-8 rounded-lg bg-blue-500/30 border border-blue-400/30 flex items-center justify-center">
            <Film className="w-4 h-4 text-blue-300" />
          </div>
          <span className="text-sm font-semibold text-blue-100">VideoForge</span>
        </div>

        {/* Step list */}
        <div className="space-y-1 relative z-10 flex-1">
          {STEPS.map((s) => {
            const isActive = s.id === step;
            const isDone = s.id < step;
            return (
              <div
                key={s.id}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 transition-all ${
                  isActive
                    ? "bg-white/10 border border-white/10"
                    : isDone
                    ? "opacity-70"
                    : "opacity-40"
                }`}
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold transition-all ${
                    isDone
                      ? "bg-blue-400 text-blue-950"
                      : isActive
                      ? "bg-white/20 border border-white/30 text-white"
                      : "bg-white/5 border border-white/10 text-white/50"
                  }`}
                >
                  {isDone ? <CheckCircle2 className="w-3.5 h-3.5" /> : s.id}
                </div>
                <div>
                  <p className={`text-xs font-semibold leading-tight ${isActive ? "text-white" : "text-white/70"}`}>
                    {s.label}
                  </p>
                  <p className="text-[10px] text-white/40 leading-tight mt-0.5">{s.sublabel}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Feature list */}
        <div className="mt-6 space-y-2.5 relative z-10 border-t border-white/10 pt-4">
          {FEATURES.map(({ icon: Icon, label, desc }) => (
            <div key={label} className="flex items-center gap-2.5">
              <Icon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <div>
                <p className="text-[11px] font-medium text-white/70">{label}</p>
                <p className="text-[10px] text-white/30">{desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Right panel — fills all remaining space ── */}
      <div className="flex-1 flex flex-col bg-background min-w-0">

        {/* Progress bar */}
        <div className="h-1 bg-border/50 shrink-0">
          <motion.div
            className="h-full bg-gradient-to-r from-blue-500 to-indigo-500"
            animate={{ width: `${progress === 0 ? 3 : progress}%` }}
            transition={{ duration: 0.4, ease: "easeInOut" }}
          />
        </div>

        {/* Step header */}
        <div className="px-8 sm:px-10 pt-7 pb-5 border-b border-border/40 shrink-0">
          <motion.div
            key={`header-${step}`}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
          >
            {/* Mobile-only step indicator */}
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-semibold text-blue-400 uppercase tracking-widest">
                Step {step} of {STEPS.length}
              </span>
            </div>
            <h2 className="text-2xl font-bold tracking-tight">{currentStep.label}</h2>
            <p className="text-sm text-muted-foreground mt-1">{currentStep.sublabel}</p>
          </motion.div>
        </div>

        {/* Animated step content — scrollable, fills remaining height */}
        <div className="flex-1 overflow-y-auto px-8 sm:px-10 py-7">
          <AnimatePresence mode="wait" custom={direction}>
            <motion.div
              key={step}
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.28, ease: "easeInOut" }}
              className="space-y-6 max-w-2xl"
            >
              {/* ── Step 1: Name & Description ── */}
              {step === 1 && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="proj-name" className="text-sm font-semibold">
                      Project name <span className="text-red-400">*</span>
                    </Label>
                    <Input
                      id="proj-name"
                      placeholder="e.g. Symaxx Digital, My Brand, Client XYZ"
                      value={data.name}
                      onChange={e => set("name", e.target.value)}
                      onKeyDown={e => e.key === "Enter" && canNext() && goNext()}
                      autoFocus
                      className="h-12 text-base"
                    />
                    <p className="text-xs text-muted-foreground">
                      Usually the brand or website you are creating videos for.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="proj-desc" className="text-sm font-semibold">
                        Short description{" "}
                        <span className="text-muted-foreground font-normal">(optional)</span>
                      </Label>
                      <button
                        type="button"
                        disabled={!data.name.trim() || isGeneratingDesc}
                        onClick={() => generateDescription.mutate({ name: data.name.trim() })}
                        className={cn(
                          "flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md border transition-all shrink-0",
                          data.name.trim() && !isGeneratingDesc
                            ? "border-blue-500/40 bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 hover:border-blue-500/60"
                            : "border-border/40 bg-transparent text-muted-foreground/40 cursor-not-allowed"
                        )}
                        title={data.name.trim() ? "Generate description with AI" : "Enter a project name first"}
                      >
                        {isGeneratingDesc ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        {isGeneratingDesc ? "Generating…" : "AI auto-fill"}
                      </button>
                    </div>
                    <Textarea
                      id="proj-desc"
                      placeholder="What is this project about? What kind of videos will you create?"
                      value={data.description}
                      onChange={e => set("description", e.target.value)}
                      rows={5}
                      className="resize-none text-sm leading-relaxed"
                    />
                    {!data.name.trim() && (
                      <p className="text-[11px] text-muted-foreground/50">
                        Enter a project name above to unlock AI auto-fill.
                      </p>
                    )}
                  </div>
                </>
              )}

              {/* ── Step 2: Website & Source ── */}
              {step === 2 && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="proj-url" className="text-sm font-semibold flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-blue-400" />
                      Website URL{" "}
                      <span className="text-muted-foreground font-normal">(optional)</span>
                    </Label>
                    <Input
                      id="proj-url"
                      placeholder="symaxx.com"
                      value={data.websiteUrl}
                      onChange={e => set("websiteUrl", e.target.value)}
                      onBlur={e => set("websiteUrl", normaliseUrl(e.target.value))}
                      className="h-12"
                    />
                    <p className="text-xs text-muted-foreground">
                      Used to fetch your sitemap and auto-suggest video pages for each section of your site.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="proj-folder" className="text-sm font-semibold flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                      Local project folder{" "}
                      <span className="text-muted-foreground font-normal">(optional)</span>
                    </Label>
                    <Input
                      id="proj-folder"
                      placeholder="/Users/maxx/Projects/Symaxx Website"
                      value={data.localFolderPath}
                      onChange={e => set("localFolderPath", e.target.value)}
                      className="h-12 font-mono text-sm"
                    />
                    <p className="text-xs text-muted-foreground">
                      Full path to your local website codebase. Enables reading page content for richer AI scripts.
                    </p>
                  </div>

                  <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-4 flex gap-3">
                    <Sparkles className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                    <p className="text-sm text-blue-300/80 leading-relaxed">
                      Both fields are optional. You can always add them later in Project Settings. Providing a URL unlocks the AI sitemap analysis and smart video suggestions on your project dashboard.
                    </p>
                  </div>
                </>
              )}

              {/* ── Step 3: Brand & Tone ── */}
              {step === 3 && (
                <>
                  <div className="grid grid-cols-2 gap-5">
                    <div className="space-y-2">
                      <Label htmlFor="brand-primary" className="text-sm font-semibold">Primary colour</Label>
                      <div className="flex gap-2 items-center">
                        <input
                          type="color"
                          id="brand-primary"
                          value={data.brandPrimary}
                          onChange={e => set("brandPrimary", e.target.value)}
                          className="w-12 h-12 rounded-lg border border-border cursor-pointer bg-transparent p-0.5 block shrink-0"
                        />
                        <Input
                          value={data.brandPrimary}
                          onChange={e => set("brandPrimary", e.target.value)}
                          className="h-12 font-mono text-sm flex-1"
                          maxLength={7}
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="brand-secondary" className="text-sm font-semibold">Accent colour</Label>
                      <div className="flex gap-2 items-center">
                        <input
                          type="color"
                          id="brand-secondary"
                          value={data.brandSecondary}
                          onChange={e => set("brandSecondary", e.target.value)}
                          className="w-12 h-12 rounded-lg border border-border cursor-pointer bg-transparent p-0.5 shrink-0"
                        />
                        <Input
                          value={data.brandSecondary}
                          onChange={e => set("brandSecondary", e.target.value)}
                          className="h-12 font-mono text-sm flex-1"
                          maxLength={7}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Live preview swatch */}
                  <div
                    className="h-14 rounded-xl border border-border/50 overflow-hidden shadow-inner"
                    style={{ background: `linear-gradient(135deg, ${data.brandPrimary}, ${data.brandSecondary})` }}
                  />

                  <div className="space-y-2">
                    <Label className="text-sm font-semibold">Tone of voice</Label>
                    <div className="grid grid-cols-1 gap-2">
                      {TONES.map(t => (
                        <button
                          key={t.value}
                          type="button"
                          onClick={() => set("tone", t.value)}
                          className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-left transition-all ${
                            data.tone === t.value
                              ? "border-blue-500/60 bg-blue-500/10 text-foreground"
                              : "border-border/50 hover:border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${data.tone === t.value ? "bg-blue-400" : "bg-border"}`} />
                          <div>
                            <span className="text-sm font-medium">{t.label}</span>
                            <span className="text-xs text-muted-foreground ml-2">{t.desc}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* ── Step 4: Audience & Goals ── */}
              {step === 4 && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="audience" className="text-sm font-semibold">Target audience</Label>
                    <Textarea
                      id="audience"
                      placeholder="e.g. South African small business owners aged 30–55 who are frustrated with agencies that don't deliver results"
                      value={data.targetAudience}
                      onChange={e => set("targetAudience", e.target.value)}
                      rows={4}
                      className="resize-none text-sm leading-relaxed"
                    />
                    <p className="text-xs text-muted-foreground">
                      Be specific — the more detail you give, the better the AI scripts will speak to your audience.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="goal" className="text-sm font-semibold">Primary conversion goal</Label>
                    <Textarea
                      id="goal"
                      placeholder="e.g. Book a free discovery call, Request a proposal, Sign up for a free audit"
                      value={data.conversionGoal}
                      onChange={e => set("conversionGoal", e.target.value)}
                      rows={3}
                      className="resize-none text-sm leading-relaxed"
                    />
                  </div>

                  {/* Summary card */}
                  {data.name && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="rounded-xl border border-border/50 bg-card/60 p-5 space-y-3"
                    >
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Project summary</p>
                      <div className="flex items-center gap-2.5">
                        <div
                          className="w-6 h-6 rounded-md shrink-0"
                          style={{ background: `linear-gradient(135deg, ${data.brandPrimary}, ${data.brandSecondary})` }}
                        />
                        <p className="text-sm font-semibold">{data.name}</p>
                      </div>
                      {data.description && (
                        <p className="text-xs text-muted-foreground leading-relaxed">{data.description}</p>
                      )}
                      {data.websiteUrl && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                          <Globe className="w-3 h-3" /> {data.websiteUrl}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground capitalize">Tone: {data.tone}</p>
                    </motion.div>
                  )}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Navigation footer — always pinned to bottom */}
        <div className="px-8 sm:px-10 py-5 border-t border-border/40 flex items-center justify-between shrink-0 bg-background">
          <Button
            variant="ghost"
            onClick={() => step > 1 ? goBack() : onClose?.()}
            className="gap-2 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="w-4 h-4" />
            {step === 1 ? "Cancel" : "Back"}
          </Button>

          <div className="flex items-center gap-3">
            {/* Dot indicators */}
            <div className="flex gap-1.5">
              {STEPS.map(s => (
                <div
                  key={s.id}
                  className={`rounded-full transition-all duration-300 ${
                    s.id === step
                      ? "w-5 h-2 bg-blue-500"
                      : s.id < step
                      ? "w-2 h-2 bg-blue-500/50"
                      : "w-2 h-2 bg-border"
                  }`}
                />
              ))}
            </div>

            {step < 4 ? (
              <Button
                onClick={goNext}
                disabled={!canNext()}
                className="gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white border-0 shadow-lg shadow-blue-500/20 px-6"
              >
                Continue
                <ArrowRight className="w-4 h-4" />
              </Button>
            ) : (
              <Button
                onClick={handleSubmit}
                disabled={createProject.isPending || !data.name.trim()}
                className="gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white border-0 shadow-lg shadow-blue-500/20 px-7"
              >
                {createProject.isPending ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Creating…</>
                ) : (
                  <><CheckCircle2 className="w-4 h-4" /> Create Project</>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
