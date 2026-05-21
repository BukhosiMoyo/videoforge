import { useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Mic2, Play, Star, Check, Volume2, Gauge, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { toast } from "sonner";
import { useParams } from "wouter";

const VOICE_SAMPLES: Record<string, string> = {
  coral:   "Warm and conversational. Approachable for service businesses.",
  marin:   "Natural and premium. Good for polished brand narration.",
  cedar:   "Calm and confident. Strong for B2B and professional services.",
  verse:   "Expressive and modern. Good for energetic marketing videos.",
  nova:    "Bright and clear. Versatile for general business content.",
  sage:    "Measured and calm. Good for thoughtful explainer videos.",
  onyx:    "Deep, authoritative voice. Best for premium positioning.",
  shimmer: "Light and polished. Good for friendly social content.",
};

const DEFAULT_VOICE_ID = "coral";
const LEGACY_VOICE_IDS: Record<string, string> = {
  am_liam: "coral",
  am_onyx: "onyx",
  bm_george: "cedar",
  bm_daniel: "verse",
  bm_lewis: "marin",
  af_sarah: "nova",
  af_nicole: "coral",
  bf_emma: "shimmer",
};

function normalizeVoiceId(voiceId: string | null | undefined) {
  if (!voiceId) return DEFAULT_VOICE_ID;
  return LEGACY_VOICE_IDS[voiceId] ?? voiceId;
}

export default function Voices() {
  const params = useParams<{ projectId: string }>();
  const projectId = parseInt(params.projectId ?? "0", 10);
  const [selectedVoice, setSelectedVoice] = useState(DEFAULT_VOICE_ID);
  const [speed, setSpeed] = useState(1.0);
  const [pitch, setPitch] = useState(1.0);
  const [savedVoice, setSavedVoice] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const requestedPreviewRef = useRef<{ voiceId: string; speed: number } | null>(null);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [loadingVoiceId, setLoadingVoiceId] = useState<string | null>(null);

  const { data: voices = [] } = trpc.voices.list.useQuery();
  const { data: savedProfiles = [] } = trpc.voices.getSavedProfilesForProject.useQuery(
    { projectId },
    { enabled: projectId > 0 }
  );

  // Pre-select the saved default voice for this project on first load
  const [hasPreselected, setHasPreselected] = useState(false);
  if (!hasPreselected && savedProfiles.length > 0) {
    const defaultProfile = savedProfiles.find((p) => p.isDefault === 1);
    if (defaultProfile) {
      setSelectedVoice(normalizeVoiceId(defaultProfile.voiceId));
      setSpeed(defaultProfile.speed ?? 1.0);
      setPitch(defaultProfile.pitch ?? 1.0);
    }
    setHasPreselected(true);
  }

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

  const saveProfileMutation = trpc.voices.saveProfile.useMutation({
    onSuccess: () => {
      setSavedVoice(selectedVoice);
      toast.success("Voice profile saved as default");
    },
    onError: (e) => toast.error(e.message),
  });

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
    onError: (e, variables) => {
      const requested = requestedPreviewRef.current;
      if (requested?.voiceId === variables?.voiceId) {
        setLoadingVoiceId(null);
      }
      toast.error(e.message);
    },
  });

  const handleSave = () => {
    const voice = voices.find(v => v.id === selectedVoice);
    if (!voice) return;
    saveProfileMutation.mutate({
      voiceId: voice.id,
      voiceName: voice.name,
      speed,
      pitch,
      isDefault: true,
      projectId: projectId || undefined,
    });
  };

  const handlePreview = (voiceId: string) => {
    if (loadingVoiceId === voiceId || playingVoiceId === voiceId) return;
    stopCurrentPreview();
    requestedPreviewRef.current = { voiceId, speed };
    setLoadingVoiceId(voiceId);
    previewMutation.mutate({ voiceId, speed });
  };

  const selected = voices.find(v => v.id === selectedVoice);

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Voice Selection</h1>
        <p className="text-muted-foreground text-sm mt-1">Choose and configure the AI voice for your videos</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Voice Grid */}
        <div className="lg:col-span-2 space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Available Voices</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {voices.map(voice => {
              const isSelected = selectedVoice === voice.id;
              const isLoading = loadingVoiceId === voice.id;
              const isPlaying = playingVoiceId === voice.id;
              return (
                <button
                  key={voice.id}
                  onClick={() => setSelectedVoice(voice.id)}
                  className={`text-left p-4 rounded-xl border transition-all ${
                    isSelected
                      ? "border-primary bg-primary/10 glow-primary"
                      : "border-border bg-card hover:border-primary/30"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${isSelected ? "bg-primary" : "bg-muted"}`}>
                          <Mic2 className={`w-3.5 h-3.5 ${isSelected ? "text-primary-foreground" : "text-muted-foreground"}`} />
                        </div>
                        <div>
                          <p className="font-semibold text-sm">{voice.name}</p>
                          <p className="text-[10px] text-muted-foreground">{voice.accent} · {voice.gender}</p>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground mt-2 line-clamp-2">
                        {VOICE_SAMPLES[voice.id] ?? voice.character}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(event) => {
                          event.stopPropagation();
                          handlePreview(voice.id);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            event.stopPropagation();
                            handlePreview(voice.id);
                          }
                        }}
                        className={`w-8 h-8 rounded-lg border border-border/50 bg-muted/20 hover:bg-primary/10 hover:border-primary/40 flex items-center justify-center ${
                          isLoading || isPlaying ? "border-primary/60 bg-primary/15 text-primary" : ""
                        }`}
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
                      {isSelected && (
                        <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                          <Check className="w-3 h-3 text-primary-foreground" />
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Controls Panel */}
        <div className="space-y-4">
          <div className="glass-card p-5 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                <Volume2 className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="font-bold text-sm">{selected?.name ?? "—"}</p>
                <p className="text-xs text-muted-foreground">{selected?.accent} · {selected?.gender}</p>
              </div>
            </div>

            {/* Speed */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5" />
                  Speed
                </Label>
                <span className="text-xs font-mono text-primary">{speed.toFixed(1)}x</span>
              </div>
              <Slider
                min={0.5} max={2.0} step={0.1}
                value={[speed]}
                onValueChange={([v]) => setSpeed(v)}
                className="w-full"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>0.5x Slow</span>
                <span className="text-primary font-medium">1.0x Recommended</span>
                <span>2.0x Fast</span>
              </div>
            </div>

            {/* Pitch */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Pitch</Label>
                <span className="text-xs font-mono text-primary">{pitch.toFixed(1)}x</span>
              </div>
              <Slider
                min={0.5} max={2.0} step={0.1}
                value={[pitch]}
                onValueChange={([v]) => setPitch(v)}
                className="w-full"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>Lower</span>
                <span>Natural</span>
                <span>Higher</span>
              </div>
            </div>

            <Button
              onClick={handleSave}
              disabled={saveProfileMutation.isPending}
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground gap-2"
            >
              {saveProfileMutation.isPending ? "Saving..." : (
                <>
                  <Star className="w-4 h-4" />
                  Save as Default
                </>
              )}
            </Button>
          </div>

          {/* Saved Profiles */}
          {savedProfiles.length > 0 && (
            <div className="glass-card p-4 space-y-3">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Saved Profiles</h3>
              {savedProfiles.map(profile => (
                <div key={profile.id} className="flex items-center justify-between py-1">
                  <div>
                    <p className="text-sm font-medium">{profile.voiceName}</p>
                    <p className="text-xs text-muted-foreground">{profile.speed}x · pitch {profile.pitch}</p>
                  </div>
                  {profile.isDefault === 1 && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">Default</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Voice Tips */}
          <div className="glass-card p-4 space-y-2">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tips</h3>
            <ul className="text-xs text-muted-foreground space-y-1.5">
              <li>• <strong className="text-foreground">1.0x speed</strong> keeps narration natural</li>
              <li>• <strong className="text-foreground">Coral</strong> works best for conversational videos</li>
              <li>• <strong className="text-foreground">Cedar</strong> suits professional services well</li>
              <li>• Keep pitch at 1.0 unless you need a specific effect</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

function Label({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <label className={`text-sm font-medium leading-none ${className}`}>{children}</label>;
}
