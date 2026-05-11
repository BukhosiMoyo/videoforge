import { useState, useEffect, useMemo, useCallback } from "react";
import { trpc } from "@/lib/trpc";
import { useLocation, useParams } from "wouter";
import {
  ArrowLeft, Plus, Trash2, Wand2, Clock, ChevronUp, ChevronDown,
  Save, CheckCircle2, Zap, Eye, EyeOff
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { useAutosave } from "@/hooks/useAutosave";
import { AutosaveIndicator } from "@/components/AutosaveIndicator";

type Scene = {
  id?: number;
  position: number;
  title: string;
  narration: string;
  visualNotes: string;
  charCount?: number;
  durationEstimate?: number;
  isNew?: boolean;
};

const WORDS_PER_SECOND = 2.5;
const estimateDuration = (text: string) =>
  text.trim().split(/\s+/).filter(Boolean).length / WORDS_PER_SECOND;
const formatDuration = (s: number) =>
  s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;

export default function ScriptEditor() {
  // Route is /projects/:projectId/scripts/:scriptId
  const { projectId: projectIdParam, scriptId: scriptIdParam } = useParams<{ projectId: string; scriptId: string }>();
  const [, setLocation] = useLocation();
  const projectId = parseInt(projectIdParam || "0", 10);
  const scriptId = parseInt(scriptIdParam || "0", 10);
  const hasValidId = scriptId > 0;

  const utils = trpc.useUtils();
  const { data: script, isLoading: scriptLoading } = trpc.scripts.get.useQuery(
    { id: scriptId },
    { enabled: hasValidId }
  );
  const { data: savedScenes = [], isLoading: scenesLoading } = trpc.scripts.getScenes.useQuery(
    { scriptId },
    { enabled: hasValidId }
  );

  const [scenes, setScenes] = useState<Scene[]>([]);
  const [showEnhance, setShowEnhance] = useState(false);
  const [enhancedScenes, setEnhancedScenes] = useState<Scene[] | null>(null);
  const [showVisualNotes, setShowVisualNotes] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isEnhancing, setIsEnhancing] = useState(false);
  // Block autosave while AI operations are running or scenes haven't loaded yet
  const [autosaveEnabled, setAutosaveEnabled] = useState(false);

  // Sync saved scenes to local state on first load.
  // Also handles the empty-script case: if the server returns no scenes and
  // loading is complete, we still enable autosave so manually-added scenes save.
  useEffect(() => {
    if (scenesLoading) return;
    if (savedScenes.length > 0 && scenes.length === 0) {
      setScenes(savedScenes.map(s => ({
        id: s.id,
        position: s.position,
        title: s.title ?? "",
        narration: s.narration,
        visualNotes: s.visualNotes ?? "",
        charCount: s.charCount ?? 0,
        durationEstimate: s.durationEstimate ?? 0,
      })));
    }
    // Enable autosave once the initial load is done (empty or not)
    setAutosaveEnabled(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenesLoading]);

  const { data: project } = trpc.projects.get.useQuery(
    { id: script?.projectId ?? 0 },
    { enabled: !!script?.projectId }
  );

  const addSceneMutation = trpc.scripts.addScene.useMutation({
    onSuccess: (newScene) => {
      // Merge the real DB id back into local state so subsequent autosaves
      // use updateScene instead of addScene, preventing duplicate creation.
      setScenes(prev =>
        prev.map(s =>
          s.isNew && s.position === newScene.position && s.title === newScene.title
            ? { ...s, id: newScene.id, isNew: false }
            : s
        )
      );
      utils.scripts.getScenes.invalidate({ scriptId });
    },
    onError: (e) => toast.error(e.message),
  });

  const updateSceneMutation = trpc.scripts.updateScene.useMutation({
    onSuccess: () => utils.scripts.getScenes.invalidate({ scriptId }),
  });

  const deleteSceneMutation = trpc.scripts.deleteScene.useMutation({
    onSuccess: () => utils.scripts.getScenes.invalidate({ scriptId }),
    onError: (e) => toast.error(e.message),
  });

  const updateScriptMutation = trpc.scripts.update.useMutation({
    onSuccess: () => utils.scripts.get.invalidate({ id: scriptId }),
  });

  const generateMutation = trpc.scripts.generateScript.useMutation({
    onSuccess: (data) => {
      setAutosaveEnabled(false);
      setScenes(data.scenes.map(s => ({ ...s, isNew: true })));
      setIsGenerating(false);
      // Re-enable autosave after a tick so the bulk scene update doesn't fire immediately
      setTimeout(() => setAutosaveEnabled(true), 100);
      toast.success("Script generated! Review and save each scene.");
    },
    onError: (e) => { setIsGenerating(false); toast.error(e.message); },
  });

  const enhanceMutation = trpc.scripts.enhanceScript.useMutation({
    onSuccess: (data) => {
      setEnhancedScenes(data.scenes.map(s => ({ ...s })));
      setIsEnhancing(false);
      setShowEnhance(true);
      toast.success("Enhancement ready — compare and accept changes.");
    },
    onError: (e) => { setIsEnhancing(false); toast.error(e.message); },
  });

  const totalDuration = scenes.reduce((sum, s) => sum + estimateDuration(s.narration), 0);
  const totalChars = scenes.reduce((sum, s) => sum + s.narration.length, 0);

  // ─── Autosave ────────────────────────────────────────────────────────────────

  /**
   * Stable snapshot of scenes for autosave comparison.
   * We only watch narration, title, and visualNotes — the fields that matter for content.
   * Position changes (reorder) are included so order is also autosaved.
   */
  const scenesSnapshot = useMemo(
    () =>
      scenes.map(s => ({
        id: s.id,
        position: s.position,
        title: s.title,
        narration: s.narration,
        visualNotes: s.visualNotes,
        isNew: s.isNew,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(scenes.map(s => ({ id: s.id, p: s.position, t: s.title, n: s.narration, v: s.visualNotes })))]
  );

  const performSave = useCallback(
    async (snapshot: typeof scenesSnapshot) => {
      const ops: Promise<unknown>[] = [];
      for (const scene of snapshot) {
        if (!scene.narration.trim()) continue;
        if (scene.id && !scene.isNew) {
          ops.push(
            updateSceneMutation.mutateAsync({
              id: scene.id,
              title: scene.title,
              narration: scene.narration,
              visualNotes: scene.visualNotes,
              position: scene.position,
            })
          );
        } else if (scene.isNew) {
          ops.push(
            addSceneMutation.mutateAsync({
              scriptId,
              position: scene.position,
              title: scene.title,
              narration: scene.narration,
              visualNotes: scene.visualNotes,
            })
          );
        }
      }
      await Promise.all(ops);
      // Update total duration on the script record
      await updateScriptMutation.mutateAsync({
        id: scriptId,
        totalDurationEstimate: scenes.reduce((sum, s) => sum + estimateDuration(s.narration), 0),
      });
      // After saving new scenes, invalidate so they get real IDs from the DB
      if (snapshot.some(s => s.isNew)) {
        await utils.scripts.getScenes.invalidate({ scriptId });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scriptId, scenes]
  );

  const { status: saveStatus, saveNow, hasUnsavedChanges, lastSavedAt } = useAutosave({
    data: scenesSnapshot,
    onSave: performSave,
    debounceMs: 1500,
    enabled: autosaveEnabled && !isGenerating && !isEnhancing,
  });

  // ─── Navigation guard ────────────────────────────────────────────────────────
  // Warn the user if they try to navigate away with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // ─── Scene handlers ──────────────────────────────────────────────────────────

  const handleAddScene = () => {
    setScenes(prev => [...prev, {
      position: prev.length,
      title: `Scene ${prev.length + 1}`,
      narration: "",
      visualNotes: "",
      isNew: true,
    }]);
  };

  const handleSceneChange = (index: number, field: keyof Scene, value: string) => {
    setScenes(prev => prev.map((s, i) => i === index ? { ...s, [field]: value } : s));
  };

  const handleDeleteScene = (index: number) => {
    const scene = scenes[index];
    if (scene.id) {
      deleteSceneMutation.mutate({ id: scene.id });
    }
    setScenes(prev => prev.filter((_, i) => i !== index).map((s, i) => ({ ...s, position: i })));
  };

  const handleMoveScene = (index: number, dir: -1 | 1) => {
    const newScenes = [...scenes];
    const target = index + dir;
    if (target < 0 || target >= newScenes.length) return;
    [newScenes[index], newScenes[target]] = [newScenes[target], newScenes[index]];
    setScenes(newScenes.map((s, i) => ({ ...s, position: i })));
  };

  const handleSaveAll = async () => {
    try {
      await saveNow();
      toast.success("All scenes saved");
    } catch {
      toast.error("Failed to save some scenes");
    }
  };

  const handleApproveScript = () => {
    updateScriptMutation.mutate({ id: scriptId, status: "approved" });
    toast.success("Script approved and ready for render");
  };

  const handleAcceptEnhancement = () => {
    if (!enhancedScenes) return;
    setAutosaveEnabled(false);
    setScenes(enhancedScenes);
    setEnhancedScenes(null);
    setShowEnhance(false);
    updateScriptMutation.mutate({ id: scriptId, status: "enhanced" });
    setTimeout(() => setAutosaveEnabled(true), 100);
    toast.success("Enhanced version applied — autosave will persist changes");
  };

  if (scriptLoading || scenesLoading) {
    return (
      <div className="p-6 space-y-4">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-32 shimmer rounded-xl" />
        ))}
      </div>
    );
  }

  if (!script) return <div className="p-6 text-muted-foreground">Script not found.</div>;
  if (script.projectId !== projectId) {
    return <div className="p-6 text-muted-foreground">Script does not belong to this project.</div>;
  }

  return (
    <div className="flex flex-col h-full">
      {/* ── Top Bar ── */}
      <div className="flex items-center gap-3 px-6 py-4 border-b border-border/50 sticky top-0 bg-background/95 backdrop-blur z-20">
        <Button
          variant="ghost"
          size="icon"
          onClick={async () => {
            if (hasUnsavedChanges) await saveNow();
            setLocation(projectId > 0 ? `/projects/${projectId}/scripts` : "/");
          }}
          className="h-8 w-8 shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
        </Button>

        <div className="flex-1 min-w-0">
          <h1 className="font-bold text-base truncate">{script.title}</h1>
          {project && <p className="text-xs text-muted-foreground">{project.name}</p>}
        </div>

        {/* Stats + autosave indicator */}
        <div className="hidden sm:flex items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            {formatDuration(totalDuration)}
          </span>
          <span>{scenes.length} scenes</span>
          <span>{totalChars.toLocaleString()} chars</span>
          <AutosaveIndicator status={saveStatus} lastSavedAt={lastSavedAt} />
        </div>

        <div className="flex items-center gap-2">
          {/* Mobile autosave indicator */}
          <AutosaveIndicator status={saveStatus} lastSavedAt={lastSavedAt} className="sm:hidden" />

          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowVisualNotes(v => !v)}
            className="gap-1.5 text-xs h-8"
          >
            {showVisualNotes ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showVisualNotes ? "Hide" : "Show"} Notes
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setIsEnhancing(true);
              enhanceMutation.mutate({
                projectId,
                scenes: scenes.map(s => ({
                  position: s.position,
                  title: s.title,
                  narration: s.narration,
                  visualNotes: s.visualNotes,
                })),
                tone: project?.tone ?? undefined,
                targetAudience: project?.targetAudience ?? undefined,
                conversionGoal: project?.conversionGoal ?? undefined,
              });
            }}
            disabled={isEnhancing || scenes.length === 0}
            className="gap-1.5 text-xs h-8"
          >
            <Wand2 className="w-3.5 h-3.5" />
            {isEnhancing ? "Enhancing…" : "AI Enhance"}
          </Button>

          <Button
            size="sm"
            onClick={handleSaveAll}
            disabled={saveStatus === "saving"}
            className="bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5 text-xs h-8"
          >
            <Save className="w-3.5 h-3.5" />
            Save All
          </Button>

          {script.status !== "approved" && scenes.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleApproveScript}
              className="gap-1.5 text-xs h-8 text-emerald-400 border-emerald-400/30 hover:bg-emerald-400/10"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Approve
            </Button>
          )}
        </div>
      </div>

      {/* ── Content ── */}
      <div className="flex-1 overflow-auto">
        <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">

          {/* AI Generate (empty state) */}
          {scenes.length === 0 && (
            <div className="glass-card p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                  <Zap className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold text-sm">Generate Script with AI</h3>
                  <p className="text-xs text-muted-foreground">
                    Let AI create a full script based on your project settings
                  </p>
                </div>
                <Button
                  className="ml-auto bg-primary hover:bg-primary/90 text-primary-foreground gap-2"
                  onClick={() => {
                    setIsGenerating(true);
                    generateMutation.mutate({
                      projectId,
                      projectName: project?.name ?? script.title,
                      pageUrl: project?.pageUrl ?? undefined,
                      tone: project?.tone ?? undefined,
                      targetAudience: project?.targetAudience ?? undefined,
                      conversionGoal: project?.conversionGoal ?? undefined,
                      durationTarget: 180,
                    });
                  }}
                  disabled={isGenerating}
                >
                  <Wand2 className="w-4 h-4" />
                  {isGenerating ? "Generating…" : "Generate Script"}
                </Button>
              </div>
              <Separator />
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Or add scenes manually:</span>
                <Button variant="outline" size="sm" onClick={handleAddScene} className="gap-1.5 text-xs">
                  <Plus className="w-3.5 h-3.5" /> Add Scene
                </Button>
              </div>
            </div>
          )}

          {/* Enhancement Comparison */}
          {showEnhance && enhancedScenes && (
            <div className="glass-card p-5 space-y-4 border-primary/30">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-primary" />
                  <span className="font-semibold text-sm">AI Enhancement Ready</span>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { setShowEnhance(false); setEnhancedScenes(null); }}
                    className="text-xs h-7"
                  >
                    Keep Original
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleAcceptEnhancement}
                    className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs h-7 gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Accept Enhanced
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <p className="font-semibold text-muted-foreground mb-2 uppercase tracking-wider text-[10px]">
                    Original
                  </p>
                  {scenes.slice(0, 2).map((s, i) => (
                    <div key={i} className="bg-muted/30 rounded-lg p-3 mb-2">
                      <p className="font-medium mb-1">{s.title}</p>
                      <p className="text-muted-foreground line-clamp-3">{s.narration}</p>
                    </div>
                  ))}
                </div>
                <div>
                  <p className="font-semibold text-primary mb-2 uppercase tracking-wider text-[10px]">
                    Enhanced
                  </p>
                  {enhancedScenes.slice(0, 2).map((s, i) => (
                    <div key={i} className="bg-primary/5 border border-primary/20 rounded-lg p-3 mb-2">
                      <p className="font-medium mb-1">{s.title}</p>
                      <p className="text-muted-foreground line-clamp-3">{s.narration}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Scene Cards */}
          {scenes.map((scene, index) => {
            const duration = estimateDuration(scene.narration);
            return (
              <div key={index} className="glass-card p-5 space-y-4 group">
                <div className="flex items-center gap-3">
                  <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <span className="text-xs font-bold text-primary">{index + 1}</span>
                  </div>
                  <Input
                    value={scene.title}
                    onChange={e => handleSceneChange(index, "title", e.target.value)}
                    placeholder="Scene title"
                    className="flex-1 h-8 text-sm font-semibold bg-transparent border-transparent hover:border-border focus:border-border"
                  />
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => handleMoveScene(index, -1)}
                      disabled={index === 0}
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => handleMoveScene(index, 1)}
                      disabled={index === scenes.length - 1}
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={() => handleDeleteScene(index)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wider">Narration</Label>
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      ~{formatDuration(duration)} · {scene.narration.length} chars
                    </span>
                  </div>
                  <Textarea
                    value={scene.narration}
                    onChange={e => handleSceneChange(index, "narration", e.target.value)}
                    placeholder="Write what the narrator says…"
                    rows={4}
                    className="text-sm resize-none bg-muted/30 border-border/50 focus:border-primary/50"
                  />
                </div>

                {showVisualNotes && (
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wider">Visual Notes</Label>
                    <Textarea
                      value={scene.visualNotes}
                      onChange={e => handleSceneChange(index, "visualNotes", e.target.value)}
                      placeholder="What should appear on screen during this scene…"
                      rows={2}
                      className="text-sm resize-none bg-muted/20 border-border/50 focus:border-primary/50 text-muted-foreground"
                    />
                  </div>
                )}
              </div>
            );
          })}

          {/* Add Scene */}
          {scenes.length > 0 && (
            <button
              onClick={handleAddScene}
              className="w-full py-4 border-2 border-dashed border-border/50 hover:border-primary/40 rounded-xl text-sm text-muted-foreground hover:text-primary transition-all flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Add Scene
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
