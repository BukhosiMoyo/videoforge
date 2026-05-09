import { SaveStatus } from "@/hooks/useAutosave";
import { CheckCircle2, Clock, Loader2, AlertCircle, Save } from "lucide-react";
import { cn } from "@/lib/utils";

interface AutosaveIndicatorProps {
  status: SaveStatus;
  lastSavedAt: string | null;
  className?: string;
}

function formatRelativeTime(isoString: string): string {
  const diff = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
  if (diff < 5) return "just now";
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return new Date(isoString).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function AutosaveIndicator({ status, lastSavedAt, className }: AutosaveIndicatorProps) {
  if (status === "idle" && !lastSavedAt) return null;

  return (
    <div
      className={cn(
        "flex items-center gap-1.5 text-xs transition-all duration-300",
        status === "idle" && "text-muted-foreground/50",
        status === "pending" && "text-muted-foreground",
        status === "saving" && "text-primary",
        status === "saved" && "text-emerald-400",
        status === "error" && "text-destructive",
        className
      )}
      aria-live="polite"
      aria-label={`Autosave status: ${status}`}
    >
      {status === "pending" && (
        <>
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>Unsaved changes</span>
        </>
      )}
      {status === "saving" && (
        <>
          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
          <span>Saving…</span>
        </>
      )}
      {status === "saved" && (
        <>
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Saved {lastSavedAt ? formatRelativeTime(lastSavedAt) : ""}</span>
        </>
      )}
      {status === "error" && (
        <>
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Save failed — click Save All</span>
        </>
      )}
      {status === "idle" && lastSavedAt && (
        <>
          <Save className="w-3.5 h-3.5 shrink-0 opacity-40" />
          <span className="opacity-40">Saved {formatRelativeTime(lastSavedAt)}</span>
        </>
      )}
    </div>
  );
}
