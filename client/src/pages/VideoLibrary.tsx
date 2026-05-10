import { useState } from "react";
import { trpc } from "@/lib/trpc";
import {
  Film, Download, Trash2, Play, X, Monitor, Smartphone,
  Square, Search, Clock, HardDrive, Calendar, Clapperboard,
  FileText, ChevronDown, ChevronUp, LayoutGrid, List
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "sonner";
import { formatDistanceToNow, format } from "date-fns";
import { useParams } from "wouter";

const FORMAT_ICONS: Record<string, React.ElementType> = {
  "16:9": Monitor,
  "9:16": Smartphone,
  "1:1": Square,
};

type Video = {
  id: number;
  title: string;
  format: string | null;
  durationSeconds: number | null;
  fileSizeMb: number | null;
  storageKey: string | null;
  localPath: string | null;
  thumbnailStorageKey: string | null;
  createdAt: Date;
  projectId: number;
  renderJobId: number | null;
  userId: number;
  voiceId: string | null;
  pageSlug: string | null;
  notes: string | null;
  updatedAt: Date;
};

function formatDuration(s: number | null) {
  if (!s) return "—";
  if (s < 60) return `${Math.round(s)}s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

function getStreamUrl(video: Video): string | null {
  // Real local file served via Express streaming route
  if (video.localPath) return `/api/videos/stream/${video.id}`;
  // Cloud storage key
  if (video.storageKey) return `/manus-storage/${video.storageKey}`;
  return null;
}

function getDownloadUrl(video: Video): string | null {
  if (video.localPath) return `/api/videos/download/${video.id}`;
  if (video.storageKey) return `/manus-storage/${video.storageKey}`;
  return null;
}

// ── Script Preview Panel ────────────────────────────────────────────────────
function ScriptPreview({ videoId }: { videoId: number }) {
  const [expanded, setExpanded] = useState<number | null>(null);
  const { data, isLoading } = trpc.videos.getScriptForVideo.useQuery({ videoId });

  if (isLoading) {
    return (
      <div className="space-y-2 py-2">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-12 shimmer rounded-lg" />
        ))}
      </div>
    );
  }

  if (!data) {
    return (
      <p className="text-sm text-muted-foreground py-4 text-center">
        No script linked to this video.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <FileText className="w-4 h-4 text-primary" />
        <span className="font-semibold text-sm">{data.script.title}</span>
        <Badge variant="secondary" className="text-xs ml-auto">
          {data.scenes.length} scenes
        </Badge>
      </div>
      <div className="space-y-2">
        {data.scenes.map((scene) => (
          <div
            key={scene.id}
            className="border border-border rounded-lg overflow-hidden"
          >
            <button
              className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-muted/50 transition-colors"
              onClick={() => setExpanded(expanded === scene.id ? null : scene.id)}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-bold text-primary w-5 flex-shrink-0">
                  {scene.position + 1}
                </span>
                <span className="text-sm font-medium truncate">{scene.title}</span>
              </div>
              {expanded === scene.id
                ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
              }
            </button>
            {expanded === scene.id && (
              <div className="px-3 pb-3 space-y-2 border-t border-border bg-muted/20">
                <div className="pt-2">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">Narration</p>
                  <p className="text-sm leading-relaxed">{scene.narration}</p>
                </div>
                {scene.visualNotes && (
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">Visual Notes</p>
                    <p className="text-xs text-muted-foreground italic">{scene.visualNotes}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Main Component ──────────────────────────────────────────────────────────
export default function VideoLibrary() {
  const params = useParams<{ projectId: string }>();
  const projectId = parseInt(params.projectId ?? "0", 10);
  const [search, setSearch] = useState("");
  const [selectedVideo, setSelectedVideo] = useState<Video | null>(null);
  const [filterFormat, setFilterFormat] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const utils = trpc.useUtils();
  const { data: videos = [], isLoading } = trpc.videos.listByProject.useQuery(
    { projectId },
    { enabled: !!projectId }
  );

  const deleteMutation = trpc.videos.delete.useMutation({
    onSuccess: () => {
      utils.videos.listByProject.invalidate({ projectId });
      toast.success("Video removed from library");
    },
    onError: (err: { message: string }) => toast.error(err.message),
  });

  const filtered = videos.filter(v => {
    const matchSearch = !search || v.title.toLowerCase().includes(search.toLowerCase());
    const matchFormat = !filterFormat || v.format === filterFormat;
    return matchSearch && matchFormat;
  });

  const handleDownload = (video: Video) => {
    const url = getDownloadUrl(video);
    if (url) {
      const safeName = video.title.replace(/[^a-zA-Z0-9\-_ ]/g, "_");
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeName}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast.success(`Downloading "${video.title}.mp4"`);
    } else {
      toast.info("No video file available yet — this is a simulated render. View the script below.");
    }
  };

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Video Library</h1>
        <p className="text-muted-foreground text-sm mt-1">All generated videos in one place</p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-48 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search videos..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9 h-9"
          />
        </div>
        <div className="flex gap-2">
          {[null, "16:9", "9:16", "1:1"].map(fmt => (
            <button
              key={fmt ?? "all"}
              onClick={() => setFilterFormat(fmt)}
              className={`text-xs px-3 py-1.5 rounded-full font-medium transition-all ${
                filterFormat === fmt
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {fmt ?? "All Formats"}
            </button>
          ))}
        </div>
        <div className="flex bg-muted/50 p-1 rounded-lg">
          <button
            onClick={() => setViewMode("grid")}
            className={`p-1.5 rounded-md transition-colors ${viewMode === "grid" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <button
            onClick={() => setViewMode("list")}
            className={`p-1.5 rounded-md transition-colors ${viewMode === "list" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            <List className="w-4 h-4" />
          </button>
        </div>
        <span className="text-xs text-muted-foreground ml-auto">
          {filtered.length} video{filtered.length !== 1 ? "s" : ""}
        </span>
      </div>

      {/* Grid / List */}
      {isLoading ? (
        <div className={viewMode === "grid" ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4" : "flex flex-col gap-3"}>
          {[...Array(4)].map((_, i) => (
            <div key={i} className={`shimmer rounded-xl ${viewMode === "grid" ? "h-64" : "h-32"}`} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-card p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
            <Film className="w-7 h-7 text-primary" />
          </div>
          <div>
            <h3 className="font-bold text-lg">
              {videos.length === 0 ? "No videos yet" : "No results"}
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              {videos.length === 0
                ? "Completed render jobs will appear here automatically."
                : "Try adjusting your search or filter."}
            </p>
          </div>
        </div>
      ) : (
        <div className={viewMode === "grid" ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4" : "flex flex-col gap-3"}>
          {filtered.map(video => {
            const FormatIcon = FORMAT_ICONS[video.format ?? "16:9"] ?? Film;
            const hasFile = !!(video.localPath || video.storageKey);

            return (
              <div key={video.id} className={`glass-card overflow-hidden group flex ${viewMode === "grid" ? "flex-col" : "flex-row h-36"}`}>
                {/* Thumbnail / Preview area */}
                <div
                  className={`relative bg-muted cursor-pointer flex-shrink-0 ${viewMode === "list" ? "w-48 sm:w-64 h-full" : ""}`}
                  style={{
                    aspectRatio: viewMode === "grid" ? "16/9" : undefined,
                  }}
                  onClick={() => setSelectedVideo(video)}
                >
                  {video.thumbnailStorageKey ? (
                    <img
                      src={`/manus-storage/${video.thumbnailStorageKey}`}
                      alt={video.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2">
                      <Clapperboard className="w-10 h-10 text-muted-foreground/25" />
                      <span className="text-[10px] text-muted-foreground/40 font-medium uppercase tracking-wider">
                        {hasFile ? "Click to play" : "Script preview"}
                      </span>
                    </div>
                  )}

                  {/* Hover play overlay */}
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <div className="w-14 h-14 rounded-full bg-white/20 backdrop-blur-sm border border-white/30 flex items-center justify-center shadow-lg">
                      <Play className="w-6 h-6 text-white ml-1" />
                    </div>
                  </div>

                  {/* Format badge */}
                  <div className="absolute top-2 left-2">
                    <span className="flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-black/60 text-white backdrop-blur">
                      <FormatIcon className="w-3 h-3" />
                      {video.format ?? "16:9"}
                    </span>
                  </div>

                  {/* Duration badge */}
                  {video.durationSeconds && (
                    <div className="absolute bottom-2 right-2">
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-black/60 text-white backdrop-blur">
                        {formatDuration(video.durationSeconds)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Card body */}
                <div className="p-3 sm:p-4 space-y-3 flex flex-col flex-1 min-w-0">
                  <div>
                    <p className="font-semibold text-sm leading-snug truncate">{video.title}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {video.createdAt
                        ? formatDistanceToNow(new Date(video.createdAt), { addSuffix: true })
                        : ""}
                    </p>
                  </div>

                  {video.fileSizeMb && (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <HardDrive className="w-3 h-3" />
                      <span>{video.fileSizeMb.toFixed(1)} MB</span>
                    </div>
                  )}

                  {/* Action buttons — always visible */}
                  <div className={`flex gap-2 mt-auto pt-1 ${viewMode === "list" ? "max-w-md" : ""}`}>
                    <Button
                      variant="default"
                      size="sm"
                      className="flex-1 gap-1.5 text-xs h-8"
                      onClick={() => setSelectedVideo(video)}
                    >
                      <Play className="w-3.5 h-3.5" />
                      {hasFile ? "Play" : "View Script"}
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 gap-1.5 text-xs h-8"
                      onClick={() => handleDownload(video)}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </Button>

                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive flex-shrink-0"
                      onClick={() => {
                        if (confirm(`Remove "${video.title}" from library?`)) {
                          deleteMutation.mutate({ id: video.id });
                        }
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Video Player / Script Preview Dialog ── */}
      <Dialog open={!!selectedVideo} onOpenChange={() => setSelectedVideo(null)}>
        <DialogContent className="bg-card border-border max-w-2xl p-0 overflow-hidden max-h-[90vh] flex flex-col">
          {selectedVideo && (() => {
            const streamUrl = getStreamUrl(selectedVideo);
            const hasFile = !!streamUrl;

            return (
              <>
                {/* Video player (only when a real file exists) */}
                {hasFile ? (
                  <video
                    key={selectedVideo.id}
                    src={streamUrl}
                    controls
                    autoPlay
                    className="w-full max-h-[55vh] bg-black flex-shrink-0"
                    onError={() => toast.error("Could not load video file")}
                  />
                ) : (
                  <div className="w-full bg-gradient-to-br from-muted/80 to-muted/40 flex flex-col items-center justify-center gap-3 py-10 flex-shrink-0">
                    <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center">
                      <Clapperboard className="w-8 h-8 text-primary" />
                    </div>
                    <div className="text-center">
                      <p className="font-semibold">{selectedVideo.title}</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        Simulated render — no MP4 file yet
                      </p>
                    </div>
                  </div>
                )}

                {/* Info + script */}
                <ScrollArea className="flex-1 min-h-0">
                  <div className="p-5 space-y-4">
                    <DialogHeader>
                      <DialogTitle className="text-base font-bold leading-snug">
                        {selectedVideo.title}
                      </DialogTitle>
                    </DialogHeader>

                    {/* Metadata badges */}
                    <div className="flex flex-wrap gap-2">
                      {selectedVideo.format && (
                        <Badge variant="secondary" className="gap-1 text-xs">
                          {(() => {
                            const Icon = FORMAT_ICONS[selectedVideo.format] ?? Film;
                            return <Icon className="w-3 h-3" />;
                          })()}
                          {selectedVideo.format}
                        </Badge>
                      )}
                      {selectedVideo.durationSeconds && (
                        <Badge variant="secondary" className="gap-1 text-xs">
                          <Clock className="w-3 h-3" />
                          {formatDuration(selectedVideo.durationSeconds)}
                        </Badge>
                      )}
                      {selectedVideo.fileSizeMb && (
                        <Badge variant="secondary" className="gap-1 text-xs">
                          <HardDrive className="w-3 h-3" />
                          {selectedVideo.fileSizeMb.toFixed(1)} MB
                        </Badge>
                      )}
                      {selectedVideo.createdAt && (
                        <Badge variant="outline" className="gap-1 text-xs">
                          <Calendar className="w-3 h-3" />
                          {format(new Date(selectedVideo.createdAt), "dd MMM yyyy, HH:mm")}
                        </Badge>
                      )}
                    </div>

                    {selectedVideo.voiceId && (
                      <p className="text-xs text-muted-foreground">
                        Voice: <span className="font-medium text-foreground">{selectedVideo.voiceId}</span>
                      </p>
                    )}

                    {/* Action buttons */}
                    <div className="flex gap-2">
                      {hasFile ? (
                        <Button
                          className="flex-1 gap-2"
                          onClick={() => handleDownload(selectedVideo)}
                        >
                          <Download className="w-4 h-4" />
                          Download MP4
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          className="flex-1 gap-2"
                          onClick={() => handleDownload(selectedVideo)}
                        >
                          <Download className="w-4 h-4" />
                          No file yet
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        className="gap-2"
                        onClick={() => setSelectedVideo(null)}
                      >
                        <X className="w-4 h-4" />
                        Close
                      </Button>
                    </div>

                    {/* Script preview — always shown */}
                    <Separator />
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                        Script Content
                      </p>
                      <ScriptPreview videoId={selectedVideo.id} />
                    </div>
                  </div>
                </ScrollArea>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
