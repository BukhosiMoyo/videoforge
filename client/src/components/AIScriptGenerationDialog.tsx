import { useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Sparkles, Loader2, Clock, Wand2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: number;
  roadmapPageId: number;
  pageName: string;
  pageUrl?: string | null;
}

const LENGTH_PRESETS: Array<{ value: number; label: string; sub: string }> = [
  { value: 30,  label: "30s",  sub: "Hook & CTA"      },
  { value: 60,  label: "60s",  sub: "Snappy explainer" },
  { value: 90,  label: "90s",  sub: "Standard"        },
  { value: 120, label: "2m",   sub: "In-depth"        },
  { value: 180, label: "3m",   sub: "Full pitch"      },
];

export default function AIScriptGenerationDialog({
  open,
  onOpenChange,
  projectId,
  roadmapPageId,
  pageName,
  pageUrl,
}: Props) {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [duration, setDuration] = useState(60);
  const [extraInstructions, setExtraInstructions] = useState("");

  const generateMutation = trpc.scripts.generateForPage.useMutation({
    onSuccess: ({ scriptId }) => {
      toast.success("Script generated — opening for review");
      void utils.scripts.listByProject.invalidate({ projectId });
      void utils.roadmap.listByProject.invalidate({ projectId });
      onOpenChange(false);
      setExtraInstructions("");
      setLocation(`/projects/${projectId}/scripts/${scriptId}`);
    },
    onError: (err) => {
      toast.error(err.message || "Failed to generate script");
    },
  });

  const isGenerating = generateMutation.isPending;

  const handleGenerate = () => {
    generateMutation.mutate({
      projectId,
      roadmapPageId,
      durationSeconds: duration,
      extraInstructions: extraInstructions.trim() || undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !isGenerating && onOpenChange(v)}>
      <DialogContent className="w-[95vw] max-w-2xl gap-0 p-0 overflow-hidden">
        {/* Gradient header */}
        <div className="bg-gradient-to-br from-blue-600/20 via-indigo-600/15 to-violet-600/20 border-b border-white/5 p-6">
          <DialogHeader className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <DialogTitle className="text-lg">Generate script with AI</DialogTitle>
                <DialogDescription className="text-xs mt-0.5 truncate">
                  For <span className="font-medium text-foreground">{pageName}</span>
                  {pageUrl ? <span className="text-muted-foreground"> · {pageUrl}</span> : null}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {/* Length picker */}
          <div className="space-y-2.5">
            <Label className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground font-semibold">
              <Clock className="w-3.5 h-3.5" /> Video length
            </Label>
            <div className="grid grid-cols-5 gap-2">
              {LENGTH_PRESETS.map((preset) => {
                const active = duration === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setDuration(preset.value)}
                    className={`flex flex-col items-center justify-center rounded-lg border transition-all p-3 ${
                      active
                        ? "border-blue-500/60 bg-gradient-to-br from-blue-500/15 to-indigo-500/10 shadow-md shadow-blue-500/10"
                        : "border-border/50 bg-card hover:border-blue-500/30 hover:bg-blue-500/5"
                    } disabled:opacity-50`}
                  >
                    <span className={`text-base font-bold ${active ? "text-blue-300" : "text-foreground"}`}>{preset.label}</span>
                    <span className="text-[10px] text-muted-foreground mt-0.5">{preset.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Extra instructions */}
          <div className="space-y-2.5">
            <Label htmlFor="extra-instructions" className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground font-semibold">
              <Wand2 className="w-3.5 h-3.5" /> Extra instructions <span className="lowercase font-normal text-muted-foreground/60">(optional)</span>
            </Label>
            <Textarea
              id="extra-instructions"
              value={extraInstructions}
              onChange={(e) => setExtraInstructions(e.target.value)}
              disabled={isGenerating}
              rows={3}
              placeholder="e.g. emphasise local SA businesses, mention our 30-day guarantee, end with a phone-call CTA…"
              className="resize-none"
            />
            <p className="text-xs text-muted-foreground">
              The AI already knows your project tone, target audience and conversion goal. Use this for any extras.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-border/50 bg-muted/20">
          <p className="text-xs text-muted-foreground">
            You'll review &amp; approve the script after it's generated.
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={isGenerating}
            >
              Cancel
            </Button>
            <Button
              onClick={handleGenerate}
              disabled={isGenerating}
              className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-md shadow-blue-500/20 min-w-[160px]"
            >
              {isGenerating ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Generating…</>
              ) : (
                <><Sparkles className="w-4 h-4 mr-2" /> Generate script</>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
